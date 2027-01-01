import "dotenv/config";
import express from "express";
import cors from "cors";
import { timingSafeEqual, createHmac } from "node:crypto";
import { generateIdea, chatWithHistory, recommendPostingTimes, providerStatus } from "./brain.js";
import { queue } from "./queue.js";
import { logEvent, readLog } from "./log.js";
import { getState, setState } from "./state.js";
import { platforms } from "./platforms/index.js";
import { getScheduleSettings, setScheduleSettings, approveAndSchedule, rejectItem, getJobsForItem, ensureSchedulerSchema, startScheduler, setAutonomousLibrary, prepareContentNow, getContentHorizonDays, setPausedQuotaRetryHandler } from "./scheduler.js";
import { ensureConversationSchema, createConversation, addMessage, listConversations, getMessages, importConversation, findConversation, deleteConversation } from "./conversations.js";
import { ingestWebhook, sendWhatsAppText, whatsappEnabled } from "./connectors/whatsapp.js";
import { verifyWebhook } from "./connectors/whatsapp-utils.js";
import { beginTikTokOAuth, completeTikTokOAuth, getTikTokConnection, initializeTikTokConnection, queryTikTokCreatorInfo, publishTikTokVideo, uploadTikTokDraft, queryTikTokPublishStatus } from "./connectors/tiktok.js";
import { saveMedia, getPublicInstagramMedia, getPublicVideo, getTikTokVideoUrl, saveVideoUpload, hasVideoUpload, consumeVideoUpload, copyVideoMedia, copyMedia, deleteMedia } from "./media.js";
import { createComposer } from "./composer.js";
import { parseReminder } from "./reminders.js";
import { memoryCommand, memoryContext } from "./memory.js";
import { listProjects, createProject, updateProject, listTasks, createTask, updateTask, managerContext } from "./manager.js";
import { createAssistant, stripWake } from "./assistant.js";
import { directFilm } from "./studio/director.js";
import { createFilms } from "./studio/films.js";
import { query as dbQuery, load as kvLoad, save as kvSave } from "./store.js";
import { saveMedia as saveMediaForStudio, reserveDailyImage } from "./media.js";
import { createLibrary } from "./studio/library.js";
import { createStoryStore } from "./studio/story-store.js";
import { createStoryAI } from "./studio/story-ai.js";
import { createImageService } from "./studio/images.js";
import { createProviderRegistry } from "./studio/providers.js";
import { registerStudioRoutes } from "./studio/routes.js";
import sharp from "sharp";
import { createVideos } from "./studio/video.js";
import { createProjects } from "./studio/scene.js";
import { buildEpisodeProject } from "./studio/story-project.js";
import { createCreator, registerCreatorRoutes } from "./studio/creator.js";
import { ensureFonts } from "./studio/graphics.js";
import { createUserImages } from "./studio/user-images.js";
import { resolveFfmpeg } from "./studio/diagnostics.js";
import { verifyPublicMediaUrl } from "./media-signing.js";
import { createAccounts, MEMBER_ROUTES } from "./accounts.js";
import { createMemberWorkspace } from "./member-workspace.js";
import { createMemberConnections } from "./member-connections.js";
import { createMemberTikTok } from "./member-tiktok.js";
import { createMemberSocial } from "./member-social.js";
import { createAuthGate, createRateLimiter } from "./auth.js";
import { buildIdeaContext } from "./content-context.js";
import { runCommentAutopilot, getAutopilotOverview, setAutopilotSettings, listAutomation, approveAutomation, dismissAutomation } from "./comment-autopilot.js";
import { ensureFacebookCommentsSchema, syncFacebookComments, listFacebookComments, getFacebookCommentThread, draftFacebookCommentReply, replyToFacebookComment, getFacebookCommentSyncStatus } from "./facebook-comments.js";
import { ensureInstagramEngagementSchema, syncInstagramComments, listInstagramComments, getInstagramCommentThread, replyToInstagramComment, ingestInstagramWebhook, sendInstagramMessage, syncInstagramConversations } from "./instagram-engagement.js";

if (process.env.NODE_ENV === "production" && (!process.env.NOVA_API_KEY || process.env.NOVA_API_KEY.length < 32)) {
  throw new Error("A NOVA_API_KEY of at least 32 characters is required in production.");
}

const app = express();
app.set("trust proxy", 1); // behind Render's proxy, so req.ip is the real client
const allowedOrigins = (process.env.DASHBOARD_ORIGIN || "").split(",").map((x) => x.trim()).filter(Boolean);
app.use(cors({ origin(origin, callback) {
  if (!origin || process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || allowedOrigins.includes(origin)) return callback(null, true);
  return callback(Object.assign(new Error("Origin not allowed by CORS. Set DASHBOARD_ORIGIN to your dashboard URL."), { statusCode: 403 }));
} }));
const accounts = createAccounts({ db: { query: dbQuery } });
const memberWorkspace = createMemberWorkspace({ db: { query: dbQuery }, media: { saveVideoUpload, hasVideoUpload, consumeVideoUpload } });
const memberConnections = createMemberConnections({ db: { query: dbQuery } });
const memberTikTok = createMemberTikTok({ connections: memberConnections });
const memberSocial = createMemberSocial({ connections: memberConnections });
app.use(createAuthGate({ member: accounts.member, memberRoutes: MEMBER_ROUTES })); // API key check first; fails closed when NOVA_API_KEY is missing
app.use("/api/composer/posts", express.json({ limit: "30mb" }));
app.use("/api/composer/video-upload", express.raw({ type: ["video/mp4", "video/quicktime"], limit: "50mb" }));
app.use("/api/member/queue/video-upload", express.raw({ type: ["video/mp4", "video/quicktime"], limit: "50mb" }));
app.use("/api/queue/:id/video-upload", express.raw({ type: ["video/mp4", "video/quicktime"], limit: "50mb" }));
app.use(express.json({ limit: "12mb", verify: (req, res, buf) => { req.rawBody = Buffer.from(buf); } }));

const route = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  const status = e.statusCode || 500;
  res.status(status).json({ error: e.message || "Internal server error" });
});

const aiLimit = createRateLimiter({ windowMs: 60_000, max: 30 }); // routes that spend AI quota or money
const syncLimit = createRateLimiter({ windowMs: 60_000, max: 10 }); // routes that spend Facebook API quota
const oauthLimit = createRateLimiter({ windowMs: 15 * 60_000, max: 12 }); // member OAuth initiation

async function publish(item) { return approveAndSchedule(item); }

