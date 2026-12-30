import test from "node:test";
import assert from "node:assert/strict";
import { createComposer } from "../src/composer.js";

const NOW = new Date("2026-12-16T09:00:00Z");
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(40, 7)]).toString("base64");
const upload = (altText) => ({ upload: { mimeType: "image/png", data: PNG, ...(altText ? { altText } : {}) } });

function setup({ connected = ["facebook", "instagram", "tiktok"], recurring = ["facebook", "instagram"], failApprove = [], failSave = false, library = null } = {}) {
  const items = new Map(); let n = 0;
  const queue = {
    items,
    async add(item) { const full = { id: `item${++n}`, status: "pending", created: NOW.toISOString(), ...item }; items.set(full.id, full); return { ...full }; },
    async get(id) { const i = items.get(id); return i ? { ...i } : undefined; },
    async update(id, patch) { const cur = items.get(id); if (!cur) return null; items.set(id, { ...cur, ...patch }); return { ...items.get(id) }; },
  };
  const store = new Map(); const calls = { approve: [], reject: [], copy: [], del: [] };
  const jobs = new Map();
  const scheduler = {
    async getScheduleSettings() { return { timezone: "Africa/Nairobi", platforms: Object.fromEntries(["facebook", "instagram", "tiktok"].map((p) => [p, { enabled: recurring.includes(p), times: ["18:30"] }])) }; },
    async approveAndSchedule(id) {
      const it = items.get(id); calls.approve.push(id);
      if (failApprove.includes(it.platforms[0])) throw new Error("scheduler exploded");
      items.set(id, { ...it, approved: true, status: "scheduled", scheduling: [{ platform: it.platforms[0], scheduled_at: it.scheduledFor || "slot" }] });
      jobs.set(id, [{ id: 1, platform: it.platforms[0], status: "scheduled" }]);
    },
    async rejectItem(id) { calls.reject.push(id); items.set(id, { ...items.get(id), status: "rejected" }); },
    async getJobsForItem(id) { return jobs.get(id) || []; },
  };
  const videoUploads = new Set(["video-upload-1"]);
  const videoStore = new Map();
  const media = {
    store, videoStore,
    async hasVideoUpload(id) { return videoUploads.has(id); },
    async consumeVideoUpload(uploadId, itemId) { if (!videoUploads.has(uploadId)) throw new Error("missing upload"); videoUploads.delete(uploadId); const v = { mimeType: "video/mp4", filename: "test.mp4", size: 1024 }; videoStore.set(itemId, v); return v; },
    async copyVideoMedia(from, to) { const v = videoStore.get(from); if (!v) return null; videoStore.set(to, v); return { mime_type: v.mimeType, filename: v.filename, size: v.size }; },
    async saveMedia(id, { mimeType, altText }) { if (failSave) throw new Error("disk full"); store.set(id, { mimeType, altText }); return { mimeType, altText, size: 48 }; },
    async copyMedia(from, to) { calls.copy.push([from, to]); const m = store.get(from); if (!m) return null; store.set(to, m); return { mime_type: m.mimeType, alt_text: m.altText }; },
    async deleteMedia(id) { calls.del.push(id); return store.delete(id); },
  };
  const platforms = Object.fromEntries(["facebook", "instagram", "tiktok"].map((p) => [p, { enabled: () => connected.includes(p) }]));
  const events = [];
  const composer = createComposer({ queue, platforms, scheduler, media, library, logEvent: async (t, d) => events.push([t, d]), now: () => NOW, newId: () => "group-1" });
  return { composer, queue, scheduler, media, calls, jobs, events };
}

