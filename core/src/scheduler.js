import { DateTime } from "luxon";
import { query, withTransaction, load, save } from "./store.js";
import { queue } from "./queue.js";
import { generateIdea, generatePostImage } from "./brain.js";
import { saveMedia, saveVideoUpload, consumeVideoUpload, getVideoMedia, deleteMedia, reserveDailyImage, purgeOrphanMedia } from "./media.js";
import { pickSlot, computeItemStatus, retryDecision } from "./schedule-logic.js";
import { buildIdeaContext } from "./content-context.js";
import { getState } from "./state.js";
import { logEvent } from "./log.js";
import { platforms } from "./platforms/index.js";
import { renderTemplate, sizeForPlatform } from "./studio/graphics.js";

const DEFAULTS = {
  timezone: "Africa/Nairobi",
  platforms: Object.fromEntries(
    Object.keys(platforms).map((name) => [name, { enabled: false, days: [1,2,3,4,5,6,7], times: ["18:30"] }])
  ),
};

let autonomousLibrary = null;
let autonomousVideos = null;
let autonomousGraphicRenderer = renderTemplate;
let autonomousFilmRenderer = null;

export function setAutonomousLibrary(library, videos = null, graphicRenderer = renderTemplate, filmRenderer = null) {
  autonomousLibrary = library || null;
  autonomousVideos = videos || null;
  autonomousGraphicRenderer = typeof graphicRenderer === "function" ? graphicRenderer : renderTemplate;
  autonomousFilmRenderer = typeof filmRenderer === "function" ? filmRenderer : null;
}

// Instagram Reels must come from NOVA's native character-animation film engine.
 // The image-sequence renderer is a separate fallback for platforms that accept
 // slideshow-style videos; it must never substitute for an animated Studio story.
export function shouldUseSlideshowFallback(platform) {
  return !["instagram", "tiktok"].includes(platform);
}

function isProviderQuotaError(error) {
  return /quota|rate.?limit|429|high demand|too many requests|resource exhausted|temporarily unavailable|free.?tier.*limit/i.test(String(error?.message || error));
}

function providerRetryAt(error) {
  const message = String(error?.message || error);
  const match = message.match(/retry(?:\s+in|\s+after)\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  const seconds = match ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : 0;
  return new Date(Date.now() + Math.max(60 * 60, seconds) * 1000).toISOString();
}

function imageRelevance(asset, idea) {
  const source = `${asset.title || ""} ${asset.prompt || ""}`.toLowerCase();
  const words = `${idea.title || ""} ${idea.caption || ""} ${idea.imagePrompt || ""}`.toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/).filter((word) => word.length >= 4);
  const unique = [...new Set(words)];
  return unique.reduce((score, word) => score + (source.includes(word) ? 1 : 0), 0);
}

async function shouldRenderFacebookVideo(idea) {
  if (idea.contentType !== "story_episode") return false;
  const cutoff = Date.now() - 4 * 24 * 60 * 60 * 1000;
  return !(await queue.all()).some((item) =>
    item.id !== idea.id &&
    (item.platforms || []).includes("facebook") &&
    item.media?.type === "video" &&
    Date.parse(item.created || item.scheduledFor || "") >= cutoff
  );
}