app.get("/", (req, res) => res.send("NOVA core is alive"));
app.get("/health", (req, res) => res.json({ ok: true, service: "nova-core" }));
app.get("/media/public-video/:itemId", route(async (req, res) => {
  const { itemId } = req.params;
  // TikTok URL-prefix ownership verification uses a one-time public signature file.
  // Configure its exact filename and contents from TikTok's URL properties dialog.
  if (process.env.TIKTOK_URL_VERIFICATION_FILE && itemId === process.env.TIKTOK_URL_VERIFICATION_FILE) {
    if (!process.env.TIKTOK_URL_VERIFICATION_CONTENT) return res.status(503).type("text/plain").send("TikTok URL verification content is not configured.");
    return res.type("text/plain").send(process.env.TIKTOK_URL_VERIFICATION_CONTENT);
  }
  if (!verifyPublicMediaUrl(itemId, req.query.expires, req.query.signature)) return res.status(403).json({ error: "Invalid or expired media URL." });
  const media = await getPublicVideo(itemId);
  if (!media) return res.status(404).json({ error: "Post video not found." });
  res.set({ "Content-Type": media.mimeType, "Content-Length": String(media.data.length), "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" });
  res.send(media.data);
}));
app.get("/media/public/:itemId", route(async (req, res) => {
  const { itemId } = req.params;
  if (!verifyPublicMediaUrl(itemId, req.query.expires, req.query.signature)) return res.status(403).json({ error: "Invalid or expired media URL." });
  const media = await getPublicInstagramMedia(itemId);
  if (!media) return res.status(404).json({ error: "Post image not found." });
  res.set({ "Content-Type": media.mimeType, "Content-Length": String(media.data.length), "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" });
  res.send(media.data);
}));
app.get("/api/status", route(async (req, res) => res.json(await getState())));
// Opening the owner's dashboard wakes the service and fills today's remaining slots.
// This endpoint only prepares content; the scheduler remains solely responsible for publishing.
app.post("/api/schedule/prepare", aiLimit, (req, res) => {
  // Return promptly; native film rendering can take several minutes.
  prepareContentNow().then(() => retryPausedQuotaItems()).catch((error) => logEvent("dashboard_content_prepare_failed", { error: error.message }).catch(() => {}));
  res.status(202).json({ status: "started", horizonDays: getContentHorizonDays() });
});
app.get("/api/platforms", route(async (req, res) => {
  const details = Object.fromEntries(Object.entries(platforms).map(([name, adapter]) => [name, {
    enabled: !!adapter.enabled(), mode: adapter.mode, scheduleSupported: adapter.scheduleSupported !== false, preparationSupported: adapter.preparationSupported === true,
    note: adapter.enabled() ? "Configured" : adapter.unavailableReason || "Not connected or not implemented"
  }]));
  details.whatsapp = { enabled: whatsappEnabled(), mode: "official-business-api", note: whatsappEnabled() ? "WhatsApp Business Cloud API configured" : "Requires WhatsApp Business Cloud API credentials" };
  res.json(details);
}));
app.post("/api/platforms/facebook/check", route(async (req, res) => res.json(await platforms.facebook.check())));
app.post("/api/platforms/instagram/check", route(async (req, res) => res.json(await platforms.instagram.check())));
app.get("/api/platforms/tiktok/status", route(async (req, res) => res.json(await getTikTokConnection())));
app.post("/api/platforms/tiktok/connect", route(async (req, res) => res.json(await beginTikTokOAuth())));
app.get("/api/platforms/tiktok/callback", route(async (req, res) => {
  if (req.query.error) return res.status(400).send("TikTok authorization was not completed. You can close this page and try again in NOVA.");
  const callback = { code: String(req.query.code || ""), state: String(req.query.state || "") };
  if (callback.state.startsWith("tiktok.")) {
    const dashboard = (process.env.DASHBOARD_ORIGIN || "").split(",")[0].trim();
    if (!dashboard) return res.status(503).send("NOVA dashboard URL is not configured.");
    const query = new URLSearchParams({ member_oauth: "tiktok", code: callback.code, state: callback.state });
    return res.redirect(303, dashboard.replace(/\/$/, "") + "/?" + query.toString());
  }
  await completeTikTokOAuth(callback);
  const dashboard = (process.env.DASHBOARD_ORIGIN || "").split(",")[0].trim();
  res.redirect(303, dashboard ? dashboard.replace(/\/$/, "") + "/?tiktok=connected" : "/");
}));
app.post("/api/platforms/tiktok/creator-info", route(async (req, res) => res.json(await queryTikTokCreatorInfo())));
app.post("/api/platforms/tiktok/preview/:id", route(async (req, res) => {
  const url = await getTikTokVideoUrl(req.params.id);
  if (!url) return res.status(404).json({ error: "This queue item has no attached video." });
  res.json({ url });
}));
app.post("/api/platforms/tiktok/publish/:id", route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  if (item.status === "rendering_video") return res.status(409).json({ error: "NOVA Studio is still rendering this video. Wait until the MP4 is ready before publishing." });
  if (item.media?.type !== "video") return res.status(400).json({ error: "A completed video must be attached before TikTok publishing." });
  if (item.tiktokPublish?.publishId) {
    return res.status(409).json({
      error: "NOVA already submitted this TikTok post and will not send a duplicate. Check the saved publish status first.",
      publishId: item.tiktokPublish.publishId,
      status: item.tiktokPublish.status || "UNKNOWN"
    });
  }
  try {
    const result = await publishTikTokVideo(item, {
      ...(req.body || {}),
      onAccepted: async (publishId) => {
        await queue.update(item.id, {
          tiktokPublish: { publishId, status: "PROCESSING", submittedAt: new Date().toISOString(), mode: "direct_post", uncertain: true }
        });
      }
    });
    await queue.update(item.id, {
      tiktokPublish: {
        publishId: result.publishId,
        status: result.status,
        submittedAt: item.tiktokPublish?.submittedAt || new Date().toISOString(),
        mode: "direct_post",
        uncertain: !!result.uncertain
      }
    });
    await logEvent("tiktok_video_publish_requested", { itemId: item.id, publishId: result.publishId, status: result.status });
    res.status(result.uncertain ? 202 : 200).json(result);
  } catch (error) {
    try {
      await logEvent("tiktok_video_publish_failed", {
        itemId: item.id,
        statusCode: error.statusCode || 500,
        tiktokCode: error.tiktokCode || null,
        message: String(error.message || "TikTok publishing failed").slice(0, 500)
      });
    } catch {}
    throw error;
  }
}));
app.post("/api/platforms/tiktok/upload-draft/:id", route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  if (item.status === "rendering_video") return res.status(409).json({ error: "NOVA Studio is still rendering this video. Wait until the MP4 is ready." });
  if (item.media?.type !== "video") return res.status(400).json({ error: "A completed video must be attached before sending a TikTok inbox draft." });
  if (req.body?.consent !== true) return res.status(400).json({ error: "Explicit confirmation is required before sending this video to TikTok." });
  if (item.tiktokDraft?.publishId) {
    return res.json({ ok: true, alreadySubmitted: true, ...item.tiktokDraft, note: "NOVA already sent this draft request. Check TikTok inbox; no duplicate was sent." });
  }
  try {
    const result = await uploadTikTokDraft(item, { consent: true });
    const draft = {
      publishId: result.publishId,
      status: result.status,
      submittedAt: new Date().toISOString(),
      mode: "inbox",
      uncertain: !!result.uncertain
    };
    await queue.update(item.id, { tiktokDraft: draft, reviewNote: result.note });
    await logEvent("tiktok_inbox_draft_submitted", { itemId: item.id, publishId: result.publishId, status: result.status });
    res.status(result.uncertain ? 202 : 200).json(result);
  } catch (error) {
    try {
      await logEvent("tiktok_inbox_draft_failed", { itemId: item.id, tiktokCode: error.tiktokCode || null, message: String(error.message || "TikTok inbox upload failed").slice(0, 500) });
    } catch {}
    throw error;
  }
}));
app.post("/api/platforms/tiktok/publish-status", route(async (req, res) => {
  const publishId = String(req.body?.publishId || "");
  const result = await queryTikTokPublishStatus(publishId);
  await logEvent("tiktok_video_publish_status_checked", {
    publishId,
    status: result.status || "UNKNOWN",
    failReason: String(result.fail_reason || "").slice(0, 1000) || null,
    errorCode: result.error_code || null,
    publicalyAvailablePostId: result.publicaly_available_post_id || null
  });
  res.json(result);
}));
app.post("/api/pause", route(async (req, res) => { await logEvent("paused"); res.json(await setState({ paused: true })); }));
app.post("/api/resume", route(async (req, res) => { await logEvent("resumed"); res.json(await setState({ paused: false })); }));
app.post("/api/auto-approve", route(async (req, res) => {
  await logEvent("auto_approve_changed", { value: !!req.body.value });
  res.json(await setState({ autoApprove: !!req.body.value }));
}));

app.post("/api/ideas/generate", aiLimit, route(async (req, res) => {
  const idea = await generateIdea(req.body.topic, await buildIdeaContext());
  const selected = Array.isArray(req.body.platforms) ? req.body.platforms.filter((p) => platforms[p]?.enabled()) : Object.keys(platforms).filter((p) => platforms[p].enabled());
  const needsNativeVideo = selected.some((p) => ["instagram", "tiktok"].includes(p));
  const item = await queue.add({
    ...idea, platforms: selected,
    ...(needsNativeVideo ? { status: "rendering_video", approved: false, reviewNote: "NOVA is creating the native Studio animation. This post will not be publishable until its MP4 is ready." } : {}),
  });
  await logEvent("idea_generated", { id: item.id, title: item.title, needsNativeVideo });
  if (needsNativeVideo) {
    createNativeQueueVideo(item.id).catch((error) => logEvent("quick_create_video_failed", { itemId: item.id, error: error.message }).catch(() => {}));
  } else {
    const autoApprove = (await getState()).autoApprove;
    if (autoApprove) { await queue.update(item.id, { approved: true }); await approveAndSchedule(item); }
  }
  res.status(needsNativeVideo ? 202 : 201).json(await queue.get(item.id));
}));
const studioDb = { query: dbQuery };
const studioLibrary = createLibrary({ db: studioDb, saveMedia: saveMediaForStudio });
const studioStory = createStoryStore({ db: studioDb });
const studioProviders = createProviderRegistry();
const studioStoryAI = createStoryAI({ generate: (messages, opts = {}) => chatWithHistory(messages, { system: opts.system }) });
const studioImages = createImageService({ provider: studioProviders.image.cloudflare, library: studioLibrary, reserveDaily: reserveDailyImage, logEvent });
const studioVideos = createVideos({ db: studioDb, library: studioLibrary, sharp, resolveFfmpeg, isVerified: async () => (await kvLoad("studio_ffmpeg_diag", null))?.verdict?.status === "verified" });
const studioUserImages = createUserImages({ db: studioDb, sharp });
const studioCreator = createCreator({ db: studioDb, chat: chatWithHistory, images: studioImages });
const studioFilms = createFilms({ db: studioDb, videos: studioVideos, rasterize: (svg) => sharp(Buffer.from(svg)).png().toBuffer(),
  narrate: (args, uid) => studioCreator.narrate(args, uid), audio: (id, uid) => studioCreator.audio(id, uid) });

