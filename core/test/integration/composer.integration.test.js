// Database-backed composer tests. Run only when DATABASE_URL is set (CI provides Postgres); skipped otherwise.
import test from "node:test";
import assert from "node:assert/strict";

const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set";
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64, 1)]).toString("base64");
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();

async function setup() {
  const m = {
    store: await import("../../src/store.js"), scheduler: await import("../../src/scheduler.js"), queue: (await import("../../src/queue.js")).queue,
    platforms: (await import("../../src/platforms/index.js")).platforms, media: await import("../../src/media.js"),
    log: await import("../../src/log.js"), state: await import("../../src/state.js"), composerMod: await import("../../src/composer.js"),
  };
  await m.scheduler.ensureSchedulerSchema();
  await m.state.setState({ paused: false });
  const posted = [];
  const original = { facebook: m.platforms.facebook, instagram: m.platforms.instagram };
  for (const name of ["facebook", "instagram"]) m.platforms[name] = { name, mode: "test", enabled: () => true, unavailableReason: "", async post(item) { posted.push({ platform: name, id: item.id, caption: item.caption }); return { ok: true, id: `${name}-1` }; } };
  const composer = m.composerMod.createComposer({
    queue: m.queue, platforms: m.platforms, logEvent: m.log.logEvent,
    scheduler: { approveAndSchedule: m.scheduler.approveAndSchedule, rejectItem: m.scheduler.rejectItem, getScheduleSettings: m.scheduler.getScheduleSettings, getJobsForItem: m.scheduler.getJobsForItem },
    media: { saveMedia: m.media.saveMedia, copyMedia: m.media.copyMedia, deleteMedia: m.media.deleteMedia },
  });
  return { m, composer, posted, restore: () => Object.assign(m.platforms, original) };
}
const jobFor = async (m, itemId) => (await m.store.query("select status,scheduled_at from nova_publish_jobs where item_id=$1", [itemId])).rows[0];

test("two platforms, different content and times: independent jobs, publishing and rejection", { skip }, async () => {
  const { m, composer, posted, restore } = await setup();
  try {
    const r = await composer.createPosts({ targets: [
      { platform: "instagram", caption: "Caption A (Instagram)", media: { upload: { mimeType: "image/png", data: PNG } }, schedule: { mode: "at", at: inHours(5) }, approve: true },
      { platform: "facebook", caption: "Caption B (Facebook)", media: { upload: { mimeType: "image/png", data: PNG } }, schedule: { mode: "at", at: inHours(9) }, approve: true },
    ] });
    const [ig, fb] = r.items;
    const igJob = await jobFor(m, ig.id); const fbJob = await jobFor(m, fb.id);
    assert.equal(igJob.status, "scheduled"); assert.equal(fbJob.status, "scheduled");
    assert.notEqual(+igJob.scheduled_at, +fbJob.scheduled_at);
    assert.ok(await m.media.getMedia(ig.id)); assert.ok(await m.media.getMedia(fb.id));

    // Due time arrives for Facebook only: only Facebook publishes, with its own caption.
    await m.store.query("update nova_publish_jobs set scheduled_at = now() - interval '1 minute' where item_id=$1", [fb.id]);
    await m.scheduler.schedulerTick();
    const mine = posted.filter((p) => [ig.id, fb.id].includes(p.id));
    assert.deepEqual(mine.map((p) => [p.platform, p.caption]), [["facebook", "Caption B (Facebook)"]]);
    assert.equal((await jobFor(m, fb.id)).status, "posted");
    assert.equal((await jobFor(m, ig.id)).status, "scheduled");

    // Editing the Instagram time moves only that job; rejecting it leaves Facebook's result alone.
    const moved = inHours(20);
    await composer.editItem(ig.id, { schedule: { mode: "at", at: moved } });
    assert.equal(new Date((await jobFor(m, ig.id)).scheduled_at).toISOString(), moved);
    await m.scheduler.rejectItem(ig.id);
    assert.equal((await jobFor(m, ig.id)).status, "cancelled");
    assert.equal((await jobFor(m, fb.id)).status, "posted");
  } finally { restore(); }
});

test("same image on both platforms is copied; removing one copy keeps the other", { skip }, async () => {
  const { m, composer, restore } = await setup();
  try {
    const r = await composer.createPosts({ targets: [
      { platform: "facebook", caption: "Shared words here", media: { upload: { mimeType: "image/png", data: PNG } }, approve: false },
      { platform: "instagram", caption: "Shared words here", media: { sameAs: 0 }, approve: false },
    ] });
    const [fb, ig] = r.items;
    assert.ok(await m.media.getMedia(fb.id)); assert.ok(await m.media.getMedia(ig.id));
    await composer.removeMedia(fb.id);
    assert.equal(await m.media.getMedia(fb.id), null);
    assert.ok(await m.media.getMedia(ig.id));
  } finally { restore(); }
});

test("a post saved for review creates no publishing job", { skip }, async () => {
  const { m, composer, restore } = await setup();
  try {
    const r = await composer.createPosts({ targets: [{ platform: "facebook", caption: "Draft only", schedule: { mode: "at", at: inHours(4) }, approve: false }] });
    assert.equal(await jobFor(m, r.items[0].id), undefined);
    assert.equal(r.items[0].status, "pending");
  } finally { restore(); }
});
