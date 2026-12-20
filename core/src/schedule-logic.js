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