// NOVA's autonomous showrunner chooses between recurring fiction, useful explainers,
// honest behind-the-scenes stories and specific brand demonstrations. Every route ends
// in the same native Studio character-animation renderer and produces a voiced MP4.
async function getAutonomousStoryEpisode(idea) {
  const slotKey = String(idea.scheduleSlot || idea.id || `adhoc:${idea.title}`);
  await studioStory.ensure();
  await dbQuery(`create table if not exists nova_autonomous_story_slots (
    slot_key text primary key, series_id text not null, episode_id text not null,
    created_at timestamptz not null default now()
  )`);
  const linked = (await dbQuery("select series_id,episode_id from nova_autonomous_story_slots where slot_key=$1", [slotKey])).rows[0];
  if (linked) {
    const bible = await studioStory.storyBible(linked.series_id);
    const episode = await studioStory.getEpisode(linked.episode_id);
    if (episode?.script) return { ...bible, episode };
  }

  let seriesList = await studioStory.listSeries("nova_media");
  if (!seriesList.length) {
    // A starter recurring cast gives NOVA a continuity-capable series from day one.
    const starter = await studioStory.createFromTemplate("fruit_drama", "nova_media");
    seriesList = [starter.series];
  }
  const series = seriesList.find((entry) => entry.status === "active") || seriesList[0];
  const bible = await studioStory.storyBible(series.id);
  if (bible.characters.length < 2) throw new Error(`The Studio series "${series.title}" needs at least two active characters before NOVA can produce an episode.`);
  const number = await studioStory.nextEpisodeNumber(series.id);
  const outline = await studioStoryAI.proposeEpisode({ ...bible, number });
  const episode = await studioStory.addEpisode(series.id, {
    number, title: outline.title, logline: outline.logline, status: "outlined", outline
  });
  const drafted = await studioStoryAI.draftScript({ ...bible, episode: { ...episode, outline }, maxSeconds: 45 });
  const savedEpisode = await studioStory.saveScript(episode.id, { script: drafted.script, flags: drafted.flags, status: "scripted" });
  await dbQuery(
    "insert into nova_autonomous_story_slots(slot_key,series_id,episode_id) values($1,$2,$3) on conflict(slot_key) do nothing",
    [slotKey, series.id, episode.id]
  );
  if (outline.setsUp) await studioStory.addEvent(series.id, { episodeId: episode.id, kind: "cliffhanger", text: outline.setsUp, characters: [] });
  await studioStory.addEvent(series.id, { episodeId: episode.id, kind: "fact", text: `Episode ${number}: ${outline.title}. ${outline.logline}`, characters: [] });
  return { ...bible, episode: savedEpisode };
}

function autonomousStoryFilmPrompt(bible, episode) {
  const speakers = [...new Set((episode.script?.scenes || []).flatMap((scene) => (scene.lines || []).map((line) => line.character)).filter((name) => name !== "Narrator"))];
  const cast = bible.characters.filter((character) => speakers.some((name) => name.toLowerCase() === character.name.toLowerCase()));
  if (cast.length < 2) throw new Error("The story episode needs at least two recurring Studio characters.");
  const castBrief = cast.map((c) => `${c.name}: ${c.role}. Appearance: ${JSON.stringify(c.appearance)}. Personality: ${(c.personality?.traits || []).join(", ")}. Speech: ${c.personality?.speech || "natural"}.`).join("\n");
  const scriptBrief = episode.script.scenes.map((scene, i) =>
    `Scene ${i + 1} (${scene.durationSec}s, ${scene.setting}): ${scene.summary}\n${scene.lines.map((line) => `${line.character}: ${line.text}`).join("\n")}`
  ).join("\n\n");
  return `Create a voiced, animated 9:16 episode of the established fictional series "${bible.series.title}". Episode ${episode.number}: "${episode.title}". Premise: ${bible.series.premise}. Tone: ${bible.series.tone}. Visual style: ${bible.series.styleGuide}.
This is a continuing story, NOT an advertisement. Preserve the exact recurring character identities, names, appearances and personalities below; do not invent replacement cast members. The cast members in this episode must all appear and speak. Every dialogue line belongs to the named character and must be delivered in that character's own consistent, distinct voice; do not merge character lines into a narrator track. Use an off-screen narrator only when the saved script explicitly contains a Narrator character. Use the provided scene progression and dialogue as the source of truth; preserve the story beats and dialogue faithfully while adapting timing to the animation engine. Show expressive acting, movement, reactions, visual storytelling and clear scene transitions. Keep the ending consistent with the episode's resolution or cliffhanger.
RECURRING CAST:
${castBrief}
EPISODE SCRIPT:
${scriptBrief}
Use 2 to 4 scenes, a clear visual hook, natural dialogue and a satisfying story progression. Do not mention NOVA or advertise a product unless the actual fictional story requires it.`;
}

