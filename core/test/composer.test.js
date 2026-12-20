import test from "node:test";
import assert from "node:assert/strict";
import { createComposer } from "../src/composer.js";

const NOW = new Date("2026-12-16T09:00:00Z");
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(40, 7)]).toString("base64");
const upload = (altText) => ({ upload: { mimeType: "image/png", data: PNG, ...(altText ? { altText } : {}) } });

function setup({ connected = ["facebook", "instagram"], recurring = ["facebook", "instagram"], failApprove = [], failSave = false } = {}) {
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
    async getScheduleSettings() { return { timezone: "Africa/Nairobi", platforms: Object.fromEntries(["facebook", "instagram"].map((p) => [p, { enabled: recurring.includes(p), times: ["18:30"] }])) }; },
    async approveAndSchedule(id) {
      const it = items.get(id); calls.approve.push(id);
      if (failApprove.includes(it.platforms[0])) throw new Error("scheduler exploded");
      items.set(id, { ...it, approved: true, status: "scheduled", scheduling: [{ platform: it.platforms[0], scheduled_at: it.scheduledFor || "slot" }] });
      jobs.set(id, [{ id: 1, platform: it.platforms[0], status: "scheduled" }]);
    },
    async rejectItem(id) { calls.reject.push(id); items.set(id, { ...items.get(id), status: "rejected" }); },
    async getJobsForItem(id) { return jobs.get(id) || []; },
  };
  const media = {
    store,
    async saveMedia(id, { mimeType, altText }) { if (failSave) throw new Error("disk full"); store.set(id, { mimeType, altText }); return { mimeType, altText, size: 48 }; },
    async copyMedia(from, to) { calls.copy.push([from, to]); const m = store.get(from); if (!m) return null; store.set(to, m); return { mime_type: m.mimeType, alt_text: m.altText }; },
    async deleteMedia(id) { calls.del.push(id); return store.delete(id); },
  };
  const platforms = Object.fromEntries(["facebook", "instagram"].map((p) => [p, { enabled: () => connected.includes(p) }]));
  const events = [];
  const composer = createComposer({ queue, platforms, scheduler, media, logEvent: async (t, d) => events.push([t, d]), now: () => NOW, newId: () => "group-1" });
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
    (e) => e.statusCode === 422 && e.details.length === 1 && e.details[0].platform === "instagram" && /needs an image/.test(e.details[0].errors.join()),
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
  await assert.rejects(() => b.composer.createPosts({ targets: [{ platform: "tiktok", caption: "x" }] }), (e) => e.statusCode === 422);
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
  await assert.rejects(() => composer.removeMedia(ig.id), (e) => e.statusCode === 409 && /needs an image/.test(e.message));
  const done = await composer.removeMedia(fb.id);
  assert.equal(done.media, null);
  assert.equal(media.store.has(fb.id), false);
  assert.equal(media.store.has(ig.id), true);
});

test("rules endpoint reports connection state, limits and that video is not supported yet", async () => {
  const { composer } = setup({ connected: ["facebook"], recurring: ["instagram"] });
  const r = await composer.rules();
  assert.equal(r.timezone, "Africa/Nairobi");
  assert.equal(r.platforms.facebook.connected, true);
  assert.equal(r.platforms.instagram.connected, false);
  assert.equal(r.platforms.instagram.recurringSchedule, true);
  assert.equal(r.platforms.instagram.maxCaption, 2200);
  assert.equal(r.video.supported, false);
});
