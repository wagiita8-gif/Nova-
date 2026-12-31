import { extractJson, validateIdea, findSimilar } from "./ideas-quality.js";

// Provider adapter layer. Conversation history is stored by NOVA, not delegated to a provider's consumer app.
function getProvider() { return (process.env.AI_PROVIDER || "gemini").toLowerCase(); }

async function callGemini(messages, system) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!key || !model) throw new Error("Set GEMINI_API_KEY and GEMINI_MODEL in core/.env");
  const contents = messages.filter((m) => m.role !== "system").map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m.content || "") }]
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.7 } })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Gemini request failed");
  return data?.candidates?.[0]?.content?.parts?.filter((p) => p.text).map((p) => p.text).join("\n") || "I couldn't generate a response.";
}

async function callOpenAI(messages, system) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");
  const res = await fetch(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", messages: [{ role: "system", content: system }, ...messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") }))] })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "OpenAI request failed");
  return data?.choices?.[0]?.message?.content || "I couldn't generate a response.";
}

async function callAnthropic(messages, system) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5", max_tokens: 1200, system, messages: messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") })) })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Anthropic request failed");
  return (data?.content || []).filter((p) => p.type === "text").map((p) => p.text).join("\n");
}

export function providerStatus() {
  return {
    gemini: { configured: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL), mode: "API" },
    gemini_image: { configured: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_IMAGE_ENABLED === "true"), mode: "API", model: process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image" },
    openai: { configured: !!process.env.OPENAI_API_KEY, mode: "API" },
    claude: { configured: !!process.env.ANTHROPIC_API_KEY, mode: "API" },
    meta_ai: { configured: false, mode: "import-only", note: "No general public API for accessing a user's private Meta AI app history." }
  };
}

export async function chatWithHistory(messages, options = {}) {
  const provider = (options.provider || getProvider()).toLowerCase();
  const system = options.system || `You are NOVA, an AI assistant and communication manager. Be clear about what you can and cannot access. You may only claim to have performed an action when a connected tool confirms success. You cannot access private conversations in ChatGPT, Claude, Meta AI or social apps unless they are explicitly imported or connected through an authorized integration. Do not invent messages, contacts, account access or publishing results.`;
  if (provider === "gemini") return callGemini(messages, system);
  if (provider === "openai" || provider === "chatgpt") return callOpenAI(messages, system);
  if (provider === "claude" || provider === "anthropic") return callAnthropic(messages, system);
  throw new Error(`Unsupported AI provider: ${provider}`);
}

const NOVA_BRAND_VOICE = `You are NOVA Media's editorial director and short-form video showrunner. Create an intentional mix of content, not an endless stream of self-advertisements. Choose exactly one contentType: story_episode (a fictional character-led episode that can continue a recurring series), useful_insight (a useful idea explained through a memorable mini-scene), behind_the_scenes (an honest look at how NOVA creates or organizes content, without inventing unseen actions), or brand_demo (a clear, specific demonstration of one verified NOVA capability). Across a run of posts, vary these formats and avoid choosing brand_demo repeatedly. A story episode must have a real premise, conflict or question, progression and satisfying ending or deliberate cliffhanger; it must not turn into an advert. A brand demo must dramatize a real capability from the verified facts and choose a video concept that actually demonstrates it. NOVA speaks in first person only when describing its own real capabilities. Never invent capabilities, metrics, integrations, users, or completed actions. Only say NOVA generated or published a post if that is true. Use midnight navy, electric blue and restrained warm gold for brand visuals. Return a concise audience-facing caption, relevant hashtags, and a concrete videoBrief describing the hook, scene progression, characters/roles, visual action, dialogue intent and ending.`;