async function renderAutonomousFilm(idea) {
  const contentType = ["story_episode", "useful_insight", "behind_the_scenes", "brand_demo"].includes(idea.contentType)
    ? idea.contentType : "useful_insight";
  let prompt;
  let storyEpisode = null;
  let storyBible = null;
  if (contentType === "story_episode") {
    const story = await getAutonomousStoryEpisode(idea);
    storyEpisode = story.episode;
    storyBible = story;
    prompt = autonomousStoryFilmPrompt(story, story.episode);
    // Keep the feed caption tied to the actual episode rather than a generic brand caption.
    if (idea.id) await queue.update(idea.id, {
      title: story.episode.title,
      caption: story.episode.logline,
      contentType,
      storySeriesId: story.series.id,
      storyEpisodeId: story.episode.id,
    });
  } else {
    // Non-episode videos also cast from the persistent Studio character library.
    let seriesList = await studioStory.listSeries("nova_media");
    if (!seriesList.length) {
      const starter = await studioStory.createFromTemplate("fruit_drama", "nova_media");
      seriesList = [starter.series];
    }
    const series = seriesList.find((entry) => entry.status === "active") || seriesList[0];
    storyBible = await studioStory.storyBible(series.id);
    const treatment = idea.videoBrief || idea.caption || idea.title;
    const direction = contentType === "brand_demo"
      ? "Create a specific, honest NOVA capability demonstration. Use a short character-led problem/solution scene: show the problem, dramatize the relevant capability, then show the result. Never depict features that are not stated in the supplied post."
      : contentType === "behind_the_scenes"
        ? "Create an honest, character-led behind-the-scenes explanation of the stated NOVA workflow. Show the steps visually; do not invent access, integrations, or completed work."
        : "Create a useful, entertaining mini-explainer. Teach one clear idea through a tiny story, not a sales pitch.";
    const supportedCast = storyBible.characters.filter((c) => ["fruit", "person", "robot"].includes(c.appearance?.kind));
    if (!supportedCast.length) throw new Error(`The Studio character library for "${series.title}" has no currently renderable characters. Add a fruit, person or robot character before generating videos.`);
    const castBrief = supportedCast.map((c) => `- ${c.name} (${c.role || "character"}): ${JSON.stringify(c.appearance)}; personality: ${(c.personality?.traits || []).join(", ")}; speech: ${c.personality?.speech || "natural"}; catchphrase: ${c.personality?.catchphrase || "none"}`).join("\\n");
    prompt = `Create a concise voiced animated 9:16 social video for NOVA Media. Content format: ${contentType}. Post title: ${idea.title}. Audience caption: ${idea.caption}. Creative treatment: ${treatment}. ${direction}
MANDATORY CAST — choose only from these existing NOVA Studio library characters, preserving their names, appearances and personalities:
${castBrief}
Choose the characters that best serve this story; use human-like people, fruit or robots as appropriate. Do not invent new cast members or change their established appearance. Use 1 to ${Math.min(4, supportedCast.length)} characters. Give each speaking character distinct dialogue and a distinct voice. Every on-screen character speaks their own dialogue; narration is optional and must never replace character dialogue. Use a strong first-second hook, 2 to 4 connected scenes, expressive acting, meaningful visual action and a memorable ending. Keep it under 40 seconds and family-friendly.`;
  }

  let saved;
  if (idea.studioFilmId) {
    // A quota retry reuses the exact approved storyboard, cast and dialogue.
    // Do not spend another creative-direction request just because TTS was rate-limited.
    saved = { id: idea.studioFilmId };
  } else {
    const film = await directFilm(prompt);
    if (storyBible) {
      const recurring = storyBible.characters.filter((c) => ["fruit", "person", "robot"].includes(c.appearance?.kind));
      const byName = new Map(recurring.map((c) => [c.name.toLowerCase(), c]));
      const castAssignments = film.cast.map((member, index) => {
        const established = byName.get(String(member.name || "").toLowerCase())
          || (!storyEpisode ? recurring[index % recurring.length] : null);
        if (!established) throw new Error(`Studio story continuity error: "${member.name}" is not a renderable character in "${storyBible.series.title}".`);
        return { ...member, name: established.name, appearance: established.appearance };
      });
      film.cast = castAssignments;
      if (storyEpisode) {
        const usedNames = new Set(film.cast.map((member) => member.name.toLowerCase()));
        const missing = [...new Set((storyEpisode.script?.scenes || []).flatMap((scene) => scene.lines || []).map((line) => line.character).filter((name) => name !== "Narrator"))]
          .filter((name) => !usedNames.has(name.toLowerCase()));
        if (missing.length) throw new Error(`Studio episode omitted recurring characters: ${missing.join(", ")}.`);
      }
    }
    saved = await studioFilms.save(film, "owner");
    if (idea.id) await queue.update(idea.id, { studioFilmId: saved.id });
  }
  // A finished autonomous film must contain real character speech. Never turn a
  // narration/provider failure into a successful silent MP4; leave the queue item
  // retryable and explain the failure to the owner instead.
  const job = await studioFilms.render(saved.id, "owner", { includeVoices: true });
  const deadline = Date.now() + 14 * 60 * 1000;
  while (Date.now() < deadline) {
    const status = (await studioVideos.list("owner")).find((entry) => entry.id === job.id);
    if (status?.status === "ready") {
      if (storyEpisode) await studioStory.setEpisodeStatus(storyEpisode.id, "produced");
      return { ...(await studioVideos.file(job.id, "owner")), studioVideoId: job.id, studioFilmId: saved.id, audioIncluded: true };
    }
    if (status?.status === "failed") throw new Error(status.error || "Character animation render failed.");
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error("Character animation render exceeded its 14-minute worker window.");
}
setAutonomousLibrary(studioLibrary, studioVideos, undefined, renderAutonomousFilm);

function quotaRetryAt(message) {
  const match = String(message || "").match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (match) {
    const seconds = (Number(match[1] || 0) * 3600) + (Number(match[2] || 0) * 60) + Number(match[3] || 0);
    if (seconds > 0) return new Date(Date.now() + Math.ceil(seconds * 1000)).toISOString();
  }
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}
function isProviderQuotaError(error) {
  return /quota exceeded|free.?tier.*limit|rate.?limit|429|high demand|too many requests|resource exhausted|temporarily unavailable|generate_content_free_tier_requests/i.test(String(error?.message || error));
}
async function createNativeQueueVideo(itemId) {
  const item = await queue.get(itemId);
  if (!item) throw new Error("Queue item not found.");
  await queue.update(itemId, { status: "rendering_video", approved: false, reviewNote: item.studioFilmId
    ? "NOVA is resuming audio production from the saved Studio film. The story and animation plan will not be regenerated."
    : "NOVA is producing the animated Studio video once. No image or slideshow substitute will be used." });
  try {
    const rendered = await renderAutonomousFilm(item);
    const videoDataUrl = String(rendered?.video || "");
    const comma = videoDataUrl.indexOf(",");
    if (!videoDataUrl.startsWith("data:video/mp4;base64,") || comma < 0) throw new Error("Studio did not return a valid MP4 video.");
    const data = Buffer.from(videoDataUrl.slice(comma + 1), "base64");
    if (!data.length) throw new Error("Studio returned an empty MP4.");
    const upload = await saveVideoUpload({ mimeType: "video/mp4", filename: `${String(item.title || "nova-story").replace(/[^a-z0-9-_]+/gi, "-").slice(0, 60)}.mp4`, data });
    const stored = await consumeVideoUpload(upload.uploadId, itemId);
    let updated = await queue.update(itemId, {
      media: { type: "video", mimeType: stored.mimeType, filename: stored.filename, size: stored.size, source: "nova-character-studio", studioVideoId: rendered.studioVideoId || null, studioFilmId: rendered.studioFilmId || item.studioFilmId || null, audioIncluded: rendered.audioIncluded === true, librarySaved: !!rendered.studioVideoId },
      status: "pending", approved: false, reviewNote: "Native Studio animation is ready. Review the finished video before approving or confirming publication.",
    });
    await logEvent("native_studio_video_attached_to_queue", { itemId, bytes: stored.size, filename: stored.filename });
    const autoApprove = (await getState()).autoApprove;
    if (autoApprove) {
      if ((updated.platforms || []).includes("tiktok")) {
        updated = await queue.update(itemId, { approved: true, status: "awaiting_tiktok_confirmation", reviewNote: "NOVA created and attached the Studio video. Review TikTok privacy options and confirm this post before it is sent." });
      } else {
        await approveAndSchedule({ ...updated, approved: true });
        updated = await queue.get(itemId);
      }
    }
    if (updated.scheduleSlot) {
      await dbQuery("update nova_schedule_slots set status=$2,item_id=$3,updated_at=now() where slot_key=$1", [updated.scheduleSlot, updated.status, itemId]);
    }
    return updated;
  } catch (error) {
    const message = String(error.message || error);
    if (isProviderQuotaError(error)) {
      const retryAfter = quotaRetryAt(message);
      await queue.update(itemId, {
        media: null, status: "paused_quota", approved: false, retryAfter,
        retryAttemptCount: Number(item.retryAttemptCount || 0),
        reviewNote: `Paused safely: the narration provider quota is exhausted. NOVA saved this film and will retry audio only after ${retryAfter}. No silent video will be published.`,
      });
      await logEvent("native_studio_video_paused_quota", { itemId, retryAfter, studioFilmId: item.studioFilmId || null });
    } else {
      await queue.update(itemId, { media: null, status: "failed", approved: false, reviewNote: `Studio video could not be completed: ${message.slice(0, 300)}. The saved film remains available for a deliberate retry.` });
      await logEvent("native_studio_video_generation_failed", { itemId, error: message.slice(0, 500) });
    }
    throw error;
  }
}
async function retryPausedQuotaItems() {
  const now = Date.now();
  const due = (await queue.all()).filter((item) => item.status === "paused_quota" && item.retryAfter && Date.parse(item.retryAfter) <= now);
  for (const item of due) {
    const claimed = await queue.update(item.id, { status: "rendering_video", retryAttemptCount: Number(item.retryAttemptCount || 0) + 1, approved: false,
      reviewNote: item.studioFilmId ? "The narration cooldown has passed. NOVA is retrying audio on the saved film; it will not regenerate the story or animation plan." : "The provider cooldown has passed. NOVA is retrying the unfinished video preparation." });
    if (claimed?.status === "rendering_video") {
      createNativeQueueVideo(item.id).catch((error) => logEvent("quota_retry_failed", { itemId: item.id, error: String(error.message || error).slice(0, 300) }).catch(() => {}));
    }
  }
  return due.length;
}
setPausedQuotaRetryHandler(retryPausedQuotaItems);
ensureFonts(); // captions use the bundled Inter font
const studioProjects = createProjects({ narration: studioCreator.audio, userImages: studioUserImages, db: studioDb, library: studioLibrary, videos: studioVideos, rasterize: (svg) => sharp(Buffer.from(svg)).png().toBuffer() });
const loginLimit = createRateLimiter({ windowMs: 15 * 60_000, max: 20 });
app.post("/api/auth/login", loginLimit, route(async (req, res) => res.json(await accounts.login(req.body || {}))));
app.post("/api/auth/register", loginLimit, route(async (req, res) => res.status(201).json(await accounts.register(req.body || {}))));
app.post("/api/auth/invite", route(async (req, res) => res.json(accounts.invite(req.body?.email))));
app.get("/api/member/settings", route(async (req, res) => res.json(await memberWorkspace.get(req.userId))));
app.put("/api/member/settings", route(async (req, res) => res.json(await memberWorkspace.update(req.userId, req.body || {}))));
app.get("/api/member/queue", route(async (req, res) => res.json(await memberWorkspace.listQueue(req.userId))));
app.post("/api/member/queue", route(async (req, res) => res.status(201).json(await memberWorkspace.createQueueItem(req.userId, req.body || {}))));
app.post("/api/member/queue/video-upload", syncLimit, route(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) return res.status(415).json({ error: "Upload an MP4 or MOV video file directly." });
  const filenameHeader = String(req.get("x-file-name") || "nova-member-video.mp4");
  let filename = "nova-member-video.mp4";
  try { filename = decodeURIComponent(filenameHeader).slice(0, 180) || filename; } catch { /* use safe default */ }
  const asset = await memberWorkspace.uploadVideo(req.userId, { mimeType: req.get("content-type"), filename, data: req.body });
  res.status(201).json(asset);
}));
app.post("/api/member/queue/:id/approve", route(async (req, res) => res.json(await memberWorkspace.approveQueueItem(req.userId, req.params.id))));
app.post("/api/member/queue/:id/publish/tiktok", syncLimit, route(async (req, res) => {
  const item = await memberWorkspace.claimPublish(req.userId, req.params.id);
  try {
    const result = await memberTikTok.publishVideo(req.userId, item, req.body || {});
    const updated = await memberWorkspace.recordPublishResult(req.userId, item.id, result);
    res.status(result.uncertain ? 202 : 200).json({ item: updated, result });
  } catch (error) {
    await memberWorkspace.recordPublishResult(req.userId, item.id, { ok: false, permanent: true, note: error.message });
    throw error;
  }
}));
app.post("/api/member/queue/:id/publish/tiktok/status", syncLimit, route(async (req, res) => {
  const item = await memberWorkspace.getQueueItem(req.userId, req.params.id);
  const publishId = item?.publish_result?.publishId;
  if (!publishId) return res.status(404).json({ error: "No TikTok publishing record exists for this draft." });
  const result = await memberTikTok.checkPublishStatus(req.userId, publishId);
  const updated = await memberWorkspace.refreshPublishResult(req.userId, item.id, result);
  res.json({ item: updated, result });
}));
app.get("/api/member/connections", route(async (req, res) => res.json(await memberConnections.list(req.userId))));
app.delete("/api/member/connections/:platform", route(async (req, res) => res.json(await memberConnections.disconnect(req.userId, req.params.platform))));
app.get("/api/member/platforms/tiktok/status", route(async (req, res) => res.json(await memberTikTok.status(req.userId))));
app.post("/api/member/platforms/tiktok/connect", oauthLimit, route(async (req, res) => res.json(await memberTikTok.begin(req.userId, String(req.body?.browserVerifier || "")))));
app.post("/api/member/platforms/facebook/connect", oauthLimit, route(async (req, res) => res.json(await memberSocial.beginMeta(req.userId, "facebook", String(req.body?.browserVerifier || "")))));
app.post("/api/member/platforms/instagram/connect", oauthLimit, route(async (req, res) => res.json(await memberSocial.beginMeta(req.userId, "instagram", String(req.body?.browserVerifier || "")))));
app.post("/api/member/platforms/youtube/connect", oauthLimit, route(async (req, res) => res.json(await memberSocial.beginYouTube(req.userId, String(req.body?.browserVerifier || "")))));
app.post("/api/member/platforms/tiktok/complete", oauthLimit, route(async (req, res) => {
  const result = await memberTikTok.complete({ code: String(req.body?.code || ""), state: String(req.body?.state || ""), browserVerifier: String(req.body?.browserVerifier || "") }, req.userId);
  if (!result) return res.status(400).json({ error: "This TikTok connection link is invalid, expired, or belongs to another browser/account." });
  res.json({ platform: "tiktok", connected: true, metadata: result.metadata });
}));
app.post("/api/member/platforms/facebook/complete", oauthLimit, route(async (req, res) => {
  const result = await memberSocial.completeMeta({ code: String(req.body?.code || ""), state: String(req.body?.state || ""), browserVerifier: String(req.body?.browserVerifier || "") }, "facebook", req.userId);
  if (!result) return res.status(400).json({ error: "This Facebook connection link is invalid, expired, or belongs to another browser/account." });
  res.json({ platform: "facebook", connected: true, metadata: result.metadata });
}));
app.post("/api/member/platforms/instagram/complete", oauthLimit, route(async (req, res) => {
  const result = await memberSocial.completeMeta({ code: String(req.body?.code || ""), state: String(req.body?.state || ""), browserVerifier: String(req.body?.browserVerifier || "") }, "instagram", req.userId);
  if (!result) return res.status(400).json({ error: "This Instagram connection link is invalid, expired, or belongs to another browser/account." });
  res.json({ platform: "instagram", connected: true, metadata: result.metadata });
}));
app.post("/api/member/platforms/youtube/complete", oauthLimit, route(async (req, res) => {
  const result = await memberSocial.completeYouTube({ code: String(req.body?.code || ""), state: String(req.body?.state || ""), browserVerifier: String(req.body?.browserVerifier || "") }, req.userId);
  if (!result) return res.status(400).json({ error: "This YouTube connection link is invalid, expired, or belongs to another browser/account." });
  res.json({ platform: "youtube", connected: true, metadata: result.metadata });
}));
app.get("/api/member/platforms/meta/callback", route(async (req, res) => {
  if (req.query.error) return res.status(400).send("Meta authorization was not completed. Return to NOVA and try again.");
  const callback = { code: String(req.query.code || ""), state: String(req.query.state || "") };
  const platform = callback.state.split(".")[0];
  if (!["facebook", "instagram"].includes(platform)) return res.status(400).send("Invalid Meta connection state.");
  const dashboard = (process.env.DASHBOARD_ORIGIN || "").split(",")[0].trim();
  if (!dashboard) return res.status(503).send("NOVA dashboard URL is not configured.");
  const query = new URLSearchParams({ member_oauth: platform, code: callback.code, state: callback.state });
  res.redirect(303, dashboard.replace(/\/$/, "") + "/?" + query.toString());
}));
app.get("/api/member/platforms/youtube/callback", route(async (req, res) => {
  if (req.query.error) return res.status(400).send("Google authorization was not completed. Return to NOVA and try again.");
  const callback = { code: String(req.query.code || ""), state: String(req.query.state || "") };
  if (!callback.state.startsWith("youtube.")) return res.status(400).send("Invalid YouTube connection state.");
  const dashboard = (process.env.DASHBOARD_ORIGIN || "").split(",")[0].trim();
  if (!dashboard) return res.status(503).send("NOVA dashboard URL is not configured.");
  const query = new URLSearchParams({ member_oauth: "youtube", code: callback.code, state: callback.state });
  res.redirect(303, dashboard.replace(/\/$/, "") + "/?" + query.toString());
}));
app.get("/api/studio/my-images", route(async (req, res) => res.json(await studioUserImages.list(req.userId))));
app.post("/api/studio/my-images", syncLimit, route(async (req, res) => res.status(201).json(await studioUserImages.upload(req.body || {}, req.userId))));
app.delete("/api/studio/my-images/:id", route(async (req, res) => res.json(await studioUserImages.remove(req.params.id, req.userId))));
app.post("/api/studio/episodes/:id/project", route(async (req, res) => {
  const episode = await studioStory.getEpisode(req.params.id);
  if (!episode) throw Object.assign(new Error("Episode not found"), { statusCode: 404 });
  const bible = await studioStory.storyBible(episode.seriesId);
  const draft = buildEpisodeProject({ series: bible.series, episode, characters: bible.characters });
  const project = await studioProjects.save(draft, req.userId);
  res.status(201).json({ project, note: "Editable scene project created. Generate visuals and narration in Scenes, review it, then render the MP4." });
}));
app.get("/api/studio/projects", route(async (req, res) => res.json(await studioProjects.list(req.userId))));
app.post("/api/studio/projects", route(async (req, res) => res.json(await studioProjects.save(req.body || {}, req.userId))));
app.post("/api/studio/projects/preview", route(async (req, res) => res.json(await studioProjects.preview(req.body || {}, req.userId))));
app.get("/api/studio/projects/:id", route(async (req, res) => res.json(await studioProjects.get(req.params.id, req.userId))));
app.post("/api/studio/projects/:id/render", aiLimit, route(async (req, res) => res.status(202).json(await studioProjects.render(req.params.id, req.userId))));
registerCreatorRoutes(app, { creator: studioCreator, route, aiLimit });
registerStudioRoutes(app, { videos: studioVideos, route, aiLimit, syncLimit, library: studioLibrary, story: studioStory, storyAI: studioStoryAI, images: studioImages, providers: studioProviders, kv: { load: kvLoad, save: kvSave }, logEvent });