test("different content per platform: each platform gets its own independent item", async () => {
  const { composer, queue, calls } = setup();
  const r = await composer.createPosts({ targets: [
    { platform: "instagram", caption: "Caption A for Reels fans", hashtags: ["reel"], media: upload(), schedule: { mode: "at", localAt: "2026-12-17T20:00" }, approve: true },
    { platform: "facebook", caption: "Caption B for the Page", hashtags: ["page"], media: upload(), schedule: { mode: "at", localAt: "2026-12-18T07:30" }, approve: false },
  ] });
  assert.equal(r.groupId, "group-1");
  assert.equal(r.items.length, 2);
  const ig = await queue.get(r.items[0].id); const fb = await queue.get(r.items[1].id);
  assert.deepEqual([ig.caption, fb.caption], ["Caption A for Reels fans", "Caption B for the Page"]);
  assert.deepEqual([ig.platforms, fb.platforms], [["instagram"], ["facebook"]]);
  assert.equal(ig.groupId, fb.groupId);
  assert.notEqual(ig.scheduledFor, fb.scheduledFor);
  assert.equal(ig.scheduledFor, "2026-12-17T17:00:00.000Z"); // 20:00 Nairobi
  assert.equal(fb.scheduledFor, "2026-12-18T04:30:00.000Z"); // 07:30 Nairobi
  assert.deepEqual(calls.approve, [ig.id]); // only the approved variant was scheduled
  assert.equal(fb.status, "pending"); assert.equal(fb.approved, false);
});

test("same content everywhere: one upload, copied to the other platforms", async () => {
  const { composer, queue, calls, media } = setup();
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "Same words", media: upload("A red logo"), schedule: { mode: "slot" }, approve: false },
    { platform: "instagram", caption: "Same words", media: { sameAs: 0 }, schedule: { mode: "slot" }, approve: false },
  ] });
  assert.equal(calls.copy.length, 1);
  assert.deepEqual(calls.copy[0], [r.items[0].id, r.items[1].id]);
  assert.equal((await queue.get(r.items[1].id)).media.altText, "A red logo");
  assert.ok(media.store.has(r.items[1].id));
});

test("all-or-nothing: if any platform is invalid nothing is created", async () => {
  const { composer, queue, calls } = setup();
  await assert.rejects(
    () => composer.createPosts({ targets: [
      { platform: "facebook", caption: "Fine post", schedule: { mode: "slot" } },
      { platform: "instagram", caption: "No picture here", schedule: { mode: "slot" } },
    ] }),
    (e) => e.statusCode === 422 && e.details.length === 1 && e.details[0].platform === "instagram" && /needs an image or video/.test(e.details[0].errors.join()),
  );
  assert.equal(queue.items.size, 0);
  assert.equal(calls.approve.length, 0);
});

test("unconnected, unknown and duplicate platforms are refused with clear messages", async () => {
  const a = setup({ connected: ["facebook"] });
  await assert.rejects(() => a.composer.createPosts({ targets: [{ platform: "instagram", caption: "hello", media: upload() }] }), (e) => /not connected/.test(e.details[0].errors.join()));
  const b = setup();
  await assert.rejects(() => b.composer.createPosts({ targets: [{ platform: "facebook", caption: "one" }, { platform: "facebook", caption: "two" }] }), (e) => /only once/.test(e.details.map((d) => d.errors.join()).join()));
  await assert.rejects(() => b.composer.createPosts({ targets: [] }), /at least one platform/);
  await assert.rejects(() => b.composer.createPosts({ targets: [{ platform: "bluesky", caption: "x" }] }), (e) => e.statusCode === 422);
});

test("bad images are rejected before anything is created", async () => {
  const { composer, queue } = setup();
  const bad = { upload: { mimeType: "image/png", data: Buffer.from("not an image at all").toString("base64") } };
  await assert.rejects(() => composer.createPosts({ targets: [{ platform: "facebook", caption: "hello", media: bad }] }), (e) => /does not match/.test(e.details[0].errors.join()));
  await assert.rejects(() => composer.createPosts({ targets: [{ platform: "facebook", caption: "hello", media: { upload: { mimeType: "image/png", data: "%%%" } } }] }), (e) => /base64/.test(e.details[0].errors.join()));
  assert.equal(queue.items.size, 0);
});

