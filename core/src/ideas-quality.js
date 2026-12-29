// Pure helpers that keep generated posts valid, non-repetitive and honest about what NOVA can do.
export function extractJson(text) {
  if (typeof text !== "string") return null;
  const cleaned = text.replace(/```json|```/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
}

/** Returns a clean idea or null. Never "repairs" broken output into a postable caption. */
export function validateIdea(obj) {
  if (!obj || typeof obj !== "object") return null;
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  const caption = typeof obj.caption === "string" ? obj.caption.trim() : "";
  if (!title || title.length > 150 || caption.length < 10 || caption.length > 2200) return null;
  if (/^\s*[{[]/.test(caption) || /"(title|caption|hashtags)"\s*:/.test(caption)) return null; // raw JSON leaked into the caption
  if (!Array.isArray(obj.hashtags)) return null;
  const hashtags = obj.hashtags.filter((t) => typeof t === "string").map((t) => t.trim().replace(/\s+/g, "")).filter((t) => t && t.length <= 60).slice(0, 15);
  const idea = { title, caption, hashtags };
  const contentTypes = ["story_episode", "useful_insight", "behind_the_scenes", "brand_demo"];
  if (contentTypes.includes(obj.contentType)) idea.contentType = obj.contentType;
  if (typeof obj.videoBrief === "string" && obj.videoBrief.trim()) idea.videoBrief = obj.videoBrief.trim().slice(0, 1800);
  if (typeof obj.imagePrompt === "string" && obj.imagePrompt.trim()) idea.imagePrompt = obj.imagePrompt.trim().slice(0, 1800);
  return idea;
}

const STOP = new Set(["this", "that", "with", "from", "your", "have", "will", "about", "into", "more", "than", "they", "them", "what", "when", "where", "which", "their", "just", "like", "also", "been", "being", "were", "does", "make", "made"]);
const tokens = (s) => new Set(String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w)));
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / (A.size + B.size - shared);
}

/** First recent post that is the same title or too close in wording, else null. */
export function findSimilar(idea, recent = [], threshold = 0.5) {
  for (const r of recent) {
    if (norm(r.title) && norm(r.title) === norm(idea.title)) return r;
    if (similarity(`${idea.title} ${idea.caption}`, `${r.title || ""} ${r.caption || ""}`) >= threshold) return r;
  }
  return null;
}

export function capabilityFacts({ connected = [], unavailable = [] } = {}) {
  const working = connected.length ? `Working now: ${connected.join(", ")}.` : "No publishing platform is connected right now.";
  const missing = unavailable.length ? ` Not available yet (never claim these work): ${unavailable.join(", ")}.` : "";
  const studio = " Verified built-in NOVA Studio capabilities: create original graphics; direct fictional character films with recurring casts, series bibles, episode outlines and scripts; generate distinct character dialogue voices; render portrait 9:16 MP4 videos.";
  return `${working}${missing} Posts are drafted by AI and published only through approved, scheduled jobs.${studio}`;
}