const composer = createComposer({
  queue, platforms, logEvent, library: studioLibrary,
  scheduler: { approveAndSchedule, rejectItem, getScheduleSettings, getJobsForItem },
  media: { saveMedia, copyMedia, deleteMedia, hasVideoUpload, consumeVideoUpload, copyVideoMedia },
});
// Validation problems carry per-platform details, so these routes answer them directly.
const composerRoute = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e.details) return res.status(e.statusCode || 422).json({ error: e.message, details: e.details });
    res.status(e.statusCode || 500).json({ error: e.message || "Internal server error" });
  }
};
app.get("/api/composer/rules", route(async (req, res) => res.json(await composer.rules())));
app.post("/api/composer/video-upload", syncLimit, route(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) return res.status(415).json({ error: "Upload an MP4 or MOV video file directly." });
  const filenameHeader = String(req.get("x-file-name") || "nova-video.mp4");
  let filename = "nova-video.mp4";
  try { filename = decodeURIComponent(filenameHeader).slice(0, 180) || filename; } catch { /* use safe default */ }
  const asset = await saveVideoUpload({ mimeType: req.get("content-type"), filename, data: req.body });
  await logEvent("composer_video_uploaded", { uploadId: asset.uploadId, mimeType: asset.mimeType, bytes: asset.size });
  res.status(201).json(asset);
}));
app.post("/api/composer/posts", composerRoute(async (req, res) => res.status(201).json(await composer.createPosts(req.body))));
app.patch("/api/queue/:id", composerRoute(async (req, res) => res.json(await composer.editItem(req.params.id, req.body || {}))));
app.delete("/api/queue/:id/media", composerRoute(async (req, res) => res.json(await composer.removeMedia(req.params.id))));
app.get("/api/queue", route(async (req, res) => res.json(await queue.all())));
app.post("/api/queue/:id/video-upload", syncLimit, route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  if (!(item.platforms || []).some((p) => ["instagram", "tiktok"].includes(p))) return res.status(400).json({ error: "This video upload route is reserved for Instagram and TikTok queue items." });
  if (!Buffer.isBuffer(req.body)) return res.status(415).json({ error: "Upload an MP4 or MOV video file directly." });
  const filenameHeader = String(req.get("x-file-name") || "nova-video.mp4");
  let filename = "nova-video.mp4";
  try { filename = decodeURIComponent(filenameHeader).slice(0, 180) || filename; } catch { /* safe default */ }
  const upload = await saveVideoUpload({ mimeType: req.get("content-type"), filename, data: req.body });
  const stored = await consumeVideoUpload(upload.uploadId, item.id);
  const updated = await queue.update(item.id, {
    media: { type: "video", mimeType: stored.mimeType, filename: stored.filename, size: stored.size },
    status: "pending", reviewNote: "Video attached. Review the post before continuing.",
  });
  await logEvent("queue_video_attached", { itemId: item.id, mimeType: stored.mimeType, bytes: stored.size });
  res.json({ ok: true, item: updated, media: updated.media });
}));
app.post("/api/queue/:id/render-video", aiLimit, route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  if (!(item.platforms || []).some((p) => ["instagram", "tiktok"].includes(p))) return res.status(400).json({ error: "Only Instagram and TikTok posts require native Studio videos." });
  if (item.status === "posted") return res.status(409).json({ error: "A published post cannot be regenerated from the queue." });
  if (item.status === "rendering_video") return res.status(409).json({ error: "Studio production is already running for this item." });
  if (item.status === "paused_quota" && item.retryAfter && Date.parse(item.retryAfter) > Date.now()) return res.status(429).json({ error: `Narration is paused until ${item.retryAfter}. NOVA will retry after the cooldown during its next preparation run.`, retryAfter: item.retryAfter });
  await queue.update(item.id, { status: "rendering_video", approved: false, reviewNote: item.media?.type === "video"
    ? "Replacing the existing video with a fresh Studio render that includes character dialogue and NOVA's original soundtrack."
    : "NOVA is rendering the native Studio animation. Publishing is blocked until the MP4 is ready." });
  createNativeQueueVideo(item.id).catch((error) => logEvent("queue_video_retry_failed", { itemId: item.id, error: error.message }).catch(() => {}));
  res.status(202).json({ status: "rendering_video" });
}));
app.post("/api/queue/:id/media", route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  const mimeType = String(req.body.mimeType || "");
  const encoded = String(req.body.data || "");
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return res.status(400).json({ error: "A base64-encoded image is required" });
  const data = Buffer.from(encoded, "base64");
  if (!data.length || data.length > 8 * 1024 * 1024) return res.status(400).json({ error: "Image must be between 1 byte and 8 MB" });
  const asset = await saveMedia(item.id, { mimeType, data, altText: String(req.body.altText || item.title || "NOVA post image").slice(0, 300) });
  const updated = await queue.update(item.id, { media: { type: "image", mimeType: asset.mimeType, altText: asset.altText } });
  await logEvent("queue_image_attached", { itemId: item.id, mimeType: asset.mimeType, bytes: asset.size });
  res.json({ ok: true, item: updated, media: updated.media });
}));
app.post("/api/queue/:id/approve", route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  if (["rendering_video", "paused_quota"].includes(item.status)) return res.status(409).json({ error: "This Studio film is not audio-ready and cannot be approved or published." });
  await logEvent("approved", { id: item.id });
  await publish(item);
  res.json(await queue.get(item.id));
}));
app.post("/api/queue/:id/reject", route(async (req, res) => {
  const item = await rejectItem(req.params.id); // also cancels any scheduled publishing
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  res.json(item);
}));