test("a storage failure rolls back everything it already created", async () => {
  const { composer, calls } = setup({ failSave: true });
  await assert.rejects(() => composer.createPosts({ targets: [
    { platform: "facebook", caption: "hello world", media: upload() },
    { platform: "instagram", caption: "hello world", media: { sameAs: 0 } },
  ] }), /disk full/);
  assert.equal(calls.reject.length, 2);
  assert.equal(calls.del.length, 2);
});

test("a scheduling problem on one platform is reported without undoing the others", async () => {
  const { composer, queue } = setup({ failApprove: ["facebook"] });
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "Facebook text", schedule: { mode: "at", localAt: "2026-12-17T10:00" }, approve: true },
    { platform: "instagram", caption: "Insta text", media: upload(), schedule: { mode: "at", localAt: "2026-12-17T11:00" }, approve: true },
  ] });
  assert.equal(r.items[0].error, "scheduler exploded");
  assert.equal(r.items[1].status, "scheduled");
  assert.equal(queue.items.size, 2);
});

test("approving into recurring slots is refused when that platform has no recurring schedule", async () => {
  const { composer } = setup({ recurring: ["facebook"] });
  await assert.rejects(() => composer.createPosts({ targets: [{ platform: "instagram", caption: "hello", media: upload(), schedule: { mode: "slot" }, approve: true }] }), (e) => /No recurring schedule/.test(e.details[0].errors.join()));
});

test("editing: a caption-only edit keeps the existing publish time; a schedule change re-plans only that post", async () => {
  const { composer, queue, calls } = setup();
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "First draft", schedule: { mode: "at", localAt: "2026-12-17T10:00" }, approve: true },
    { platform: "instagram", caption: "Insta draft", media: upload(), schedule: { mode: "at", localAt: "2026-12-17T11:00" }, approve: true },
  ] });
  const [fb, ig] = r.items;
  calls.approve.length = 0;
  const edited = await composer.editItem(fb.id, { caption: "Better draft" });
  assert.equal(edited.caption, "Better draft");
  assert.equal(calls.approve.length, 0, "caption edit must not move the job");
  await composer.editItem(fb.id, { schedule: { mode: "at", localAt: "2026-12-19T09:00" } });
  assert.deepEqual(calls.approve, [fb.id]);
  assert.equal((await queue.get(fb.id)).scheduledFor, "2026-12-19T06:00:00.000Z");
  assert.equal((await queue.get(ig.id)).scheduledFor, "2026-12-17T08:00:00.000Z", "the other platform's schedule is untouched");
});

test("editing is blocked once publishing has started, finished or needs review", async () => {
  const { composer, queue, jobs } = setup();
  const r = await composer.createPosts({ targets: [{ platform: "facebook", caption: "Going out", schedule: { mode: "at", localAt: "2026-12-17T10:00" }, approve: true }] });
  const id = r.items[0].id;
  for (const status of ["processing", "posted", "needs_review"]) {
    jobs.set(id, [{ id: 1, platform: "facebook", status }]);
    await assert.rejects(() => composer.editItem(id, { caption: "nope" }), (e) => e.statusCode === 409);
  }
  jobs.set(id, []); await queue.update(id, { status: "posted" });
  await assert.rejects(() => composer.editItem(id, { caption: "nope" }), (e) => e.statusCode === 409);
});

test("an invalid edit saves nothing; a caption edit still works when the original time is nearly due", async () => {
  const { composer, queue } = setup();
  const r = await composer.createPosts({ targets: [{ platform: "instagram", caption: "Insta", media: upload(), schedule: { mode: "at", localAt: "2026-12-16T12:05" }, approve: true }] });
  const id = r.items[0].id;
  await assert.rejects(() => composer.editItem(id, { hashtags: Array.from({ length: 40 }, (_, i) => `t${i}`) }), (e) => e.statusCode === 422);
  assert.equal((await queue.get(id)).caption, "Insta");
  // same stored time (due in 5 minutes, then even "in the past" later) must not block editing the words
  const ok = await composer.editItem(id, { caption: "Insta, improved" });
  assert.equal(ok.caption, "Insta, improved");
  await assert.rejects(() => composer.editItem("missing", {}), (e) => e.statusCode === 404);
});

