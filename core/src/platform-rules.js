// Per-platform limits and checks for the composer. Pure: no database, no network.
import { resolveExplicitTime } from "./schedule-logic.js";

export const PLATFORM_RULES = {
  // maxCaption for Facebook is NOVA's own conservative cap, not Facebook's technical limit.
  facebook: { label: "Facebook Page", maxCaption: 5000, maxHashtags: 30, mediaRequired: false, mediaTypes: ["image", "video"] },
  instagram: { label: "Instagram", maxCaption: 2200, maxHashtags: 30, mediaRequired: true, mediaTypes: ["image", "video"] },
  tiktok: { label: "TikTok", maxCaption: 2200, maxHashtags: 30, mediaRequired: true, mediaTypes: ["video"] },
};
export const rulesFor = (platform) => PLATFORM_RULES[platform] || null;

const TAG = /^[\p{L}\p{N}_]{1,60}$/u;

export function normalizeHashtags(input) {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[\s,]+/) : [];
  const seen = new Set();
  const tags = [];
  const invalid = [];
  for (const raw of list) {
    const t = String(raw ?? "").trim().replace(/^#+/, "");
    if (!t) continue;
    if (!TAG.test(t)) { invalid.push(String(raw)); continue; }
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(t);
  }
  return { tags, invalid };
}

export const countHashtags = (text) => (String(text || "").match(/#[\p{L}\p{N}_]+/gu) || []).length;

/** Same assembly the adapters use when they publish: caption, blank line, hashtags. */
export function buildCaption(caption, hashtags) {
  const tagLine = (hashtags || []).map((t) => `#${String(t).replace(/^#+/, "")}`).join(" ");
  return [String(caption || "").trim(), tagLine].filter(Boolean).join("\n\n");
}

/**
 * Validate and normalise one composer target.
 * hasMedia: an image is (or will be) attached. scheduleSettings: current recurring-schedule settings (optional).
 */
export function validateTarget(target, { hasMedia = false, mediaType = null, now = new Date(), scheduleSettings = null, timezone = "Africa/Nairobi" } = {}) {
  const platform = String(target?.platform || "");
  const rules = rulesFor(platform);
  if (!rules) return { ok: false, errors: [`${platform || "That platform"} is not supported by the composer yet.`], value: null };
  const errors = [];
  const caption = String(target.caption ?? "").trim();
  const { tags, invalid } = normalizeHashtags(target.hashtags);
  if (!caption) errors.push("Write a caption.");
  if (invalid.length) errors.push(`These hashtags are not valid: ${invalid.join(", ")}. Use letters, numbers and underscores only.`);
  if (tags.length > rules.maxHashtags) errors.push(`${rules.label} allows at most ${rules.maxHashtags} hashtags (you have ${tags.length}).`);
  const full = buildCaption(caption, tags);
  if (full.length > rules.maxCaption) errors.push(`${rules.label} captions are limited to ${rules.maxCaption} characters including hashtags (you have ${full.length}).`);
  if (rules.mediaRequired && !hasMedia) errors.push(`${rules.label} needs ${platform === "tiktok" ? "a video" : "an image or video"}.`);
  if (mediaType && !rules.mediaTypes.includes(mediaType)) errors.push(`${rules.label} accepts ${rules.mediaTypes.join(" or ")} media only.`);

  const approve = target.approve === true;
  const schedule = target.schedule || { mode: "slot" };
  let scheduleMode = "slot";
  let scheduledFor = null;
  if (schedule.mode === "at") {
    const r = resolveExplicitTime({ at: schedule.at, localAt: schedule.localAt, timezone, now });
    if (!r.ok) errors.push(r.error);
    else { scheduleMode = "at"; scheduledFor = r.iso; }
  } else if (schedule.mode === "slot") {
    const cfg = scheduleSettings?.platforms?.[platform];
    if (platform !== "tiktok" && approve && scheduleSettings && (!cfg?.enabled || !cfg.times?.length)) {
      errors.push(`No recurring schedule is enabled for ${rules.label}. Pick a date and time instead, or enable its schedule first.`);
    }
  } else errors.push('The schedule must be "slot" (next recurring slot) or "at" (an exact time).');

  return { ok: errors.length === 0, errors, value: { platform, caption, hashtags: tags, scheduleMode, scheduledFor, approve } };
}