app.get("/api/schedule", route(async (req, res) => res.json(await getScheduleSettings())));
app.put("/api/schedule", route(async (req, res) => res.json(await setScheduleSettings(req.body))));
app.post("/api/schedule/recommend", aiLimit, route(async (req, res) => {
  const settings = await getScheduleSettings();
  const recommendations = await recommendPostingTimes(Object.keys(platforms), settings.timezone);
  await logEvent("schedule_recommendations_generated", { recommendations });
  res.json({ ...recommendations, disclaimer: "AI estimates only; account-specific analytics are not connected." });
}));
app.get("/api/schedule/jobs", route(async (req, res) => {
  await ensureSchedulerSchema();
  const { query } = await import("./store.js");
  const result = await query("select * from nova_publish_jobs order by scheduled_at asc limit 200");
  res.json(result.rows);
}));
app.post("/api/schedule/jobs/:id/retry", route(async (req, res) => {
  if (req.body.verifiedNotPublished !== true) return res.status(400).json({ error: "Confirm that the platform did not publish this item before retrying." });
  const { query } = await import("./store.js");
  const updated = await query("update nova_publish_jobs set status='scheduled',scheduled_at=now(),attempts=0,result=null,updated_at=now() where id=$1 and status in ('failed','needs_review') returning *", [req.params.id]);
  if (!updated.rows[0]) return res.status(404).json({ error: "Retryable job not found" });
  const item = await queue.get(updated.rows[0].item_id);
  if (item) {
    const results = { ...(item.results || {}) };
    delete results[updated.rows[0].platform];
    await queue.update(item.id, { status: "scheduled", results, reviewNote: null });
  }
  await logEvent("publish_job_manually_retried", { jobId: updated.rows[0].id, itemId: updated.rows[0].item_id, platform: updated.rows[0].platform });
  res.json(updated.rows[0]);
}));

app.post("/api/animation/direct", aiLimit, route(async (req, res) => {
  const prompt = String(req.body.prompt || "").trim().slice(0, 2000);
  if (!prompt) return res.status(400).json({ error: "Describe the story first." });
  res.json(await directFilm(prompt));
}));

// Prompt-directed animation films: save the validated editable film, then export it through FFmpeg.
app.get("/api/animation/films", route(async (req, res) => res.json(await studioFilms.list(req.userId))));
app.get("/api/animation/films/:id", route(async (req, res) => res.json({ film: await studioFilms.get(req.params.id, req.userId) })));
app.post("/api/animation/films", route(async (req, res) => {
  const saved = await studioFilms.save(req.body?.film, req.userId);
  await logEvent("animation_film_saved", { filmId: saved.id });
  res.status(201).json(saved);
}));
app.put("/api/animation/films/:id", route(async (req, res) => {
  const saved = await studioFilms.update(req.params.id, req.body?.film, req.userId);
  await logEvent("animation_film_updated", { filmId: saved.id });
  res.json(saved);
}));
app.post("/api/animation/films/:id/render", aiLimit, route(async (req, res) => {
  const job = await studioFilms.render(req.params.id, req.userId, { includeVoices: req.body?.includeVoices !== false });
  await logEvent("animation_film_render_started", { filmId: req.params.id, videoId: job.id });
  res.status(202).json(job);
}));

// Persistent NOVA conversations and imported external histories.
app.get("/api/conversations", route(async (req, res) => res.json(await listConversations({ platform: req.query.platform, kind: req.query.kind, search: req.query.search, limit: req.query.limit }))));
app.post("/api/conversations", route(async (req, res) => {
  const conversation = await createConversation({ kind: req.body.kind || "human", platform: req.body.platform || "manual", title: req.body.title || "New conversation", contactName: req.body.contactName || null, metadata: req.body.metadata || {} });
  res.status(201).json(conversation);
}));
app.get("/api/conversations/:id/messages", route(async (req, res) => {
  const conversation = await findConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found" });
  res.json(await getMessages(req.params.id, req.query.limit));
}));
app.get("/api/conversations/:id/export", route(async (req, res) => {
  const conversation = await findConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found" });
  res.json({ ...conversation, messages: await getMessages(req.params.id, 500) });
}));
app.delete("/api/conversations/:id", route(async (req, res) => {
  const deleted = await deleteConversation(req.params.id);
  if (!deleted) return res.status(404).json({ error: "Conversation not found" });
  await logEvent("conversation_deleted", { conversationId: req.params.id });
  res.json({ ok: true });
}));
app.post("/api/conversations/import", aiLimit, route(async (req, res) => {
  const payloads = Array.isArray(req.body) ? req.body : [req.body];
  if (!payloads.length || payloads.length > 100) return res.status(400).json({ error: "Import must contain between 1 and 100 conversations" });
  const results = [];
  for (const payload of payloads) {
    const result = await importConversation(payload);
    results.push(result);
    await logEvent("conversation_imported", { conversationId: result.conversation.id, imported: result.imported, platform: result.conversation.platform });
  }
  res.status(201).json(Array.isArray(req.body) ? { conversations: results, imported: results.reduce((sum, r) => sum + r.imported, 0) } : results[0]);
}));
// Personal-manager workspace: durable projects and tasks, scoped to the authenticated owner.
app.get("/api/manager/projects", route(async (req, res) => res.json(await listProjects(req.userId))));
app.post("/api/manager/projects", route(async (req, res) => res.status(201).json(await createProject(req.body || {}, req.userId))));
app.patch("/api/manager/projects/:id", route(async (req, res) => res.json(await updateProject(req.params.id, req.body || {}, req.userId))));
app.get("/api/manager/tasks", route(async (req, res) => res.json(await listTasks({ ownerId: req.userId, status: req.query.status, projectId: req.query.projectId, limit: req.query.limit }))));
app.post("/api/manager/tasks", route(async (req, res) => res.status(201).json(await createTask(req.body || {}, req.userId))));
app.patch("/api/manager/tasks/:id", route(async (req, res) => res.json(await updateTask(req.params.id, req.body || {}, req.userId))));