test("removing an image: allowed for Facebook, blocked for an approved Instagram post", async () => {
  const { composer, queue, media } = setup();
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "FB with pic", media: upload(), schedule: { mode: "at", localAt: "2026-12-17T10:00" }, approve: true },
    { platform: "instagram", caption: "IG with pic", media: { sameAs: 0 }, schedule: { mode: "at", localAt: "2026-12-17T11:00" }, approve: true },
    ] });
  const [fb, ig] = r.items;
  await assert.rejects(() => composer.removeMedia(ig.id), (e) => e.statusCode === 409 && /needs media/.test(e.message));
  const done = await composer.removeMedia(fb.id);
  assert.equal(done.media, null);
  assert.equal(media.store.has(fb.id), false);
  assert.equal(media.store.has(ig.id), true);
});


test("video uploads create video media descriptors and can be shared across platforms", async () => {
  const { composer, queue, media } = setup();
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "Watch this", media: { videoUploadId: "video-upload-1" }, approve: false },
    { platform: "instagram", caption: "Watch this", media: { sameAs: 0 }, approve: false },
  ] });
  const [fb, ig] = await Promise.all(r.items.map((it) => queue.get(it.id)));
  assert.equal(fb.media.type, "video");
  assert.equal(ig.media.type, "video");
  assert.equal(media.videoStore.size, 2);
  assert.equal(fb.media.mimeType, "video/mp4");
});

test("TikTok Composer accepts videos only and queues them for explicit privacy confirmation", async () => {
  const { composer, queue } = setup();
  await assert.rejects(() => composer.createPosts({ targets: [{ platform: "tiktok", caption: "A NOVA story", media: upload(), approve: true }] }), (e) => e.statusCode === 422 && /accepts video media only/.test(e.details[0].errors.join()));
  const result = await composer.createPosts({ targets: [{ platform: "tiktok", caption: "A NOVA animated story", media: { videoUploadId: "video-upload-1" }, schedule: { mode: "at", localAt: "2026-12-17T18:30" }, approve: true }] });
  const item = await queue.get(result.items[0].id);
  assert.equal(item.media.type, "video");
  assert.equal(item.status, "awaiting_tiktok_confirmation");
  assert.equal(item.approved, true);
  assert.equal(result.items[0].scheduling[0].platform, "tiktok");
});

test("an expired video upload is rejected before queue items are created", async () => {
  const { composer, queue } = setup();
  await assert.rejects(() => composer.createPosts({ targets: [
    { platform: "instagram", caption: "A Reel", media: { videoUploadId: "not-found" }, approve: false },
  ] }), (e) => e.statusCode === 422 && /expired or was not found/.test(e.details[0].errors.join()));
  assert.equal(queue.items.size, 0);
});

test("rules endpoint reports connection state, limits and video support", async () => {
  const { composer } = setup({ connected: ["facebook"], recurring: ["instagram"] });
  const r = await composer.rules();
  assert.equal(r.timezone, "Africa/Nairobi");
  assert.equal(r.platforms.facebook.connected, true);
  assert.equal(r.platforms.instagram.connected, false);
  assert.equal(r.platforms.instagram.recurringSchedule, true);
  assert.equal(r.platforms.instagram.maxCaption, 2200);
  assert.equal(r.video.supported, true);
  assert.equal(r.video.maxBytes, 50 * 1024 * 1024);
});


// ---------- images from the studio library ----------
function fakeLibrary(assets) {
  const copied = [];
  return {
    copied,
    async getForComposer(id) { return assets[id] || null; },
    store: null, // set by a test to mirror what the real library does: it stores the image through saveMedia
    async copyToItem(assetId, itemId, { platform }) { copied.push({ assetId, itemId, platform }); this.store?.set(itemId, { mimeType: "image/png", altText: assets[assetId].title }); return { type: "image", mimeType: "image/png", altText: assets[assetId].title, assetId, method: assets[assetId].method, license: assets[assetId].license }; },
  };
}
const asset = (over = {}) => ({ id: "a1", kind: "image", status: "approved", method: "template_graphic", license: "nova-original", title: "Poster", ...over });