export function platformContentBrief(platform = "facebook") {
  const briefs = {
    facebook: "Facebook Page: conversational, community-oriented storytelling; useful context, relatable examples, clear discussion prompts. Use a strong feed image when one is available; video is also suitable.",
    instagram: "Instagram: video-only Reels in this NOVA build. Write a concise, emotionally clear caption with a strong hook, readable line breaks and selective hashtags. The autonomous pipeline creates a native Studio MP4 Reel; never plan an image-only Instagram post.",
    tiktok: "TikTok: short-form video-first concept, immediate hook, spoken/on-screen narration plan and concise caption. Do not pretend a static image is a video. TikTok publishing requires a fresh creator/privacy review and explicit per-post confirmation.",
    youtube: "YouTube: video-first title/description, clear viewer value and an actual video asset. Do not treat a still image as an uploadable video; this platform remains unavailable until its publishing adapter is connected.",
    github: "GitHub: developer-facing repository updates, changelogs, release notes, build logs and useful technical explanations—not generic social promotion. NEVER attach or publish a standalone decorative image. Visual media is allowed only as a narrated video or a video with an appropriate music track; otherwise use text/Markdown only. GitHub publishing is not connected in this build.",
  };
  return briefs[String(platform || "facebook").toLowerCase()] || "Write for the named platform's native audience and format. Never claim unsupported integrations or capabilities.";
}

export async function generateIdea(topic = "anything engaging", { recent = [], trends = [], facts = "", platform = "facebook" } = {}) {
  const targetPlatform = String(platform || "facebook").toLowerCase();
  const recentText = recent.slice(0, 15).map((r, i) => `${i + 1}. [format: ${r.contentType || "unspecified"}] [platforms: ${(r.platforms || []).join(", ") || "not tagged"}] ${r.title} - ${String(r.caption || "").slice(0, 140)}`).join("\n");
  const formats = ["story_episode", "useful_insight", "behind_the_scenes", "brand_demo"];
  const counts = Object.fromEntries(formats.map((format) => [format, recent.slice(0, 8).filter((item) => item.contentType === format).length]));
  const leastUsed = formats.filter((format) => counts[format] === Math.min(...Object.values(counts)));
  const trendText = trends.slice(0, 12).map((item, i) => `${i + 1}. ${item.title} [${item.source}]${item.traffic ? ` · reported search activity: ${item.traffic}` : ""}${item.description ? ` — ${item.description}` : ""}`).join("\n");
  const system = `${NOVA_BRAND_VOICE} Platform strategy for ${targetPlatform}: ${platformContentBrief(targetPlatform)}${facts ? ` Verified facts about NOVA's current capabilities (do not claim anything beyond these): ${facts}` : ""}${recentText ? ` Recent posts. Do NOT repeat these topics, angles or phrasing:\n${recentText}\n` : ""}${trendText ? ` CURRENT PUBLIC ATTENTION SIGNALS (these are search/discussion signals, not confirmed video view counts):\n${trendText}\nUse a relevant signal when it naturally fits; explain the human question behind it and create original content rather than copying headlines.` : "No live trend feed was available. Choose an evergreen, useful topic and do not pretend it is trending."} Format balancing: recent eight formats counts are ${JSON.stringify(counts)}. Prefer one of the currently underused formats: ${leastUsed.join(", ")}. Do not force a format if the topic would be incoherent. Return valid JSON only. Do not put hashtags inside the caption.`;
  const mediaInstruction = targetPlatform === "github" || targetPlatform === "instagram"
    ? "Return imagePrompt as an empty string. Instagram's autonomous visual is a native Studio Reel video, not a poster image; focus the creative treatment on videoBrief."
    : "Include a useful imagePrompt for a relevant visual; do not include text or lettering in the image.";
  const request = `Create ONE original ${targetPlatform}-ready post for NOVA Media. ${String(topic).slice(0, 300)}. Base the idea on a relevant current public attention signal when one is supplied, but do not claim view counts or audience behaviour that the source does not report. Make TikTok and Instagram versions distinct in hook, story and execution even when they share a trend. Choose the most appropriate contentType from story_episode, useful_insight, behind_the_scenes, brand_demo; use recent posts to vary the mix and do not default to advertising. For story_episode, create a fictional character-led story, not a product pitch. For useful_insight, explain one genuinely useful idea. For behind_the_scenes, show an honest process. For brand_demo, demonstrate one specific verified capability. Video treatment must state whether it is character dialogue, optional off-screen voiceover narration, or music-led visual storytelling. For character-led scenes, write dialogue lines for the named on-screen characters; each character speaks their own lines in a consistent, distinct assigned voice. Never label character dialogue as narration, and never replace character-to-character conversation with a generic narrator. Use off-screen narration only when the concept genuinely calls for a storyteller or explainer. ${mediaInstruction} Allowed contentType values are story_episode, useful_insight, behind_the_scenes, and brand_demo. Return JSON only, no markdown, in this shape: {"title":"...","caption":"...","hashtags":["..."],"contentType":"story_episode","videoBrief":"A concrete short-video treatment with hook, scene progression, characters/roles, audio direction (spoken dialogue, narration or music), visual action and ending.","imagePrompt":"..."}}`;
  let note = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await chatWithHistory([{ role: "user", content: request + note }], { system });
    const idea = validateIdea(extractJson(text));
    if (!idea) { note = "\nYour previous reply was not valid JSON in the required shape. Reply with the JSON object only."; continue; }
    const similar = findSimilar(idea, recent);
    if (similar) { note = `\nYour previous idea was too similar to an earlier post titled "${similar.title}". Choose a clearly different topic, angle and wording.`; continue; }
    if (!idea.imagePrompt && targetPlatform !== "github" && targetPlatform !== "instagram") idea.imagePrompt = `A premium social media campaign visual for NOVA AI: ${idea.title}. Midnight navy background, electric blue light trails, restrained warm-gold accents, elegant cinematic technology art, polished composition, no text, no lettering, no watermark.`;
    idea.trendResearch = trends.slice(0, 8).map(({ title, source, traffic }) => ({ title, source, traffic }));
    return idea;
  }
  throw new Error("Could not generate a valid, non-repetitive idea. Nothing was queued.");
}

