import test from "node:test";
import assert from "node:assert/strict";
import { pickSlot, computeItemStatus, retryDecision } from "../src/schedule-logic.js";

const tz = "Africa/Nairobi";
const cfg = { days: [1, 2, 3, 4, 5, 6, 7], times: ["09:00", "18:30"] };

test("pickSlot chooses the next future slot in the zone", () => {
  // 2026-12-16 10:00 Nairobi = 07:00Z -> next is 18:30 local = 15:30Z
  const now = new Date("2026-12-16T07:00:00Z");
  assert.equal(pickSlot({ now, timezone: tz, config: cfg }), "2026-12-16T15:30:00.000Z");
});
test("pickSlot rolls to tomorrow after the last slot", () => {
  const now = new Date("2026-12-16T16:00:00Z"); // 19:00 local
  assert.equal(pickSlot({ now, timezone: tz, config: cfg }), "2026-12-17T06:00:00.000Z");
});
test("pickSlot skips slots that are already taken (no double booking)", () => {
  const now = new Date("2026-12-16T07:00:00Z");
  const slot = pickSlot({ now, timezone: tz, config: cfg, taken: ["2026-12-16T15:30:00.000Z"] });
  assert.equal(slot, "2026-12-17T06:00:00.000Z");
});
test("pickSlot honours weekday filter", () => {
  const now = new Date("2026-12-16T07:00:00Z"); // Wednesday
  const slot = pickSlot({ now, timezone: tz, config: { days: [5], times: ["09:00"] } }); // Fridays only
  assert.equal(slot, "2026-12-18T06:00:00.000Z");
});
test("pickSlot uses a still-valid preferred time, ignores a stale or taken one", () => {
  const now = new Date("2026-12-16T07:00:00Z");
  assert.equal(pickSlot({ now, timezone: tz, config: cfg, preferredIso: "2026-12-17T06:00:00.000Z" }), "2026-12-17T06:00:00.000Z");
  assert.equal(pickSlot({ now, timezone: tz, config: cfg, preferredIso: "2026-12-15T06:00:00.000Z" }), "2026-12-16T15:30:00.000Z");
  assert.equal(pickSlot({ now, timezone: tz, config: cfg, preferredIso: "2026-12-17T06:00:00.000Z", taken: ["2026-12-17T06:00:00.000Z"] }), "2026-12-16T15:30:00.000Z");
});
test("pickSlot returns null with no schedule configured", () => {
  assert.equal(pickSlot({ timezone: tz, config: { days: [], times: [] } }), null);
  assert.equal(pickSlot({ timezone: tz, config: { days: [1], times: ["bad"] } }), null);
});

test("computeItemStatus: posted only when every platform succeeded", () => {
  assert.equal(computeItemStatus({ platforms: ["facebook"], results: { facebook: { ok: true } }, jobs: [] }), "posted");
  assert.equal(computeItemStatus({ platforms: ["facebook", "tiktok"], results: { facebook: { ok: true } }, jobs: [{ platform: "tiktok", status: "scheduled" }] }), "scheduled");
});
test("computeItemStatus: failed, partial, review and waiting", () => {
  assert.equal(computeItemStatus({ platforms: ["facebook"], jobs: [{ platform: "facebook", status: "failed" }] }), "failed");
  assert.equal(computeItemStatus({ platforms: ["facebook", "tiktok"], results: { facebook: { ok: true } }, jobs: [{ platform: "tiktok", status: "failed" }] }), "partial");
  assert.equal(computeItemStatus({ platforms: ["facebook"], jobs: [{ platform: "facebook", status: "needs_review" }] }), "needs_review");
  assert.equal(computeItemStatus({ platforms: ["facebook"], jobs: [] }), "approved_waiting_schedule");
  assert.equal(computeItemStatus({ platforms: [], jobs: [] }), "approved_waiting_schedule");
});
test("computeItemStatus: a permanently failed platform no longer leaves the item stuck 'scheduled'", () => {
  const status = computeItemStatus({
    platforms: ["facebook", "tiktok"],
    results: { tiktok: { ok: true } },
    jobs: [{ platform: "facebook", status: "failed" }, { platform: "tiktok", status: "posted" }],
  });
  assert.equal(status, "partial");
});

test("retryDecision stops after the maximum attempts (regression: attempts used to be undefined)", () => {
  assert.deepEqual(retryDecision({ attemptsMade: 1 }), { status: "scheduled", delayMinutes: 15 });
  assert.deepEqual(retryDecision({ attemptsMade: 2 }), { status: "scheduled", delayMinutes: 15 });
  assert.equal(retryDecision({ attemptsMade: 3 }).status, "failed");
  assert.equal(retryDecision({ attemptsMade: 7 }).status, "failed");
});

import { resolveExplicitTime } from "../src/schedule-logic.js";
const T0 = new Date("2026-12-16T09:00:00Z");
test("resolveExplicitTime reads local times in the schedule timezone", () => {
  assert.deepEqual(resolveExplicitTime({ localAt: "2026-12-17T18:30", timezone: "Africa/Nairobi", now: T0 }), { ok: true, iso: "2026-12-17T15:30:00.000Z" });
});
test("resolveExplicitTime accepts UTC times with a zone and refuses ambiguous ones", () => {
  assert.equal(resolveExplicitTime({ at: "2026-12-17T15:30:00Z", timezone: "Africa/Nairobi", now: T0 }).ok, true);
  assert.match(resolveExplicitTime({ at: "2026-12-17T15:30:00", timezone: "Africa/Nairobi", now: T0 }).error, /timezone/);
  assert.match(resolveExplicitTime({ at: "2026-12-17T15:30:00Z", localAt: "2026-12-17T18:30", timezone: "Africa/Nairobi", now: T0 }).error, /not both/);
});
test("resolveExplicitTime enforces a lead time and a 365-day horizon", () => {
  assert.match(resolveExplicitTime({ at: "2026-12-16T09:01:00Z", timezone: "UTC", now: T0 }).error, /2 minutes/);
  assert.equal(resolveExplicitTime({ at: "2026-12-16T09:03:00Z", timezone: "UTC", now: T0 }).ok, true);
  assert.match(resolveExplicitTime({ at: "2028-01-01T00:00:00Z", timezone: "UTC", now: T0 }).error, /365 days/);
  assert.match(resolveExplicitTime({ timezone: "UTC", now: T0 }).error, /Choose a date/);
});
