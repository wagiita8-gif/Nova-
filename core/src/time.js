// Timezone helpers built on Intl (no dependencies). All "local" values are wall-clock in the given IANA zone.
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const cache = new Map();

function formatter(tz) {
  let f = cache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", weekday: "short",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    cache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz) {
  if (typeof tz !== "string" || !tz) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

export function zonedParts(date, tz) {
  const p = {};
  for (const part of formatter(tz).formatToParts(date)) p[part.type] = part.value;
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second),
    weekday: WD[p.weekday],
  };
}

export function offsetMinutes(date, tz) {
  const t = Math.floor(date.getTime() / 1000) * 1000;
  const p = zonedParts(new Date(t), tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - t) / 60000);
}

export function localToUtc({ year, month, day, hour = 0, minute = 0 }, tz) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const o1 = offsetMinutes(new Date(guess), tz);
  let utc = guess - o1 * 60000;
  const o2 = offsetMinutes(new Date(utc), tz);
  if (o2 !== o1) utc = guess - o2 * 60000;
  return new Date(utc);
}

export function addDays({ year, month, day }, n) {
  const d = new Date(Date.UTC(year, month - 1, day + n));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function weekdayOf({ year, month, day }) {
  const w = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return w === 0 ? 7 : w; // 1=Monday .. 7=Sunday
}

export const isoDate = ({ year, month, day }) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

export function parseHHmm(s) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s));
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
}

export function startOfLocalDayUtc(date, tz) {
  const p = zonedParts(date, tz);
  return localToUtc({ year: p.year, month: p.month, day: p.day }, tz);
}