export async function generatePostImage(imagePrompt) {
  if (process.env.GEMINI_IMAGE_ENABLED !== "true") throw new Error("Gemini image generation is disabled; set GEMINI_IMAGE_ENABLED=true after confirming API billing.");
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not configured");
  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
  const prompt = `Create one original, high-quality social media campaign image for NOVA Media, an AI communications and publishing assistant. Art direction: premium, cinematic, modern technology brand; midnight navy and deep blue base, electric-blue luminous details, restrained warm-gold accents, crisp visual hierarchy, polished lighting, sophisticated and memorable. Subject and scene: ${String(imagePrompt || "NOVA AI creating digital content").slice(0, 1800)}. Do not include words, letters, logos, watermarks, UI screenshots, or fake statistics. Square 1:1 composition suitable for a Facebook feed.`;
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1" } }
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || "Gemini image generation failed");
  const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) throw new Error("Gemini returned no image. Check model access, quota and safety response.");
  const mimeType = part.inlineData.mimeType || "image/png";
  const buffer = Buffer.from(part.inlineData.data, "base64");
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) throw new Error("Generated image is empty or exceeds the 8 MB limit");
  return { mimeType, data: buffer };
}

export async function chat(message) {
  return chatWithHistory([{ role: "user", content: message }]);
}

export async function recommendPostingTimes(platforms, timezone = "Africa/Nairobi") {
  const names = Array.isArray(platforms) ? platforms : [];
  const text = await chatWithHistory([{ role: "user", content: `Suggest conservative starting posting schedules for these social platforms: ${names.join(", ")}. Timezone: ${timezone}. You do not have reliable account-specific analytics, so label every suggestion as an estimate, not a proven best time. Return JSON only in this shape: {"platforms":{"facebook":{"days":[1,2,3,4,5,6,7],"times":["18:30"],"reason":"..."}}}. Use weekday numbers 1=Monday through 7=Sunday, 24-hour HH:mm times, no more than two times per day.` }], {
    system: "You are a cautious social media scheduling analyst. Return valid JSON only."
  });
  try { return JSON.parse(text.replace(/```json|```/g, "").trim()); }
  catch { throw new Error("AI returned an invalid schedule recommendation"); }
}
