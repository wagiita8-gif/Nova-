// Database-backed tests. They run only when DATABASE_URL is set (CI provides a throw-away Postgres) and are skipped otherwise.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set";
let m;
async function mods() {
  if (m) return m;
  process.env.FB_PAGE_ID = "PAGE1";
  m = {
    store: await import("../../src/store.js"), scheduler: await import("../../src/scheduler.js"), queue: await import("../../src/queue.js"),
    platforms: await import("../../src/platforms/index.js"), state: await import("../../src/state.js"), media: await import("../../src/media.js"),
    log: await import("../../src/log.js"), conv: await import("../../src/conversations.js"), fbc: await import("../../src/facebook-comments.js"),
    auto: await import("../../src/comment-autopilot.js"),
  };
  await m.scheduler.ensureSchedulerSchema(); await m.conv.ensureConversationSchema(); await m.fbc.ensureFacebookCommentsSchema(); await m.auto.ensureAutopilotSchema();
  await m.state.setState({ paused: false });
  return m;
}
function fakePlatform(platforms, behaviour) {
  const calls = [];
  platforms.platforms.fake = { name: "fake", mode: "test", enabled: () => true, unavailableReason: "", async post(item) { calls.push(item.id); return behaviour(calls.length); } };
  return calls;
}
const past = () => new Date(Date.now() - 60_000).toISOString();
const newItem = (queue, extra = {}) => queue.queue.add({ title: "t", caption: "A caption that is long enough.", hashtags: [], platforms: ["fake"], approved: true, ...extra });

test("a rejected, already-scheduled post is never published", { skip }, async () => {
  const { scheduler, queue, platforms, store } = await mods();
  const calls = fakePlatform(platforms, () => ({ ok: true }));
  const item = await newItem(queue);
  await scheduler.scheduleItem(item, "fake", past());
  await scheduler.rejectItem(item.id);
  await scheduler.schedulerTick();
  assert.equal(calls.includes(item.id), false);
  assert.equal((await store.query("select status from nova_publish_jobs where item_id=$1", [item.id])).rows[0].status, "cancelled");
});

test("a failing platform stops after 3 attempts instead of retrying forever", { skip }, async () => {
  const { scheduler, queue, platforms, store } = await mods();
  const calls = fakePlatform(platforms, () => ({ ok: false, note: "boom" }));
  const item = await newItem(queue);
  await scheduler.scheduleItem(item, "fake", past());
  for (let i = 0; i < 4; i++) {
    await store.query("update nova_publish_jobs set scheduled_at=now()-interval '1 minute' where item_id=$1 and status='scheduled'", [item.id]);
    await scheduler.schedulerTick();
  }
  const job = (await store.query("select status,attempts from nova_publish_jobs where item_id=$1", [item.id])).rows[0];
  assert.equal(job.status, "failed"); assert.equal(job.attempts, 3);
  assert.equal(calls.filter((id) => id === item.id).length, 3);
  assert.equal((await queue.queue.get(item.id)).status, "failed");
});

test("an uncertain outcome goes to needs_review and is not retried (no duplicate posts)", { skip }, async () => {
  const { scheduler, queue, platforms, store } = await mods();
  const calls = fakePlatform(platforms, () => ({ ok: false, uncertain: true, note: "timeout" }));
  const item = await newItem(queue);
  await scheduler.scheduleItem(item, "fake", past());
  await scheduler.schedulerTick(); await scheduler.schedulerTick();
  assert.equal(calls.filter((id) => id === item.id).length, 1);
  assert.equal((await store.query("select status from nova_publish_jobs where item_id=$1", [item.id])).rows[0].status, "needs_review");
  assert.equal((await queue.queue.get(item.id)).status, "needs_review");
});

test("approving two posts does not stack them on the same minute; approving a posted item changes nothing", { skip }, async () => {
  const { scheduler, queue, platforms, store } = await mods();
  fakePlatform(platforms, () => ({ ok: true }));
  await scheduler.setScheduleSettings({ platforms: { fake: { enabled: true, days: [1, 2, 3, 4, 5, 6, 7], times: ["09:00", "18:30"] } } });
  try {
    const a = await newItem(queue, { approved: false }); const b = await newItem(queue, { approved: false });
    await scheduler.approveAndSchedule(a); await scheduler.approveAndSchedule(b);
    const rows = (await store.query("select scheduled_at from nova_publish_jobs where item_id = any($1::text[])", [[a.id, b.id]])).rows;
    assert.equal(rows.length, 2); assert.notEqual(+rows[0].scheduled_at, +rows[1].scheduled_at);
    const posted = await newItem(queue, { status: "posted" });
    assert.deepEqual(await scheduler.approveAndSchedule(posted), []);
    assert.equal((await queue.queue.get(posted.id)).status, "posted");
  } finally {
    await scheduler.setScheduleSettings({ platforms: { fake: { enabled: false, days: [], times: [] } } });
  }
});

