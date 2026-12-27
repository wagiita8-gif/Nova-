import { zonedParts, localToUtc } from "./time.js";
const DAY = /\b(today|tonight|tomorrow)\b/i, AT = /\bat\s+(\d{1,2})(?::(\d{2}))?(?!\d)\s*(a\.?m\.?|p\.?m\.?)?/i, IN = /\bin\s+(\d{1,3})\s*(minute|hour|day)s?\b/i;

// "remind me tomorrow at 9 to X" / "remind me to X in 20 minutes". Returns null if no time is given.
export function parseReminder(message, now = new Date(), tz = "Africa/Nairobi") {
  const m = message.trim().replace(/^(hey )?nova[,:]?\s+/i, "").match(/^(?:please\s+)?remind me\s+(.+?)[.!]?$/i);
  if (!m) return null;
  let text = m[1];
  const rel = text.match(IN), day = text.match(DAY), at = text.match(AT);
  let due;
  if (rel) due = new Date(now.getTime() + rel[1] * { minute: 6e4, hour: 36e5, day: 864e5 }[rel[2].toLowerCase()]);
  else if (day || at) {
    const word = day?.[1].toLowerCase(), p = zonedParts(now, tz);
    let hour = word === "tonight" ? 20 : 9, minute = 0;
    if (at) {
      hour = Number(at[1]); minute = Number(at[2] || 0);
      const half = at[3]?.[0].toLowerCase();
      if (hour > 23 || minute > 59) return null;
      if (half) hour = (hour % 12) + (half === "p" ? 12 : 0);
      else if (hour >= 1 && (hour <= 6 || word === "tonight") && hour < 12) hour += 12;
    }
    const build = (add) => {
      const d = new Date(Date.UTC(p.year, p.month - 1, p.day + add));
      return localToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour, minute }, tz);
    };
    due = build(word === "tomorrow" ? 1 : 0);
    if (!word && due <= now) due = build(1);
  } else return null;
  for (const r of [IN, DAY, AT]) text = text.replace(r, "");
  const title = text.replace(/\s+/g, " ").trim().replace(/^(to|that)\s+/i, "");
  return title ? { title, dueAt: new Date(due).toISOString() } : null;
}
