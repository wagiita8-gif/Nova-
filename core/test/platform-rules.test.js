import test from "node:test";
import assert from "node:assert/strict";
import { PLATFORM_RULES, normalizeHashtags, countHashtags, buildCaption, validateTarget } from "../src/platform-rules.js";

const NOW = new Date("2026-12-16T09:00:00Z");
const settings = (over = {}) => ({ platforms: { facebook: { enabled: true, times: ["18:30"] }, instagram: { enabled: true, times: ["09:00"] }, ...over } });
const check = (t, o = {}) => validateTarget(t, { hasMedia: true, now: NOW, scheduleSettings: settings(), timezone: "Africa/Nairobi", ...o });

test("hashtags: strips #, dedupes case-insensitively, flags invalid ones", () => {
  assert.deepEqual(normalizeHashtags(["#NOVA", "nova", "AI", "bad tag!", ""]), { tags: ["NOVA", "AI"], invalid: ["bad tag!"] });
  assert.deepEqual(normalizeHashtags("#a, #b  c").tags, ["a", "b", "c"]);
  assert.deepEqual(normalizeHashtags(undefined), { tags: [], invalid: [] });
});
test("caption assembly matches what the adapters publish", () => {
  assert.equal(buildCaption(" Hello ", ["a", "#b"]), "Hello\n\n#a #b");
  assert.equal(buildCaption("Hello", []), "Hello");
  assert.equal(countHashtags("one #two #three_x text"), 2);
});
test("a valid Instagram and Facebook target pass", () => {
  assert.equal(check({ platform: "facebook", caption: "Hi there", hashtags: ["a"], schedule: { mode: "slot" } }).ok, true);
  const ig = check({ platform: "instagram", caption: "Hi there", schedule: { mode: "at", localAt: "2026-12-17T18:30" }, approve: true });
  assert.equal(ig.ok, true);
  assert.equal(ig.value.scheduleMode, "at");
  assert.equal(ig.value.scheduledFor, "2026-12-17T15:30:00.000Z"); // 18:30 Nairobi
});
test("Instagram needs media; Facebook does not", () => {
  assert.match(check({ platform: "instagram", caption: "x y z" }, { hasMedia: false }).errors.join(), /needs an image or video/);
  assert.match(check({ platform: "tiktok", caption: "x y z" }, { hasMedia: false }).errors.join(), /needs a video/);
  assert.match(check({ platform: "tiktok", caption: "x y z" }, { mediaType: "image" }).errors.join(), /accepts video media only/);
  assert.equal(check({ platform: "tiktok", caption: "x y z" }, { mediaType: "video" }).ok, true);
  assert.equal(check({ platform: "facebook", caption: "text only" }, { hasMedia: false }).ok, true);
});
test("caption limits include hashtags, and Instagram allows at most 30", () => {
  const long = check({ platform: "instagram", caption: "x".repeat(2195), hashtags: ["abcdef"] });
  assert.match(long.errors.join(), /2200 characters/);
  const many = check({ platform: "instagram", caption: "hello", hashtags: Array.from({ length: 31 }, (_, i) => `t${i}`) });
  assert.match(many.errors.join(), /at most 30 hashtags/);
  assert.equal(check({ platform: "facebook", caption: "x".repeat(3000) }).ok, true);
});
test("empty caption and unknown platform are rejected", () => {
  assert.match(check({ platform: "facebook", caption: "  " }).errors.join(), /Write a caption/);
  assert.equal(check({ platform: "bluesky", caption: "hi" }).ok, false);
});
test("exact times must be in the future and valid", () => {
  assert.match(check({ platform: "facebook", caption: "hi", schedule: { mode: "at", localAt: "2026-12-16T11:59" } }).errors.join(), /at least 2 minutes/); // 11:59 Nairobi = 08:59Z, in the past
  assert.match(check({ platform: "facebook", caption: "hi", schedule: { mode: "at", localAt: "2026-02-30T10:00" } }).errors.join(), /not valid/);
  assert.match(check({ platform: "facebook", caption: "hi", schedule: { mode: "at" } }).errors.join(), /Choose a date and time/);
  assert.match(check({ platform: "facebook", caption: "hi", schedule: { mode: "later" } }).errors.join(), /"slot"/);
});
test("approving into recurring slots needs that platform's schedule enabled; exact times do not", () => {
  const off = settings({ instagram: { enabled: false, times: [] } });
  assert.match(check({ platform: "instagram", caption: "hi", approve: true, schedule: { mode: "slot" } }, { scheduleSettings: off }).errors.join(), /No recurring schedule/);
  assert.equal(check({ platform: "instagram", caption: "hi", approve: true, schedule: { mode: "at", localAt: "2026-12-17T10:00" } }, { scheduleSettings: off }).ok, true);
  assert.equal(check({ platform: "instagram", caption: "hi", approve: false, schedule: { mode: "slot" } }, { scheduleSettings: off }).ok, true); // saving for review is fine
});
test("composer rules include TikTok", () => assert.deepEqual(Object.keys(PLATFORM_RULES).sort(), ["facebook", "instagram", "tiktok"]));