test("the daily AI-image quota is atomic and never exceeds its limit", { skip }, async () => {
  const { media } = await mods();
  const day = `test-${randomUUID()}`;
  assert.equal(await media.reserveDailyImage(1, day), true);
  assert.equal(await media.reserveDailyImage(1, day), false);
  assert.equal(await media.reserveDailyImage(0, day), false);
  const results = await Promise.all(Array.from({ length: 6 }, () => media.reserveDailyImage(2, `${day}-b`)));
  assert.equal(results.filter(Boolean).length, 2);
});

test("concurrent log writes are not lost", { skip }, async () => {
  const { log } = await mods();
  const marker = `t_${randomUUID()}`;
  await Promise.all(Array.from({ length: 25 }, (_, i) => log.logEvent(marker, { i })));
  assert.equal((await log.readLog()).filter((e) => e.type === marker).length, 25);
});

test("re-importing the same ChatGPT export does not duplicate it, and system messages are dropped", { skip }, async () => {
  const { conv, store } = await mods();
  const id = `conv-${randomUUID()}`;
  const payload = { source: "chatgpt", conversation_id: id, title: "Trip", current_node: "n3", mapping: {
    n0: { id: "n0", parent: null, message: { author: { role: "system" }, create_time: 1, content: { parts: ["hidden system prompt"] } } },
    n1: { id: "n1", parent: "n0", message: { author: { role: "user" }, create_time: 2, content: { parts: ["Where to?"] } } },
    n3: { id: "n3", parent: "n1", message: { author: { role: "assistant" }, create_time: 3, content: { parts: ["Lisbon."] } } },
  } };
  const first = await conv.importConversation(payload);
  const second = await conv.importConversation(payload);
  assert.equal(first.conversation.id, second.conversation.id);
  const rows = (await store.query("select role from nova_messages where conversation_id=$1 order by id", [first.conversation.id])).rows;
  assert.deepEqual(rows.map((r) => r.role), ["user", "assistant"]);
});

test("comment autopilot (draft mode): escalates sensitive comments without an AI call, drafts friendly ones, ignores old and Page-authored comments, never repeats", { skip }, async () => {
  const { store, auto } = await mods();
  const tag = randomUUID().slice(0, 8);
  const ins = (id, msg, from, ageHours) => store.query(
    `insert into nova_facebook_comments(comment_id,post_id,message,from_id,from_name,created_time,can_reply) values($1,$2,$3,$4,$5, now() - ($6::int * interval '1 hour'), true)`,
    [`${tag}-${id}`, `${tag}-post`, msg, from, from === "PAGE1" ? "NOVA Media" : "Visitor", ageHours]);
  await ins("friendly", "Love this page, great work!", "u1", 1);
  await ins("refund", "I want a refund right now", "u2", 1);
  await ins("old", "Nice post from last week", "u3", 100);
  await ins("page", "Thanks everyone!", "PAGE1", 1);
  const realFetch = globalThis.fetch; let aiCalls = 0;
  process.env.AI_PROVIDER = "gemini"; process.env.GEMINI_API_KEY = "k"; process.env.GEMINI_MODEL = "m";
  globalThis.fetch = async () => { aiCalls++; return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ risk: "low", category: "praise", needs_human: false, answerable: false, reason: "friendly", reply: "Thank you, that means a lot!" }) }] } }] }) }; };
  try {
    await auto.setAutopilotSettings({ mode: "draft", maxPerRun: 10 });
    await auto.runCommentAutopilot();
    const rows = Object.fromEntries((await store.query("select comment_id,status from nova_comment_automation where comment_id like $1", [`${tag}-%`])).rows.map((r) => [r.comment_id.slice(tag.length + 1), r.status]));
    assert.equal(rows.friendly, "drafted"); assert.equal(rows.refund, "needs_human");
    assert.equal(rows.old, undefined); assert.equal(rows.page, undefined);
    assert.equal(aiCalls >= 1, true);
    const before = aiCalls;
    await auto.runCommentAutopilot();
    assert.equal(aiCalls, before, "already-handled comments are never processed again");
  } finally { globalThis.fetch = realFetch; await auto.setAutopilotSettings({ mode: "off" }); }
});