app.get("/api/ai/providers", (req, res) => res.json({ active: process.env.AI_PROVIDER || "gemini", providers: providerStatus() }));
app.get("/api/reminders/due", route(async (req, res) => {
  const now = Date.now();
  const rows = await listTasks({ ownerId: req.userId, limit: 100 });
  res.json(rows.filter((t) => t.due_at && !["done", "cancelled"].includes(t.status) && +new Date(t.due_at) <= now && now - new Date(t.due_at) < 864e5)
    .map((t) => ({ id: String(t.id), title: t.title, dueAt: t.due_at })));
}));
const assistant = createAssistant({ query: dbQuery, listTasks, updateTask, queueAll: queue.all });
app.post("/api/chat", aiLimit, route(async (req, res) => {
  const message = stripWake(req.body.message || "");
  if (!message || message.length > 10000) return res.status(400).json({ error: "Message must be 1–10000 characters" });
  let conversation = req.body.conversationId ? await findConversation(req.body.conversationId) : null;
  if (req.body.conversationId && !conversation) return res.status(404).json({ error: "Conversation not found" });
  if (conversation && conversation.kind !== "assistant") return res.status(400).json({ error: "Chat can only continue NOVA assistant conversations. Start a new chat instead." });
  if (!conversation) conversation = await createConversation({ kind: "assistant", platform: "nova", title: message.slice(0, 70) || "NOVA chat" });
  await addMessage(conversation.id, { role: "user", sender: "you", content: message });
  let reply = await memoryCommand(message) || await assistant(message, req.userId);
  // Small, explicit tool layer: these commands execute NOVA's own reversible controls or read-only queries.
  const reminder = reply ? null : parseReminder(message);
  if (reminder) {
    await createTask(reminder, req.userId);
    reply = `Reminder saved: “${reminder.title}” on ${new Date(reminder.dueAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} (Nairobi time).`;
  }
  if (reply) {} else if (/^(pause|stop) (all )?(publishing|posting)$/i.test(message)) {
    await setState({ paused: true });
    await logEvent("chat_tool_pause_publishing", { conversationId: conversation.id });
    reply = "Publishing is paused. Scheduled jobs will remain queued.";
  } else if (/^(resume|restart|unpause) (all )?(publishing|posting)$/i.test(message)) {
    await setState({ paused: false });
    await logEvent("chat_tool_resume_publishing", { conversationId: conversation.id });
    reply = "Publishing has been resumed. Due jobs can now run.";
  } else if (/^(show|list|what(?:'s| is) in) (my )?(queue|upcoming posts|scheduled posts)$/i.test(message)) {
    const items = await queue.all();
    const jobs = await (await import("./store.js")).query("select platform,status,scheduled_at,item_id from nova_publish_jobs where status in ('scheduled','processing','needs_review') order by scheduled_at asc limit 30");
    reply = `Queue: ${items.length} items.\n` + (jobs.rows.length ? jobs.rows.map((j) => `${j.platform}: ${j.status} — ${new Date(j.scheduled_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} (item ${j.item_id})`).join("\n") : "No active scheduled publishing jobs.");
  } else if (/^(show|list|what are) (my )?(platforms|connections|connected platforms)$/i.test(message)) {
    reply = Object.entries(platforms).map(([name, adapter]) => `${name}: ${adapter.enabled() ? "connected" : "unavailable"}`).join("\n");
  } else {
    const showTasks = /^(show|list) (my )?tasks$/i.test(message);
    const showProjects = /^(show|list) (my )?projects$/i.test(message);
    const todayPlan = /^(what should i work on today|what's on my plate today|show my plan for today|plan my day|daily briefing|brief me)$/i.test(message);
    const animateMatch = message.match(/^(?:please\s+)?(?:create|make|plan)(?: me)? (?:an? )?(?:animation|animated video|video) (?:about|on|for)\s+(.+)$/i);
    const addTask = message.match(/^(?:add|create|make)(?: a)? task\s*:\s*(.+)$/i)
      || message.match(/^(?:add|create|make)(?: a)? task\s+(?:called|named)\s+(.+)$/i)
      || message.match(/^remind me to\s+(.+)$/i)
      || message.match(/^i need to remember to\s+(.+)$/i);
    const addProject = message.match(/^(?:create|start|track)(?: a)? project\s*:\s*(.+)$/i)
      || message.match(/^(?:create|start) (?:a )?project (?:called|named)\s+(.+)$/i);
    const completeTask = message.match(/^(?:complete|finish|done|mark complete) task #?(\d+)$/i);
    const startTask = message.match(/^(?:start|begin) task #?(\d+)$/i);
    if (animateMatch) {
      const plan = await studioCreator.plan({ topic: animateMatch[1], seconds: 30, style: "cinematic 3D animation" });
      const project = await studioProjects.save({ title: plan.title, doc: { format: "9:16", style: "cinematic 3D animation", captions: true, music: "calm", musicVolume: 0.3, voice: "Kore", scenes: plan.scenes } }, req.userId);
      await logEvent("chat_animation_project_created", { projectId: project.id, title: project.title, scenes: plan.scenes.length });
      reply = `I created an editable animation plan: “${project.title}” (${plan.scenes.length} scenes, project ${project.id}). Open Studio → Animation Studio → AI scene builder, open the saved project, then choose “Make missing visuals + narration” and “Render video”. The plan is saved; visuals and voice have not been generated yet.`;
    } else if (todayPlan) {
      const rows = await listTasks({ ownerId: req.userId, limit: 100 });
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const dueToday = rows.filter((t) => t.due_at && new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t.due_at)) === today);
      const active = rows.filter((t) => t.status === "in_progress");
      const selected = [...new Map([...rows.filter((t) => t.due_at && new Date(t.due_at) < new Date() && !["done", "cancelled"].includes(t.status)), ...dueToday, ...active, ...rows.filter((t) => t.priority === "high")].map((t) => [String(t.id), t])).values()].slice(0, 12);
      reply = selected.length ? `Here is your plan for today (Nairobi time):\n${selected.map((t, i) => `${i + 1}. [${t.status}, ${t.priority}] ${t.title}${t.due_at ? ` — due ${new Date(t.due_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}` : ""}`).join("\n")}\n\nI used your saved tasks; choose what matters most if priorities have changed.` : "Your task list is clear for today. Add anything you want me to track, or tell me which project you're working on.";
    } else if (showTasks) {
      const rows = await listTasks({ ownerId: req.userId, limit: 50 });
      reply = rows.length ? rows.map((t) => `Task #${t.id} [${t.status}, ${t.priority}]: ${t.title}${t.due_at ? ` — due ${new Date(t.due_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}` : ""}`).join("\n") : "You have no tasks saved yet.";
    } else if (showProjects) {
      const rows = await listProjects(req.userId);
      reply = rows.length ? rows.map((p) => `Project #${p.id} [${p.status}]: ${p.title} — ${p.open_tasks} open tasks`).join("\n") : "You have no projects saved yet.";
    } else if (addTask) {
      const task = await createTask({ title: addTask[1] }, req.userId);
      reply = `Saved task #${task.id}: ${task.title}. This saves the task, but no phone notification is scheduled yet.`;
    } else if (addProject) {
      const project = await createProject({ title: addProject[1] }, req.userId);
      reply = `Created project #${project.id}: ${project.title}.`;
    } else if (completeTask) {
      const task = await updateTask(completeTask[1], { status: "done" }, req.userId);
      reply = `Marked task #${task.id} complete: ${task.title}.`;
    } else if (startTask) {
      const task = await updateTask(startTask[1], { status: "in_progress" }, req.userId);
      reply = `Marked task #${task.id} in progress: ${task.title}.`;
    } else {
    const createMatch = message.match(/^(?:please\s+)?(?:create|generate|prepare)\s+(?:a\s+)?(?:social\s+)?(?:post|content|idea)\s+(?:about|on|for)\s+(.+)$/i);
    if (createMatch) {
      const idea = await generateIdea(createMatch[1], await buildIdeaContext());
      const targets = Object.keys(platforms).filter((name) => platforms[name].enabled());
      const item = await queue.add({ ...idea, platforms: targets });
      await logEvent("chat_tool_idea_generated", { id: item.id, title: item.title, platforms: targets });
      const autoApproved = (await getState()).autoApprove && !targets.includes("instagram");
      if (autoApproved) {
        await queue.update(item.id, { approved: true });
        await approveAndSchedule(item);
      }
      const imageRequired = targets.includes("instagram");
      reply = `I created “${item.title}” and added it to your queue. ${targets.length ? `Available platforms: ${targets.join(", ")}.` : "No social publishing platforms are connected yet."} ${autoApproved ? "It was auto-approved and scheduled where possible." : imageRequired ? "Instagram needs an image or video, so it is waiting for you to attach media and approve the post." : "It is waiting for your approval."}`;
    }
    }
  }
  if (!reply) {
    const history = (await getMessages(conversation.id, 30)).filter((m) => ["user", "assistant"].includes(m.role)).map((m) => ({ role: m.role, content: m.content }));
    const state = await getState();
    const queueItems = await queue.all();
    const platformSummary = [...Object.entries(platforms).map(([name, adapter]) => `${name}:${adapter.enabled() ? "connected" : "unavailable"}`), `whatsapp-business:${whatsappEnabled() ? "connected" : "unavailable"}`].join(", ");
    const contextualSystem = `You are NOVA, an AI assistant and communications manager. You have an AI text-generation provider available through chatWithHistory and content-generation functions in this application. You CAN write captions, post copy, scripts, ideas, and message drafts. Never claim that you lack a writing engine or content-generation capability. When asked to write a caption or message, write it directly in the reply; do not refuse or invent a missing tool. You can create a social post through the explicit “create a post about [topic]” workflow, which generates an idea and adds it to the queue. You can report queue and publishing state from the live data included below. Be precise about the distinction between drafting, saving, scheduling, sending, and publishing: only claim an action after its corresponding operation confirms success. The current chat command layer does NOT support arbitrary exact-time scheduling or recipient lookup/send commands yet; do not pretend those actions were completed. If a user requests an exact schedule, explain what detail or supported workflow is needed and never silently substitute the normal recommended slot. If asked to send a message, explain that direct sending currently works only from an existing supported Instagram or WhatsApp conversation via its send action; recipient discovery and free-form chat-to-contact sending are not implemented yet. Do not claim access to private conversations in ChatGPT, Claude, Meta AI or social apps unless explicitly imported or connected through an authorized integration. Current NOVA state: publishing ${state.paused ? "PAUSED" : "ACTIVE"}; auto-approval ${state.autoApprove ? "ON" : "OFF"}; queue contains ${queueItems.length} items; platform availability: ${platformSummary}. You can execute these commands when asked: pause/resume publishing; show queue/platforms/tasks/projects; answer what should I work on today from saved tasks; add task: [title] or remind me to [task]; create project: [title]; complete task #[id]; start task #[id]; create a post about [topic]. Never claim a task or project action succeeded unless the database operation completed.`;
    reply = await chatWithHistory(history, { provider: req.body.provider, system: contextualSystem + await memoryContext() + await managerContext(req.userId) });
  }
  await addMessage(conversation.id, { role: "assistant", sender: "NOVA", content: reply });
  await logEvent("assistant_replied", { conversationId: conversation.id, provider: req.body.provider || process.env.AI_PROVIDER || "gemini" });
  res.json({ reply, conversationId: conversation.id });
}));

// Instagram webhooks: Meta verifies the callback token, then signs POST bodies with the app secret.
app.get("/webhooks/instagram", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && process.env.META_WEBHOOK_VERIFY_TOKEN && token === process.env.META_WEBHOOK_VERIFY_TOKEN && challenge) return res.status(200).send(String(challenge));
  return res.sendStatus(403);
});
app.post("/webhooks/instagram", route(async (req, res) => {
  const appSecret = process.env.META_APP_SECRET;
  const signature = req.get("x-hub-signature-256") || "";
  if (!appSecret) return res.status(503).json({ error: "META_APP_SECRET is required to verify Instagram webhooks." });
  const expected = `sha256=${createHmac("sha256", appSecret).update(req.rawBody || Buffer.from(" ")).digest("hex")}`;
  const a = Buffer.from(expected); const b = Buffer.from(signature);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return res.sendStatus(401);
  await ingestInstagramWebhook(req.body);
  res.sendStatus(200);
}));

// WhatsApp Business Cloud API webhook: public callback is verified by Meta's verify token.
app.get("/webhooks/whatsapp", (req, res) => {
  const challenge = verifyWebhook(req.query["hub.mode"], req.query["hub.verify_token"], req.query["hub.challenge"]);
  if (challenge) return res.status(200).send(challenge);
  return res.sendStatus(403);
});
app.post("/webhooks/whatsapp", route(async (req, res) => {
  const appSecret = process.env.META_APP_SECRET;
  const signature = req.get("x-hub-signature-256") || "";
  if (process.env.NODE_ENV === "production" && !appSecret) return res.status(503).json({ error: "META_APP_SECRET is required to verify production webhooks" });
  if (appSecret) {
    const expected = `sha256=${createHmac("sha256", appSecret).update(req.rawBody || Buffer.from(" ")).digest("hex")}`;
    const a = Buffer.from(expected); const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return res.sendStatus(401);
  }
  await ingestWebhook(req.body);
  res.sendStatus(200);
}));
app.post("/api/conversations/:id/send", route(async (req, res) => {
  const conversation = await findConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found" });
  const text = String(req.body.message || "");
  if (conversation.platform === "instagram") {
    const result = await sendInstagramMessage(conversation, text);
    await logEvent("instagram_message_sent", { conversationId: conversation.id, providerMessageId: result.messageId });
    return res.json(result);
  }
  if (conversation.platform !== "whatsapp" || !conversation.external_id) return res.status(400).json({ error: "Sending is supported only for connected Instagram or WhatsApp Business conversations." });
  const result = await sendWhatsAppText(conversation.external_id, text);
  const providerMessageId = result.messages?.[0]?.id || null;
  await addMessage(conversation.id, { role: "assistant", sender: "NOVA", content: text, externalId: providerMessageId, source: "whatsapp" });
  await logEvent("whatsapp_message_sent", { conversationId: conversation.id, providerMessageId });
  res.json({ ok: true, providerMessageId });
}));

// Comment autopilot: off by default. Draft mode prepares replies for approval; auto mode only sends low-risk replies that pass every check.
app.get("/api/facebook/comments/autopilot", route(async (req, res) => res.json(await getAutopilotOverview())));
app.put("/api/facebook/comments/autopilot", route(async (req, res) => res.json(await setAutopilotSettings(req.body || {}))));
app.post("/api/facebook/comments/autopilot/run", syncLimit, aiLimit, route(async (req, res) => res.json(await runCommentAutopilot())));
app.get("/api/facebook/comments/automation", route(async (req, res) => res.json(await listAutomation())));
app.post("/api/facebook/comments/automation/:id/approve", route(async (req, res) => res.json(await approveAutomation(req.params.id, req.body?.message))));
app.post("/api/facebook/comments/automation/:id/dismiss", route(async (req, res) => res.json(await dismissAutomation(req.params.id))));

// Instagram comments: recent-media sync, webhook ingestion, threaded replies.
app.get("/api/instagram/comments", route(async (req, res) => res.json(await listInstagramComments({ search: req.query.search, limit: req.query.limit }))));
app.post("/api/instagram/inbox/sync", syncLimit, route(async (req, res) => { const result = await syncInstagramConversations({ limit: req.body.limit || 30 }); await logEvent("instagram_inbox_synced", result); res.json(result); }));
app.post("/api/instagram/comments/sync", syncLimit, route(async (req, res) => { const result = await syncInstagramComments({ mediaLimit: req.body.mediaLimit || 12 }); await logEvent("instagram_comments_synced", result); res.json(result); }));
app.get("/api/instagram/comments/:id/thread", route(async (req, res) => { const result = await getInstagramCommentThread(req.params.id); if (!result) return res.status(404).json({ error: "Instagram comment not found. Sync comments first or wait for a webhook." }); res.json(result); }));
app.post("/api/instagram/comments/:id/reply", route(async (req, res) => { const result = await replyToInstagramComment(req.params.id, req.body.message); await logEvent("instagram_comment_replied", { commentId: req.params.id, replyId: result.id }); res.json(result); }));

// Facebook Page comment manager: historical backfill, live sync, threaded replies.
app.get("/api/facebook/comments", route(async (req, res) => res.json(await listFacebookComments({ search: req.query.search, limit: req.query.limit }))));
app.get("/api/facebook/comments/status", route(async (req, res) => res.json(await getFacebookCommentSyncStatus())));
app.post("/api/facebook/comments/sync", syncLimit, route(async (req, res) => {
  const mode = req.body.mode === "backfill" ? "backfill" : "recent";
  const result = await syncFacebookComments({ mode, maxPosts: req.body.maxPosts || 10 });
  await logEvent("facebook_comments_synced", result);
  res.json(result);
}));
app.get("/api/facebook/comments/:id/thread", route(async (req, res) => {
  const result = await getFacebookCommentThread(req.params.id);
  if (!result) return res.status(404).json({ error: "Facebook comment not found. Sync comments first." });
  res.json(result);
}));
app.post("/api/facebook/comments/:id/draft", route(async (req, res) => {
  res.json(await draftFacebookCommentReply(req.params.id));
}));
app.post("/api/facebook/comments/:id/reply", route(async (req, res) => {
  const result = await replyToFacebookComment(req.params.id, req.body.message);
  await logEvent("facebook_comment_replied", { commentId: req.params.id, replyId: result.id });
  res.json(result);
}));

app.get("/api/log", route(async (req, res) => res.json(await readLog())));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return;
  res.status(err.statusCode || err.status || 500).json({ error: err.message || "Internal server error" });
});

const port = process.env.PORT || 3001;
app.listen(port, async () => {
  console.log(`NOVA core running on port ${port}`);
  try { await ensureConversationSchema(); await ensureSchedulerSchema(); await ensureFacebookCommentsSchema(); await ensureInstagramEngagementSchema(); }
  catch (error) { console.error("NOVA schema initialization failed:", error.message); }
  try { await initializeTikTokConnection(); } catch (error) { console.error("TikTok connection cache initialization failed:", error.message); }
  startScheduler();
  // Keep recent posts and previously imported comment threads fresh while the service is awake.
  const syncComments = () => syncFacebookComments({ mode: "recent", maxPosts: 10 }).then(() => runCommentAutopilot()).catch((error) => logEvent("facebook_comment_sync_failed", { error: error.message }));
  setTimeout(syncComments, 15000);
  setInterval(syncComments, 5 * 60 * 1000);
});
