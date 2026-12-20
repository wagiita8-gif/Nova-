// Pure scheduling decisions (no database, no clock access unless passed in).
import { zonedParts, localToUtc, addDays, weekdayOf, parseHHmm } from "./time.js";

/**
 * Pick the next free publishing slot.
 * - preferredIso: use it if it is still in the future and not already taken.
 * - taken: ISO strings / Dates of slots already used on this platform.
 */
export function pickSlot({ now = new Date(), timezone, config, taken = [], preferredIso = null, horizonDays = 15 }) {
  const takenMs = new Set([...taken].map((t) => new Date(t).getTime()));
  if (preferredIso) {
    const p = new Date(preferredIso);
    if (!Number.isNaN(p.getTime()) && p > now && !takenMs.has(p.getTime())) return p.toISOString();
  }
  const days = new Set((config?.days || []).map(Number));
  const times = (config?.times || []).map(parseHHmm).filter(Boolean)
    .sort((a, b) => a.hour - b.hour || a.minute - b.minute);
  if (!days.size || !times.length) return null;
  const today = zonedParts(now, timezone);
  for (let offset = 0; offset < horizonDays; offset++) {
    const d = addDays(today, offset);
    if (!days.has(weekdayOf(d))) continue;
    for (const t of times) {
      const utc = localToUtc({ ...d, ...t }, timezone);
      if (utc > now && !takenMs.has(utc.getTime())) return utc.toISOString();
    }
  }
  return null;
}

/** Overall status of a queue item from its per-platform results and jobs. */
export function computeItemStatus({ platforms = [], results = {}, jobs = [] }) {
  if (!platforms.length) return "approved_waiting_schedule";
  const byPlatform = Object.fromEntries(jobs.map((j) => [j.platform, j]));
  let ok = 0, active = 0, failed = 0, review = 0, unscheduled = 0;
  for (const p of platforms) {
    const job = byPlatform[p];
    if (results[p]?.ok || job?.status === "posted") { ok++; continue; }
    if (!job) { unscheduled++; continue; }
    if (job.status === "scheduled" || job.status === "processing") active++;
    else if (job.status === "needs_review") review++;
    else failed++; // failed or cancelled
  }
  if (ok === platforms.length) return "posted";
  if (review > 0) return "needs_review";
  if (active > 0) return "scheduled";
  if (failed > 0) return ok > 0 ? "partial" : "failed";
  return ok > 0 ? "partial" : "approved_waiting_schedule";
}

/** After a failed attempt: retry later or give up. attemptsMade includes the attempt that just failed. */
export function retryDecision({ attemptsMade, maxAttempts = 3, retryMinutes = 15 }) {
  if (attemptsMade >= maxAttempts) return { status: "failed", delayMinutes: 0 };
  return { status: "scheduled", delayMinutes: retryMinutes };
}

/**
 * Resolve an exact publish time chosen by the user.
 * Give either `at` (an ISO time with a timezone, e.g. 2026-12-20T15:30:00Z) or `localAt` (YYYY-MM-DDTHH:mm, read in `timezone`).
 */
export function resolveExplicitTime({ at, localAt, timezone, now = new Date(), minLeadMinutes = 2, maxDays = 365 }) {
  let when;
  if (at && localAt) return { ok: false, error: "Give either a UTC time or a local time, not both." };
  if (at) {
    if (typeof at !== "string" || !/(Z|[+-]\d{2}:?\d{2})$/.test(at)) return { ok: false, error: "The time must include a timezone, for example 2026-12-20T15:30:00Z." };
    when = new Date(at);
  } else if (localAt) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(String(localAt));
    if (!m) return { ok: false, error: "Use the format YYYY-MM-DDTHH:mm for the local time." };
    const [year, month, day, hour, minute] = m.slice(1).map(Number);
    const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || check.getUTCHours() !== hour) return { ok: false, error: "That date and time is not valid." };
    when = localToUtc({ year, month, day, hour, minute }, timezone);
  } else return { ok: false, error: "Choose a date and time." };
  if (Number.isNaN(when.getTime())) return { ok: false, error: "That date and time is not valid." };
  if (when.getTime() < now.getTime() + minLeadMinutes * 60_000) return { ok: false, error: `Choose a time at least ${minLeadMinutes} minutes from now.` };
  if (when.getTime() > now.getTime() + maxDays * 86_400_000) return { ok: false, error: `Choose a time within the next ${maxDays} days.` };
  return { ok: true, iso: when.toISOString() };
}
