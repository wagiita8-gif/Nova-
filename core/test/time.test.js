import test from "node:test";
import assert from "node:assert/strict";
import { offsetMinutes, localToUtc, zonedParts, addDays, weekdayOf, isoDate, parseHHmm, isValidTimeZone, startOfLocalDayUtc } from "../src/time.js";

test("Nairobi is UTC+3 with no DST", () => {
  assert.equal(offsetMinutes(new Date("2026-12-16T00:00:00Z"), "Africa/Nairobi"), 180);
  assert.equal(offsetMinutes(new Date("2026-07-01T00:00:00Z"), "Africa/Nairobi"), 180);
});
test("localToUtc converts wall-clock to UTC", () => {
  assert.equal(localToUtc({ year: 2026, month: 12, day: 17, hour: 18, minute: 30 }, "Africa/Nairobi").toISOString(), "2026-12-17T15:30:00.000Z");
});
test("localToUtc handles daylight saving (New York, London)", () => {
  assert.equal(localToUtc({ year: 2026, month: 7, day: 1, hour: 12 }, "America/New_York").toISOString(), "2026-07-01T16:00:00.000Z");
  assert.equal(localToUtc({ year: 2026, month: 12, day: 1, hour: 12 }, "America/New_York").toISOString(), "2026-12-01T17:00:00.000Z");
  assert.equal(localToUtc({ year: 2026, month: 7, day: 1, hour: 12 }, "Europe/London").toISOString(), "2026-07-01T11:00:00.000Z");
});
test("zonedParts reads the wall clock in a zone", () => {
  const p = zonedParts(new Date("2026-12-16T22:30:00Z"), "Africa/Nairobi");
  assert.deepEqual([p.year, p.month, p.day, p.hour, p.minute], [2026, 12, 17, 1, 30]);
  assert.equal(p.weekday, 4); // Thursday
});
test("weekday numbering: 1=Monday .. 7=Sunday", () => {
  assert.equal(weekdayOf({ year: 2026, month: 12, day: 16 }), 3); // Wednesday
  assert.equal(weekdayOf({ year: 2026, month: 12, day: 20 }), 7); // Sunday
  assert.equal(weekdayOf({ year: 2026, month: 12, day: 21 }), 1); // Monday
});
test("addDays crosses month and year boundaries", () => {
  assert.deepEqual(addDays({ year: 2026, month: 12, day: 31 }, 1), { year: 2027, month: 1, day: 1 });
  assert.equal(isoDate(addDays({ year: 2026, month: 2, day: 28 }, 1)), "2026-03-01");
});
test("parseHHmm and timezone validation", () => {
  assert.deepEqual(parseHHmm("09:05"), { hour: 9, minute: 5 });
  assert.equal(parseHHmm("24:00"), null);
  assert.equal(parseHHmm("9:00"), null);
  assert.equal(isValidTimeZone("Africa/Nairobi"), true);
  assert.equal(isValidTimeZone("Mars/Base"), false);
  assert.equal(isValidTimeZone(""), false);
});
test("startOfLocalDayUtc gives local midnight", () => {
  assert.equal(startOfLocalDayUtc(new Date("2026-12-16T22:30:00Z"), "Africa/Nairobi").toISOString(), "2026-12-16T21:00:00.000Z");
});
