import { query, load, save } from "./store.js";
import { getState } from "./state.js";
import { logEvent } from "./log.js";
import { chatWithHistory } from "./brain.js";
import { buildIdeaContext } from "./content-context.js";
import { getFacebookCommentThread, replyToFacebookComment } from "./facebook-comments.js";
import { DEFAULT_SETTINGS, normalizeSettings, assessComment, buildDecisionPrompt, parseDecision, validateAutoReply, decideAction } from "./comment-policy.js";

let schemaReady;
let running = false;
const ATTENTION = ["drafted", "needs_human", "needs_review", "failed"];
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export function ensureAutopilotSchema() {
  if (!schemaReady) {
    schemaReady = query(`create table if not exists nova_comment_automation (
      comment_id text primary key,
      status text not null,
      risk text,
      category text,
      reason text,
      draft text,
      reply_id text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`).catch((error) => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

export async function getAutopilotSettings() {
  return normalizeSettings({}, (await load("comment_autopilot", null)) || DEFAULT_SETTINGS);
}

export async function setAutopilotSettings(input = {}) {
  const next = normalizeSettings(input, await getAutopilotSettings());
  await save("comment_autopilot", next);
  await logEvent("comment_autopilot_settings_changed", { mode: next.mode, maxPerRun: next.maxPerRun, maxPerDay: next.maxPerDay });
  return next;
}

async function setStatus(commentId, status, fields = {}) {
  await query(
    `update nova_comment_automation set status=$2, risk=coalesce($3,risk), category=coalesce($4,category), reason=coalesce($5,reason),
       draft=coalesce($6,draft), reply_id=coalesce($7,reply_id), updated_at=now() where comment_id=$1`,
    [commentId, status, fields.risk ?? null, fields.category ?? null, fields.reason ?? null, fields.draft ?? null, fields.replyId ?? null]
  );
}

async function processOne(c, settings, facts, summary) {
  const assessment = assessComment(c.message);
  let decision = null;
  let validation = { ok: false, reason: "no draft" };
  if (assessment.ok) { // the AI is only consulted once the deterministic rules pass
    const thread = await getFacebookCommentThread(c.comment_id);
    const prompt = buildDecisionPrompt({ thread: thread?.thread || [{ from_name: c.from_name, message: c.message }], facts, pageId: process.env.FB_PAGE_ID });
    decision = parseDecision(await chatWithHistory([{ role: "user", content: prompt.user }], { system: prompt.system }));
    if (decision) validation = validateAutoReply(decision.reply, settings.signature);
  }
  const sentToday = (await query("select count(*)::int as n from nova_comment_automation where status='auto_sent' and updated_at > now() - interval '24 hours'")).rows[0].n;
  const sentInThread = (await query(
    `select count(*)::int as n from nova_comment_automation a join nova_facebook_comments x on x.comment_id=a.comment_id
      where a.status='auto_sent' and a.updated_at > now() - interval '24 hours'
        and coalesce(x.parent_comment_id, x.comment_id) = (select coalesce(parent_comment_id, comment_id) from nova_facebook_comments where comment_id=$1)`, [c.comment_id])).rows[0].n;
  const verdict = decideAction({ settings, assessment, decision, validation, sentToday, sentInThread });
  const meta = { risk: decision?.risk, category: decision?.category, reason: verdict.reason, draft: validation.ok ? validation.text : decision?.reply || undefined };

  if (verdict.action === "skip") { await setStatus(c.comment_id, "skipped", meta); summary.skipped++; return; }
  if (verdict.action === "needs_human") { await setStatus(c.comment_id, "needs_human", meta); summary.escalated++; await logEvent("comment_escalated", { commentId: c.comment_id, reason: verdict.reason }); return; }
  if (verdict.action === "draft") { await setStatus(c.comment_id, "drafted", meta); summary.drafted++; return; }

  // auto_send. The row is already claimed ('processing'), so this comment can never be answered twice.
  try {
    const sent = await replyToFacebookComment(c.comment_id, validation.text);
    await setStatus(c.comment_id, "auto_sent", { ...meta, replyId: sent.id });
    summary.autoSent++;
    await logEvent("comment_auto_reply_sent", { commentId: c.comment_id, replyId: sent.id });
  } catch (error) {
    // Uncertain outcomes are never retried automatically: the reply might already be live.
    await setStatus(c.comment_id, error.uncertain ? "needs_review" : "failed", { ...meta, reason: error.message });
    error.uncertain ? summary.escalated++ : summary.failed++;
    await logEvent("comment_auto_reply_failed", { commentId: c.comment_id, uncertain: !!error.uncertain, error: error.message });
  }
}

export async function runCommentAutopilot() {
  const settings = await getAutopilotSettings();
  if (settings.mode === "off") return { skipped: "off" };
  if ((await getState()).paused) return { skipped: "paused" };
  const pageId = process.env.FB_PAGE_ID;
  if (!pageId) return { skipped: "Facebook is not configured" };
  if (running) return { skipped: "already running" };
  running = true;
  const summary = { considered: 0, autoSent: 0, drafted: 0, escalated: 0, skipped: 0, failed: 0 };
  try {
    await ensureAutopilotSchema();
    const facts = (await buildIdeaContext()).facts;
    // Only recent comments: importing history must never trigger a flood of replies to old threads.
    const candidates = (await query(
      `select c.comment_id, c.message, c.from_name from nova_facebook_comments c
        where c.can_reply
          and coalesce(c.from_id,'') <> $1 and coalesce(c.from_name,'') <> 'NOVA Media'
          and c.created_time > now() - ($2::int * interval '1 hour')
          and not exists (select 1 from nova_comment_automation a where a.comment_id=c.comment_id or a.reply_id=c.comment_id)
          and not exists (select 1 from nova_facebook_comments r where r.parent_comment_id=c.comment_id and (coalesce(r.from_id,'')=$1 or coalesce(r.from_name,'')='NOVA Media'))
        order by c.created_time asc limit $3`,
      [pageId, settings.maxAgeHours, settings.maxPerRun * 3]
    )).rows;
    for (const c of candidates) {
      if (summary.considered >= settings.maxPerRun) break;
      if ((await getState()).paused) break; // kill switch is re-checked between comments
      const claimed = await query("insert into nova_comment_automation(comment_id,status) values($1,'processing') on conflict(comment_id) do nothing returning comment_id", [c.comment_id]);
      if (!claimed.rowCount) continue;
      summary.considered++;
      try { await processOne(c, settings, facts, summary); }
      catch (error) {
        await setStatus(c.comment_id, "failed", { reason: error.message });
        summary.failed++;
        await logEvent("comment_autopilot_error", { commentId: c.comment_id, error: error.message });
      }
    }
  } finally { running = false; }
  if (summary.considered) await logEvent("comment_autopilot_run", summary);
  return summary;
}

export async function getAutopilotOverview() {
  await ensureAutopilotSchema();
  const counts = await query("select status, count(*)::int as n from nova_comment_automation where updated_at > now() - interval '7 days' group by status");
  return {
    settings: await getAutopilotSettings(),
    paused: !!(await getState()).paused,
    counts: Object.fromEntries(counts.rows.map((r) => [r.status, r.n])),
    note: "Runs after each automatic sync (every 5 minutes) while the service is awake. Render's free tier sleeps when idle, so nothing runs while it is asleep.",
  };
}

export async function listAutomation({ statuses = ATTENTION } = {}) {
  await ensureAutopilotSchema();
  const r = await query(
    `select a.comment_id, a.status, a.risk, a.category, a.reason, a.draft, a.reply_id, a.updated_at, c.message, c.from_name, c.post_id, c.created_time
       from nova_comment_automation a join nova_facebook_comments c on c.comment_id=a.comment_id
      where a.status = any($1::text[]) order by a.updated_at desc limit 100`, [statuses]);
  return r.rows;
}

/** A human approved this reply (optionally edited). Claimed atomically so it cannot be sent twice. */
export async function approveAutomation(commentId, message) {
  await ensureAutopilotSchema();
  const id = String(commentId);
  const existing = (await query("select draft from nova_comment_automation where comment_id=$1", [id])).rows[0];
  if (!existing) throw httpError(404, "No automation record for this comment.");
  const text = String(message ?? existing.draft ?? "").trim();
  if (!text) throw httpError(400, "There is no reply text to send.");
  const claim = await query("update nova_comment_automation set status='sending', updated_at=now() where comment_id=$1 and status in ('drafted','needs_human','failed') returning comment_id", [id]);
  if (!claim.rowCount) throw httpError(409, "This item cannot be sent (already handled, or its outcome needs checking on Facebook first).");
  try {
    const sent = await replyToFacebookComment(commentId, text);
    await setStatus(commentId, "sent_manual", { replyId: sent.id });
    await logEvent("comment_reply_approved_and_sent", { commentId, replyId: sent.id });
    return { ok: true, id: sent.id };
  } catch (error) {
    await setStatus(commentId, error.uncertain ? "needs_review" : "failed", { reason: error.message });
    throw error;
  }
}

export async function dismissAutomation(commentId) {
  await ensureAutopilotSchema();
  const r = await query("update nova_comment_automation set status='skipped', updated_at=now() where comment_id=$1 and status in ('drafted','needs_human','failed','needs_review') returning comment_id", [String(commentId)]);
  if (!r.rowCount) throw httpError(404, "Nothing to dismiss for this comment.");
  await logEvent("comment_automation_dismissed", { commentId });
  return { ok: true };
}