test("a library image can be used on both platforms, copied separately to each independent post", async () => {
  const lib = fakeLibrary({ a1: asset() });
  const { composer, queue } = setup({ library: lib });
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "Facebook caption B", media: { assetId: "a1" }, schedule: { mode: "at", localAt: "2026-12-18T07:30" }, approve: true },
    { platform: "instagram", caption: "Instagram caption A", media: { assetId: "a1" }, schedule: { mode: "at", localAt: "2026-12-17T20:00" }, approve: true },
  ] });
  assert.deepEqual(lib.copied.map((c) => [c.platform, c.itemId]), [["facebook", r.items[0].id], ["instagram", r.items[1].id]]);
  const fb = await queue.get(r.items[0].id);
  assert.equal(fb.media.assetId, "a1"); assert.equal(fb.media.method, "template_graphic");
  assert.notEqual(fb.caption, (await queue.get(r.items[1].id)).caption);
});
test("a library image can also be shared with another platform through sameAs", async () => {
  const lib = fakeLibrary({ a1: asset() });
  const { composer, calls, media } = setup({ library: lib });
  lib.store = media.store;
  const r = await composer.createPosts({ targets: [
    { platform: "facebook", caption: "Same words", media: { assetId: "a1" }, approve: false },
    { platform: "instagram", caption: "Same words", media: { sameAs: 0 }, approve: false },
  ] });
  assert.equal(lib.copied.length, 1); assert.equal(calls.copy.length, 1);
  assert.equal(r.items[1].hasMedia, true);
});
test("library images must be approved, exist, be images and (when scheduling) have a known licence", async () => {
  const lib = fakeLibrary({ draft: asset({ id: "draft", status: "draft" }), nolic: asset({ id: "nolic", license: "unknown", method: "uploaded" }), vid: asset({ id: "vid", kind: "video" }) });
  const { composer, queue } = setup({ library: lib });
  const attempt = (assetId, approve = true) => composer.createPosts({ targets: [{ platform: "facebook", caption: "hello there", media: { assetId }, schedule: { mode: "at", localAt: "2026-12-17T10:00" }, approve }] });
  await assert.rejects(() => attempt("draft"), (e) => /Approve "Poster" in the library/.test(e.details[0].errors.join()));
  await assert.rejects(() => attempt("missing"), (e) => /not found/.test(e.details[0].errors.join()));
  await assert.rejects(() => attempt("vid"), (e) => /Only images/.test(e.details[0].errors.join()));
  await assert.rejects(() => attempt("nolic"), (e) => /no recorded licence/.test(e.details[0].errors.join()));
  assert.equal((await attempt("nolic", false)).items.length, 1, "saving for review is allowed while the licence is unknown");
  assert.equal(queue.items.size, 1);
});
test("text may not claim more than the way the image was made supports", async () => {
  const lib = fakeLibrary({ a1: asset(), ai: asset({ id: "ai", method: "ai_image" }) });
  const { composer } = setup({ library: lib });
  const t = (caption, assetId) => composer.createPosts({ targets: [{ platform: "facebook", caption, media: { assetId }, approve: false }] });
  await assert.rejects(() => t("Our AI-generated image of Mars", "a1"), (e) => /AI-generated/.test(e.details[0].errors.join()));
  await assert.rejects(() => t("Watch this AI-generated video!", "ai"), (e) => /AI-generated footage/.test(e.details[0].errors.join()));
  assert.equal((await t("Our AI-generated image of Mars", "ai")).items.length, 1);
});
test("without a library, a library image is refused clearly", async () => {
  const { composer } = setup();
  await assert.rejects(() => composer.createPosts({ targets: [{ platform: "facebook", caption: "hi there", media: { assetId: "a1" } }] }), (e) => /library is not available/.test(e.details[0].errors.join()));
  assert.equal((await composer.rules()).library, false);
});