async function attachRelevantLibraryMedia(item, platform, idea) {
  if (!autonomousLibrary || !["facebook", "instagram", "tiktok"].includes(platform)) return false;
  const assets = await autonomousLibrary.listAssets({ status: "approved", limit: 100 });
  const ranked = assets
    .filter((asset) => asset.kind === "image" && asset.license && asset.license !== "unknown")
    .map((asset) => ({ asset, score: imageRelevance(asset, idea) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  // Facebook can use an original NOVA poster. Instagram does not generate a
  // poster here: its autonomous output is a native animated Studio film, not a
  // sequence of still images assembled into an MP4.
  let nativeAsset = null;
  if (platform === "facebook") {
    try {
      const graphic = await autonomousGraphicRenderer("poster", {
        title: String(idea.title || "NOVA update").slice(0, 120),
        subtitle: String(idea.caption || idea.description || idea.body || idea.title || "").slice(0, 200),
      }, { size: sizeForPlatform(platform), genre: "entertainment" });
      if (graphic?.data && graphic.mimeType === "image/png") {
        nativeAsset = await autonomousLibrary.saveAsset({
          method: "template_graphic",
          provider: "nova-native-studio",
          title: `NOVA original: ${String(idea.title || "Social post").slice(0, 120)}`,
          prompt: `Original NOVA-designed ${platform} post graphic for: ${String(idea.title || "")}. ${String(idea.caption || "")}`.slice(0, 1800),
          mimeType: graphic.mimeType,
          data: graphic.data,
          status: "approved",
          meta: { ...(graphic.meta || {}), generatedFor: platform, autonomous: true, engine: "nova-svg-templates" },
        });
        await logEvent("autonomous_native_graphic_created", { itemId: item.id, assetId: nativeAsset.id, platform, method: "nova-svg-templates" });
      }
    } catch (graphicError) {
      await logEvent("autonomous_native_graphic_failed", { itemId: item.id, platform, error: graphicError.message });
    }
  }

  // Native Studio animation is always attempted first. Slideshow assembly is
  // permitted only on platforms where it is an acceptable substitute.
  const facebookVideoAllowed = platform !== "facebook" || await shouldRenderFacebookVideo(idea);
  if ((nativeAsset || ["instagram", "tiktok"].includes(platform)) && facebookVideoAllowed && process.env.NOVA_AUTONOMOUS_VIDEO_ENABLED !== "false") {
    let video = null;
    let videoSource = null;
    if (autonomousFilmRenderer) {
      try {
        video = await autonomousFilmRenderer(idea);
        if (video?.video) videoSource = "nova-character-studio";
      } catch (filmError) {
        await logEvent("autonomous_character_film_failed", { itemId: item.id, platform, error: filmError.message });
        if (isProviderQuotaError(filmError)) throw filmError;
      }
    }
    if (!videoSource && autonomousVideos && shouldUseSlideshowFallback(platform)) {
      try {
        await autonomousVideos.assertReady();
        const selectedAssets = [nativeAsset, ...ranked.slice(0, 3).map((entry) => entry.asset)].filter(Boolean);
        const job = await autonomousVideos.create({
          assetIds: selectedAssets.map((asset) => asset.id),
          secondsEach: 3,
          title: idea.title,
          music: true,
        });
        for (let attempt = 0; attempt < 90; attempt++) {
          const status = (await autonomousVideos.list()).find((entry) => entry.id === job.id);
          if (status?.status === "ready") { video = await autonomousVideos.file(job.id); break; }
          if (status?.status === "failed") throw new Error(status.error || "NOVA video rendering failed.");
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        if (video?.video) videoSource = "nova-local-slideshow";
        else throw new Error("Local video rendering did not finish within 90 seconds.");
      } catch (videoError) {
        await logEvent("autonomous_library_video_failed", { itemId: item.id, platform, error: videoError.message });
      }
    }
    if (video?.video) {
      const encoded = video.video.replace(/^data:video\/mp4;base64,/, "");
      const data = Buffer.from(encoded, "base64");
      if (!data.length) throw new Error("The rendered video was empty.");
      const upload = await saveVideoUpload({ mimeType: "video/mp4", filename: `${String(idea.title || "nova-post").replace(/[^a-z0-9-_]+/gi, "-").slice(0, 60)}.mp4`, data });
      const stored = await consumeVideoUpload(upload.uploadId, item.id);
      await queue.update(item.id, { media: { type: "video", mimeType: stored.mimeType, filename: stored.filename, size: stored.size, source: videoSource, studioVideoId: video.studioVideoId || null, studioFilmId: video.studioFilmId || null, audioIncluded: video.audioIncluded === true, librarySaved: !!video.studioVideoId } });
      await logEvent("autonomous_library_video_attached", { itemId: item.id, assetId: nativeAsset?.id || null, platform, source: videoSource });
      return true;
    }
  }

  // Instagram is native-animation-only in the autonomous pipeline. Do not
  // downgrade a failed Studio film to a still-image slideshow or static poster.
  // Leave the slot retryable so the next preparation pass can retry the real film.
  if (["instagram", "tiktok"].includes(platform)) {
    await logEvent("autonomous_native_film_required", {
      itemId: item.id, platform, videoReady: false, slideshowFallback: "blocked",
    });
    return false;
  }

  const selected = nativeAsset || ranked[0]?.asset;
  if (!selected) return false;
  const media = await autonomousLibrary.copyToItem(selected.id, item.id, { platform });
  await queue.update(item.id, { media });
  await logEvent(nativeAsset ? "autonomous_native_graphic_attached" : "autonomous_library_media_attached", {
    itemId: item.id, assetId: selected.id, platform,
    ...(nativeAsset ? { method: "nova-svg-templates" } : { score: ranked[0]?.score }),
  });
  return true;
}

let ticking = false;
let lastMediaPurge = 0;
let timer;

export async function getScheduleSettings() {
  const saved = await load("schedule_settings", DEFAULTS);
  const merged = { ...DEFAULTS, ...saved, platforms: { ...DEFAULTS.platforms, ...(saved.platforms || {}) } };
  for (const [name, adapter] of Object.entries(platforms)) {
    merged.platforms[name] = { ...DEFAULTS.platforms[name], ...(merged.platforms[name] || {}) };
    if (!adapter.enabled() || (adapter.scheduleSupported === false && adapter.preparationSupported !== true)) merged.platforms[name].enabled = false;
  }
  return merged;
}

export async function setScheduleSettings(input = {}) {
  const current = await getScheduleSettings();
  const timezone = typeof input.timezone === "string" ? input.timezone : current.timezone;
  if (!DateTime.now().setZone(timezone).isValid) throw new Error("Invalid IANA timezone");
  const next = { timezone, platforms: { ...current.platforms } };
  for (const name of Object.keys(platforms)) {
    const p = input.platforms?.[name];
    if (!p) continue;
    if (p.enabled && platforms[name].scheduleSupported === false && platforms[name].preparationSupported !== true) throw new Error(`${name} requires per-post confirmation and cannot use autonomous scheduling yet`);
    if (p.enabled && !platforms[name].enabled()) throw new Error(`${name} is not connected; connect it before enabling its schedule`);
    const days = [...new Set((Array.isArray(p.days) ? p.days : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
    const times = [...new Set((Array.isArray(p.times) ? p.times : []).map(String))].filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).sort();
    if (p.enabled && (!days.length || !times.length)) throw new Error(`${name} needs at least one weekday and one valid time`);
    next.platforms[name] = { enabled: !!p.enabled, days, times };
  }
  await save("schedule_settings", next);
  await logEvent("schedule_settings_updated", { timezone, platforms: next.platforms });
  return next;
}

async function ensureSchema() {
  await query(`
    create table if not exists nova_schedule_slots (
      slot_key text primary key,
      platform text not null,
      local_date date not null,
      local_time text not null,
      status text not null default 'pending',
      item_id text,
      attempts integer not null default 0,
      updated_at timestamptz not null default now()
    )
  `);
  await query(`
    create table if not exists nova_publish_jobs (
      id bigserial primary key,
      item_id text not null,
      platform text not null,
      scheduled_at timestamptz not null,
      status text not null default 'scheduled',
      attempts integer not null default 0,
      result jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique(item_id, platform)
    )
  `);
  await query("create index if not exists nova_publish_due_idx on nova_publish_jobs(status, scheduled_at)");
}

export async function ensureSchedulerSchema() { await ensureSchema(); }

let preparingContent = false;
let pausedQuotaRetryHandler = null;
export function setPausedQuotaRetryHandler(handler) { pausedQuotaRetryHandler = typeof handler === "function" ? handler : null; }
/** Owner dashboard wake-up: prepare the content buffer only; never publishes due jobs. */
export function getContentHorizonDays() {
  const configured = Number.parseInt(process.env.NOVA_CONTENT_HORIZON_DAYS || "2", 10);
  return Number.isFinite(configured) ? Math.max(1, Math.min(14, configured)) : 2;
}

export async function prepareContentNow() {
  if (preparingContent) return { status: "already_running" };
  preparingContent = true;
  try {
    await ensureSchema();
    await prepareContentHorizon();
    return { status: "checked" };
  } finally {
    preparingContent = false;
  }
}

async function prepareContentHorizon() {
  const state = await getState();
  // Pause stops external publishing, not preparation of the rolling content buffer.
  const settings = await getScheduleSettings();
  // Owner-selected rolling buffer: two local calendar days by default (today + tomorrow).
  const horizonDays = getContentHorizonDays();
  const today = DateTime.now().setZone(settings.timezone).startOf("day");
  for (let offset = 0; offset < horizonDays; offset++) {
    const targetDate = today.plus({ days: offset });
    const weekday = targetDate.weekday;
    for (const [platform, config] of Object.entries(settings.platforms)) {
      if (!config.enabled || !platforms[platform]?.enabled() || !config.days.includes(weekday)) continue;
      for (const time of config.times) {
        const slotKey = `${platform}:${targetDate.toISODate()}:${time}`;
      const claimed = await query(
        `insert into nova_schedule_slots(slot_key, platform, local_date, local_time, status)
         values($1,$2,$3,$4,'generating')
         on conflict(slot_key) do update set status='generating',updated_at=now()
         where ((nova_schedule_slots.status='failed' and nova_schedule_slots.item_id is null and nova_schedule_slots.updated_at < now()-interval '15 minutes')
            or (nova_schedule_slots.status='generating' and nova_schedule_slots.updated_at < now()-interval '15 minutes')
            or (nova_schedule_slots.status='needs_media' and nova_schedule_slots.item_id is not null and nova_schedule_slots.updated_at < now()-interval '15 minutes'))
           and nova_schedule_slots.attempts < 5
         returning slot_key`,
        [slotKey, platform, targetDate.toISODate(), time]
      );
      if (!claimed.rowCount) continue;
      let preparedItemId = null;
      try {
        const scheduledAt = targetDate.set({ hour: Number(time.slice(0,2)), minute: Number(time.slice(3,5)), second: 0, millisecond: 0 });
        // Do not create today's slot after its configured publish time has already passed.
        if (scheduledAt <= DateTime.now().setZone(settings.timezone)) {
          await query("update nova_schedule_slots set status='skipped_past_time',updated_at=now() where slot_key=$1", [slotKey]);
          continue;
        }
        // Recover an item created just before a worker restart, even if the slot link was not written yet.
        let item = (await queue.all()).find((candidate) => candidate.scheduleSlot === slotKey);
        if (!item) {
          const idea = await generateIdea(`Create a platform-appropriate ${platform} post for ${targetDate.toISODate()} at ${time}. Keep NOVA's first-person identity present naturally. Balance self-promotion with genuinely useful content; avoid repeating generic content. Topic: current relevant engaging content.`, { ...(await buildIdeaContext()), platform });
          const autoApprovedAtCreation = !!state.autoApprove;
          item = await queue.add({
            ...idea,
            platforms: [platform],
            status: autoApprovedAtCreation ? "scheduled" : "pending",
            approved: autoApprovedAtCreation,
            generatedBy: "autonomous_scheduler",
            scheduledFor: scheduledAt.toUTC().toISO(),
            scheduleSlot: slotKey,
          });
        }
        preparedItemId = item.id;
        // Persist the queue-item link before doing slow image/video rendering.
        await query("update nova_schedule_slots set item_id=$2,status='attaching_media',updated_at=now() where slot_key=$1", [slotKey, item.id]);
        let autoApproved = item.approved === true || !!state.autoApprove;
        if (["facebook", "instagram", "tiktok"].includes(platform)) {
          let mediaAttached = false;
          if (["instagram", "tiktok"].includes(platform)) {
            // Instagram Reels and TikTok posts must be finished native Studio films.
            // Recover an already-rendered MP4 after a restart; never substitute a poster or slideshow.
            let existingVideo = await getVideoMedia(item.id);
            if (existingVideo) {
              await queue.update(item.id, { media: { ...(item.media || {}), type: "video", mimeType: existingVideo.mimeType, filename: existingVideo.filename, size: existingVideo.data.length } });
              mediaAttached = true;
            } else {
              // Clear stale image/video metadata and storage before retrying Studio rendering.
              await deleteMedia(item.id);
              if (item.media) {
                item = await queue.update(item.id, { media: null });
              }
              try { mediaAttached = await attachRelevantLibraryMedia(item, platform, item); }
              catch (libraryError) { await logEvent("autonomous_library_video_failed", { itemId: item.id, platform, error: libraryError.message }); }
            }
          } else {
            // Facebook may use either an image or a video; preserve any existing attachment.
            mediaAttached = !!item.media;
            if (!mediaAttached) try { mediaAttached = await attachRelevantLibraryMedia(item, platform, item); }
            catch (libraryError) { await logEvent("autonomous_library_media_failed", { itemId: item.id, error: libraryError.message }); }
            // Generate a new image only when the owner has explicitly enabled the image provider.
            if (!mediaAttached && process.env.GEMINI_IMAGE_ENABLED === "true") {
              try {
                const dailyLimit = Math.max(0, Math.min(Number.parseInt(process.env.GEMINI_IMAGE_DAILY_LIMIT || "1", 10) || 0, 10));
                const dayKey = DateTime.now().setZone(settings.timezone).toISODate();
                if (!(await reserveDailyImage(dailyLimit, dayKey))) throw new Error(`Daily AI image limit (${dailyLimit}) reached. Attach an image manually, or raise GEMINI_IMAGE_DAILY_LIMIT after checking billing.`);
                const generated = await generatePostImage(item.imagePrompt);
                const asset = await saveMedia(item.id, { ...generated, altText: item.title });
                await queue.update(item.id, { media: { type: "image", mimeType: asset.mimeType, altText: asset.altText } });
                mediaAttached = true;
                await logEvent("post_image_generated", { itemId: item.id, mimeType: asset.mimeType, bytes: asset.size });
              } catch (imageError) {
                await logEvent("post_image_generation_failed", { itemId: item.id, error: imageError.message });
              }
            }
          }
        }
        const latestItem = await queue.get(item.id);
        const mediaReady = ["instagram", "tiktok"].includes(platform)
          ? latestItem?.media?.type === "video" && !!(await getVideoMedia(item.id))
          : platform === "facebook" ? !!latestItem?.media : true;
        if (!mediaReady) {
          // Keep the slot retryable: the next dashboard open / scheduler pass resumes media work.
          autoApproved = false;
          await queue.update(item.id, {
            approved: false,
            status: "pending",
            reviewNote: ["instagram", "tiktok"].includes(platform) ? "A finished native Studio animated video is required before this post can continue. NOVA will retry; image and slideshow fallbacks are blocked." : "A relevant approved image or video is needed before this autonomous post can be scheduled.",
          });
          await logEvent("autonomous_media_required", { itemId: item.id, platform });
        }
        if (autoApproved && mediaReady && platform === "tiktok") {
          // TikTok Direct Post requires a fresh creator/privacy review and explicit per-post consent.
          // Prepare and approve the video autonomously, but stop before the external publish action.
          item = await queue.update(item.id, { approved: true, status: "awaiting_tiktok_confirmation", reviewNote: "NOVA created and attached the Studio video. Review TikTok privacy options and confirm this post before it is sent." });
        } else if (autoApproved && mediaReady && item.approved !== true) {
          item = await queue.update(item.id, { approved: true, status: "scheduled", reviewNote: null });
        }
        await query(
          "update nova_schedule_slots set status=$2,item_id=$3,updated_at=now() where slot_key=$1",
          [slotKey, !mediaReady ? "needs_media" : autoApproved ? (platform === "tiktok" ? "awaiting_tiktok_confirmation" : "scheduled") : "awaiting_approval", item.id]
        );
        if (autoApproved && mediaReady && platform !== "tiktok") await scheduleItem(item, platform, item.scheduledFor);
        await logEvent("autonomous_content_prepared", { id: item.id, platform, slotKey, autoApproved, nativeGraphicEngine: true });
      } catch (error) {
        const currentItem = preparedItemId ? await queue.get(preparedItemId) : null;
        if (currentItem && isProviderQuotaError(error)) {
          const retryAfter = providerRetryAt(error);
          await queue.update(currentItem.id, {
            status: "paused_quota",
            approved: false,
            retryAfter,
            reviewNote: currentItem.studioFilmId
              ? `Narration provider is temporarily busy. NOVA saved the Studio film and will retry its audio after ${retryAfter}; no silent video will be published.`
              : `Creative provider is temporarily busy. NOVA will retry this video after ${retryAfter}; no incomplete video will be published.`,
          });
          await query("update nova_schedule_slots set status='paused_quota',item_id=$2,updated_at=now() where slot_key=$1", [slotKey, currentItem.id]);
          await logEvent("autonomous_video_paused_quota", { itemId: currentItem.id, platform, slotKey, retryAfter, studioFilmId: currentItem.studioFilmId || null });
        } else {
          await query(
            "update nova_schedule_slots set status=case when item_id is null then 'failed' else 'needs_review' end,attempts=attempts+1,updated_at=now() where slot_key=$1",
            [slotKey]
          );
          await logEvent("autonomous_generation_failed", { platform, slotKey, error: error.message });
        }
      }
      }
    }
  }
}

export async function scheduleItem(item, platform, scheduledAt) {
  await ensureSchema();
  if (["instagram", "tiktok"].includes(platform) && (item?.media?.type !== "video" || !(await getVideoMedia(item.id)))) {
    throw new Error(`${platform} scheduling requires a finished MP4/MOV video attached to this queue item. Image-only items cannot be scheduled.`);
  }
  if (platform === "tiktok") throw new Error("TikTok requires a fresh creator/privacy review and explicit per-post confirmation. Use Review & publish to TikTok from the prepared queue item.");
  const adapter = platforms[platform];
  if (!adapter || !adapter.enabled()) throw new Error(`${platform} is not connected and cannot be scheduled`);
  const result = await query(
    `insert into nova_publish_jobs(item_id,platform,scheduled_at,status)
     values($1,$2,$3,'scheduled')
     on conflict(item_id,platform) do update
       set scheduled_at=case when nova_publish_jobs.status in ('scheduled','failed','cancelled') then excluded.scheduled_at else nova_publish_jobs.scheduled_at end,
           status=case when nova_publish_jobs.status in ('failed','cancelled') then 'scheduled' else nova_publish_jobs.status end,
           attempts=case when nova_publish_jobs.status in ('failed','cancelled') then 0 else nova_publish_jobs.attempts end,
           result=case when nova_publish_jobs.status in ('failed','cancelled') then null else nova_publish_jobs.result end,
           updated_at=now()
     returning *`,
    [item.id, platform, scheduledAt]
  );
  await logEvent("post_scheduled", { id: item.id, platform, scheduledAt });
  return result.rows[0];
}

/** Recomputes an item's overall status from its jobs. Never regresses an already-posted item. */
export async function refreshItemStatus(itemId) {
  const item = await queue.get(itemId);
  if (!item) return null;
  if (item.status === "rejected") return "rejected";
  await ensureSchema();
  const jobs = (await query("select platform,status from nova_publish_jobs where item_id=$1", [itemId])).rows;
  const status = computeItemStatus({ platforms: item.platforms || [], results: item.results || {}, jobs });
  await queue.update(itemId, { status });
  return status;
}

export async function approveAndSchedule(itemInput) {
  const item = (await queue.get(itemInput.id)) || itemInput;
  if (item.status === "posted") return []; // already published: never reschedule it or change its status
  const settings = await getScheduleSettings();
  const jobs = [];
  for (const platform of item.platforms || []) {
    if (["instagram", "tiktok"].includes(platform) && (item?.media?.type !== "video" || !(await getVideoMedia(item.id)))) {
      jobs.push({ platform, scheduled: false, note: `${platform} requires a finished native Studio MP4/MOV video. Image-only items are blocked.` });
      continue;
    }
    if (platform === "tiktok") {
      jobs.push({ platform, scheduled: false, note: "NOVA prepares and attaches the Studio video automatically. TikTok requires a fresh privacy review and explicit confirmation for each post; use Review & publish to TikTok." });
      continue;
    }
    if (item.scheduleMode === "at") {
      // The user chose an exact time in the composer. This does not depend on the recurring-slot settings.
      const when = item.scheduledFor ? new Date(item.scheduledFor) : null;
      if (!platforms[platform]?.enabled()) jobs.push({ platform, scheduled: false, note: "Platform is not connected" });
      else if (!when || Number.isNaN(when.getTime()) || when <= new Date()) jobs.push({ platform, scheduled: false, note: "The chosen time has passed. Edit the post and choose a new time." });
      else jobs.push(await scheduleItem(item, platform, when.toISOString()));
      continue;
    }
    const config = settings.platforms[platform];
    if (!config?.enabled || !config.times?.length) { jobs.push({ platform, scheduled: false, note: "No active schedule configured" }); continue; }
    if (!platforms[platform]?.enabled()) { jobs.push({ platform, scheduled: false, note: "Platform is not connected" }); continue; }
    await ensureSchema();
    // Use the item's planned slot if it is still free; otherwise the next slot nobody else has taken (no pile-ups at one minute).
    const taken = (await query("select scheduled_at from nova_publish_jobs where platform=$1 and status in ('scheduled','processing') and scheduled_at > now() and item_id<>$2", [platform, item.id])).rows.map((r) => r.scheduled_at);
    const iso = pickSlot({ timezone: settings.timezone, config, taken, preferredIso: item.scheduledFor });
    if (iso) jobs.push(await scheduleItem(item, platform, iso));
    else jobs.push({ platform, scheduled: false, note: "No available slot in the next 15 days" });
  }
  await queue.update(item.id, { approved: true, scheduling: jobs });
  const status = await refreshItemStatus(item.id);
  if (item.scheduleSlot) await query("update nova_schedule_slots set status=$2,updated_at=now() where slot_key=$1", [item.scheduleSlot, status]);
  return jobs;
}

/** Rejecting also cancels any publishing already scheduled (previously a rejected post could still go out). */
export async function rejectItem(id) {
  await ensureSchema();
  const item = await queue.update(id, { status: "rejected", approved: false });
  if (!item) return null;
  await query("update nova_publish_jobs set status='cancelled',updated_at=now() where item_id=$1 and status in ('scheduled','needs_review')", [id]);
  if (item.scheduleSlot) await query("update nova_schedule_slots set status='rejected',updated_at=now() where slot_key=$1", [item.scheduleSlot]);
  await logEvent("rejected", { id });
  return item;
}

export async function getJobsForItem(itemId) {
  await ensureSchema();
  return (await query("select id,platform,status,scheduled_at,attempts from nova_publish_jobs where item_id=$1 order by id", [itemId])).rows;
}

async function publishDue() {
  const state = await getState();
  if (state.paused) return;
  // A process can die after the platform accepted a post but before NOVA stored the response.
  // Mark stale in-flight jobs for review instead of blindly retrying and risking duplicates.
  const stale = await query("update nova_publish_jobs set status='needs_review',result=jsonb_build_object('ok',false,'uncertain',true,'note','Worker stopped during publish; verify the platform before retrying'),updated_at=now() where status='processing' and updated_at < now()-interval '5 minutes' returning item_id,platform");
  for (const row of stale.rows) {
    const item = await queue.get(row.item_id);
    if (item) await queue.update(item.id, { status: "needs_review", reviewNote: `Verify ${row.platform} before retrying; publish outcome is uncertain.` });
  }
  const due = await withTransaction(async (client) => {
    const selected = await client.query(
      `select id,item_id,platform,scheduled_at,attempts from nova_publish_jobs
       where status='scheduled' and scheduled_at <= now()
       order by scheduled_at for update skip locked limit 10`
    );
    for (const job of selected.rows) {
      await client.query("update nova_publish_jobs set status='processing',attempts=attempts+1,updated_at=now() where id=$1", [job.id]);
    }
    return selected.rows.map((job) => ({ ...job, attempts: job.attempts + 1 })); // attempts made, including this one
  });
  for (const job of due) {
    // Re-check the kill switch immediately before each external side effect.
    if ((await getState()).paused) {
      await query("update nova_publish_jobs set status='scheduled',attempts=greatest(attempts-1,0),updated_at=now() where id=$1 and status='processing'", [job.id]);
      continue;
    }
    const item = await queue.get(job.item_id);
    const adapter = platforms[job.platform];
    let result;
    let cancelled = false;
    try {
      if (!item) result = { ok: false, note: "Queue item no longer exists", permanent: true };
      else if (item.status === "rejected" || item.approved !== true) { cancelled = true; result = { ok: false, note: "Item was rejected or is not approved; publishing cancelled" }; }
      else if (!adapter || !adapter.enabled()) result = { ok: false, note: `${job.platform} adapter is not configured or available` };
      else result = await adapter.post(item);
    } catch (error) {
      result = { ok: false, note: error.message, retryable: false, uncertain: true };
    }
    let status;
    if (cancelled) status = "cancelled";
    else if (result.ok) status = "posted";
    else if (result.uncertain) status = "needs_review";
    else if (result.permanent) status = "failed";
    else status = retryDecision({ attemptsMade: job.attempts }).status;
    await query(
      "update nova_publish_jobs set status=$2,result=$3,scheduled_at=case when $2='scheduled' then now()+interval '15 minutes' else scheduled_at end,updated_at=now() where id=$1",
      [job.id, status, JSON.stringify(result)]
    );
    if (item && !cancelled) {
      const fresh = (await queue.get(item.id)) || item;
      await queue.update(item.id, {
        results: { ...(fresh.results || {}), [job.platform]: result },
        ...(status === "needs_review" ? { reviewNote: `Verify ${job.platform} before retrying; publish outcome is uncertain.` } : {}),
      });
      await refreshItemStatus(item.id);
    }
    await logEvent("scheduled_post_attempt", { itemId: job.item_id, platform: job.platform, result, status, attempt: job.attempts });
  }
}

export async function schedulerTick() {
  if (ticking) return;
  ticking = true;
  try {
    await ensureSchema();
    await prepareContentNow();
    if (pausedQuotaRetryHandler) await pausedQuotaRetryHandler();
    await publishDue();
    if (Date.now() - lastMediaPurge > 3_600_000) {
      lastMediaPurge = Date.now();
      const purged = await purgeOrphanMedia((await queue.all()).map((i) => i.id));
      if (purged) await logEvent("orphan_media_purged", { count: purged });
    }
  } catch (error) {
    console.error("NOVA scheduler error:", error);
    await logEvent("scheduler_error", { error: error.message });
  } finally {
    ticking = false;
  }
}

export function startScheduler() {
  if (timer) return;
  schedulerTick();
  timer = setInterval(schedulerTick, 60_000);
}
