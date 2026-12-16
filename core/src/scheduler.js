import { DateTime } from "luxon";
import { query, withTransaction, load, save } from "./store.js";
import { queue } from "./queue.js";
import { generateIdea, generatePostImage } from "./brain.js";
import { saveMedia } from "./media.js";
import { getState } from "./state.js";
import { logEvent } from "./log.js";
import { platforms } from "./platforms/index.js";

const DEFAULTS = {
  timezone: "Africa/Nairobi",
  platforms: Object.fromEntries(
    Object.keys(platforms).map((name) => [name, { enabled: false, days: [1,2,3,4,5,6,7], times: ["18:30"] }])
  ),
};

let ticking = false;
let timer;

export async function getScheduleSettings() {
  const saved = await load("schedule_settings", DEFAULTS);
  const merged = { ...DEFAULTS, ...saved, platforms: { ...DEFAULTS.platforms, ...(saved.platforms || {}) } };
  for (const [name, adapter] of Object.entries(platforms)) {
    merged.platforms[name] = { ...DEFAULTS.platforms[name], ...(merged.platforms[name] || {}) };
    if (!adapter.enabled()) merged.platforms[name].enabled = false;
  }
  return merged;
}

export async function setScheduleSettings(input = {}) {
  const current = await getScheduleSettings();
  const timezone = typeof input.timezone === "string" ? input.timezone : current.timezone;
  if (!DateTime.now().setZone(timezone).isValid) throw new Error("Invalid IANA timezone");
  const next = { timezone, platforms: { ...current.platforms } };
  for (const name of Object.keys(platforms)) {
    const p = input.platforms?.[name];
    if (!p) continue;
    if (p.enabled && !platforms[name].enabled()) throw new Error(`${name} is not connected; connect it before enabling its schedule`);
    const days = [...new Set((Array.isArray(p.days) ? p.days : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
    const times = [...new Set((Array.isArray(p.times) ? p.times : []).map(String))].filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).sort();
    if (p.enabled && (!days.length || !times.length)) throw new Error(`${name} needs at least one weekday and one valid time`);
    next.platforms[name] = { enabled: !!p.enabled, days, times };
  }
  await save("schedule_settings", next);
  await logEvent("schedule_settings_updated", { timezone, platforms: next.platforms });
  return next;
}

async function ensureSchema() {
  await query(`
    create table if not exists nova_schedule_slots (
      slot_key text primary key,
      platform text not null,
      local_date date not null,
      local_time text not null,
      status text not null default 'pending',
      item_id text,
      attempts integer not null default 0,
      updated_at timestamptz not null default now()
    )
  `);
  await query(`
    create table if not exists nova_publish_jobs (
      id bigserial primary key,
      item_id text not null,
      platform text not null,
      scheduled_at timestamptz not null,
      status text not null default 'scheduled',
      attempts integer not null default 0,
      result jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique(item_id, platform)
    )
  `);
  await query("create index if not exists nova_publish_due_idx on nova_publish_jobs(status, scheduled_at)");
}

export async function ensureSchedulerSchema() { await ensureSchema(); }

function nextLocalDate(zone) {
  return DateTime.now().setZone(zone).plus({ days: 1 }).startOf("day");
}

async function prepareTomorrow() {
  const state = await getState();
  // Pause stops external publishing, not preparation of tomorrow's content buffer.
  const settings = await getScheduleSettings();
  const tomorrow = nextLocalDate(settings.timezone);
  const weekday = tomorrow.weekday;
  for (const [platform, config] of Object.entries(settings.platforms)) {
    if (!config.enabled || !platforms[platform]?.enabled() || !config.days.includes(weekday)) continue;
    for (const time of config.times) {
      const slotKey = `${platform}:${tomorrow.toISODate()}:${time}`;
      const claimed = await query(
        `insert into nova_schedule_slots(slot_key, platform, local_date, local_time, status)
         values($1,$2,$3,$4,'generating')
         on conflict(slot_key) do update set status='generating',updated_at=now()
         where (nova_schedule_slots.status='failed' and nova_schedule_slots.item_id is null and nova_schedule_slots.updated_at < now()-interval '15 minutes')
            or (nova_schedule_slots.status='generating' and nova_schedule_slots.updated_at < now()-interval '15 minutes')
         returning slot_key`,
        [slotKey, platform, tomorrow.toISODate(), time]
      );
      if (!claimed.rowCount) continue;
      try {
        const idea = await generateIdea(`Create a platform-appropriate ${platform} post for ${tomorrow.toISODate()} at ${time}. Keep NOVA's first-person identity present naturally. Balance self-promotion with genuinely useful content; avoid repeating generic content. Topic: current relevant engaging content.`);
        const item = await queue.add({
          ...idea,
          platforms: [platform],
          status: state.autoApprove ? "scheduled" : "pending",
          approved: !!state.autoApprove,
          generatedBy: "autonomous_scheduler",
          scheduledFor: tomorrow.set({ hour: Number(time.slice(0,2)), minute: Number(time.slice(3,5)), second: 0, millisecond: 0 }).toUTC().toISO(),
          scheduleSlot: slotKey,
        });
        if (platform === "facebook" && process.env.GEMINI_IMAGE_ENABLED === "true") {
          try {
            const generated = await generatePostImage(idea.imagePrompt);
            const asset = await saveMedia(item.id, { ...generated, altText: idea.title });
            await queue.update(item.id, { media: { type: "image", mimeType: asset.mimeType, altText: asset.altText } });
            await logEvent("post_image_generated", { itemId: item.id, mimeType: asset.mimeType, bytes: asset.size });
          } catch (imageError) {
            await logEvent("post_image_generation_failed", { itemId: item.id, error: imageError.message });
          }
        }
        await query(
          "update nova_schedule_slots set status=$2,item_id=$3,updated_at=now() where slot_key=$1",
          [slotKey, state.autoApprove ? "scheduled" : "awaiting_approval", item.id]
        );
        if (state.autoApprove) await scheduleItem(item, platform, item.scheduledFor);
        await logEvent("autonomous_content_prepared", { id: item.id, platform, slotKey, autoApproved: !!state.autoApprove });
      } catch (error) {
        await query(
          "update nova_schedule_slots set status=case when item_id is null then 'failed' else 'needs_review' end,attempts=attempts+1,updated_at=now() where slot_key=$1",
          [slotKey]
        );
        await logEvent("autonomous_generation_failed", { platform, slotKey, error: error.message });
      }
    }
  }
}

export async function scheduleItem(item, platform, scheduledAt) {
  await ensureSchema();
  const adapter = platforms[platform];
  if (!adapter || !adapter.enabled()) throw new Error(`${platform} is not connected and cannot be scheduled`);
  const result = await query(
    `insert into nova_publish_jobs(item_id,platform,scheduled_at,status)
     values($1,$2,$3,'scheduled')
     on conflict(item_id,platform) do update
       set scheduled_at=excluded.scheduled_at,
           status=case when nova_publish_jobs.status in ('failed','cancelled') then 'scheduled' else nova_publish_jobs.status end,
           updated_at=now()
     returning *`,
    [item.id, platform, scheduledAt]
  );
  await logEvent("post_scheduled", { id: item.id, platform, scheduledAt });
  return result.rows[0];
}

export async function approveAndSchedule(item) {
  const settings = await getScheduleSettings();
  const jobs = [];
  for (const platform of item.platforms || []) {
    const config = settings.platforms[platform];
    if (!config?.enabled || !config.times?.length) {
      jobs.push({ platform, scheduled: false, note: "No active schedule configured" });
      continue;
    }
    if (!platforms[platform]?.enabled()) {
      jobs.push({ platform, scheduled: false, note: "Platform is not connected" });
      continue;
    }
    const now = DateTime.now().setZone(settings.timezone);
    let target = null;
    for (let offset = 0; offset < 15 && !target; offset++) {
      const day = now.plus({ days: offset });
      if (!config.days.includes(day.weekday)) continue;
      for (const time of config.times) {
        const candidate = day.set({ hour: Number(time.slice(0,2)), minute: Number(time.slice(3,5)), second: 0, millisecond: 0 });
        if (candidate > now) { target = candidate; break; }
      }
    }
    if (target) jobs.push(await scheduleItem(item, platform, target.toUTC().toISO()));
    else jobs.push({ platform, scheduled: false, note: "No available slot in the next 15 days" });
  }
  const hasScheduled = jobs.some((job) => job && (job.status === "scheduled" || (!job.status && job.scheduled_at)));
  await queue.update(item.id, {
    status: hasScheduled ? "scheduled" : "approved_waiting_schedule",
    approved: true,
    scheduling: jobs,
  });
  if (item.scheduleSlot) {
    await query("update nova_schedule_slots set status=$2,updated_at=now() where slot_key=$1", [item.scheduleSlot, hasScheduled ? "scheduled" : "approved_waiting_schedule"]);
  }
  return jobs;
}

async function publishDue() {
  const state = await getState();
  if (state.paused) return;
  // A process can die after the platform accepted a post but before NOVA stored the response.
  // Mark stale in-flight jobs for review instead of blindly retrying and risking duplicates.
  const stale = await query("update nova_publish_jobs set status='needs_review',result=jsonb_build_object('ok',false,'uncertain',true,'note','Worker stopped during publish; verify the platform before retrying'),updated_at=now() where status='processing' and updated_at < now()-interval '5 minutes' returning item_id,platform");
  for (const row of stale.rows) {
    const item = await queue.get(row.item_id);
    if (item) await queue.update(item.id, { status: "needs_review", reviewNote: `Verify ${row.platform} before retrying; publish outcome is uncertain.` });
  }
  const due = await withTransaction(async (client) => {
    const selected = await client.query(
      `select id,item_id,platform,scheduled_at from nova_publish_jobs
       where status='scheduled' and scheduled_at <= now()
       order by scheduled_at for update skip locked limit 10`
    );
    for (const job of selected.rows) {
      await client.query("update nova_publish_jobs set status='processing',attempts=attempts+1,updated_at=now() where id=$1", [job.id]);
    }
    return selected.rows;
  });
  for (const job of due) {
    // Re-check the kill switch immediately before each external side effect.
    if ((await getState()).paused) {
      await query("update nova_publish_jobs set status='scheduled',updated_at=now() where id=$1 and status='processing'", [job.id]);
      continue;
    }
    const item = await queue.get(job.item_id);
    const adapter = platforms[job.platform];
    let result;
    try {
      if (!item) result = { ok: false, note: "Queue item no longer exists" };
      else if (!adapter || !adapter.enabled()) result = { ok: false, note: `${job.platform} adapter is not configured or available` };
      else result = await adapter.post(item);
    } catch (error) {
      result = { ok: false, note: error.message, retryable: false, uncertain: true };
    }
    const status = result.ok ? "posted" : result.uncertain ? "needs_review" : (job.attempts + 1 >= 3 ? "failed" : "scheduled");
    await query(
      "update nova_publish_jobs set status=$2,result=$3,scheduled_at=case when $2='scheduled' then now()+interval '15 minutes' else scheduled_at end,updated_at=now() where id=$1",
      [job.id, status, JSON.stringify(result)]
    );
    if (item) {
      const results = { ...(item.results || {}), [job.platform]: result };
      const allDone = (item.platforms || []).every((p) => results[p]?.ok || (p === job.platform && status === "failed"));
      const itemStatus = status === "needs_review" ? "needs_review" : allDone ? ((item.platforms || []).every((p) => results[p]?.ok) ? "posted" : "failed") : "scheduled";
      await queue.update(item.id, { results, status: itemStatus });
    }
    await logEvent("scheduled_post_attempt", { itemId: job.item_id, platform: job.platform, result, attempt: job.attempts + 1 });
  }
}

export async function schedulerTick() {
  if (ticking) return;
  ticking = true;
  try {
    await ensureSchema();
    await prepareTomorrow();
    await publishDue();
  } catch (error) {
    console.error("NOVA scheduler error:", error);
    await logEvent("scheduler_error", { error: error.message });
  } finally {
    ticking = false;
  }
}

export function startScheduler() {
  if (timer) return;
  schedulerTick();
  timer = setInterval(schedulerTick, 60_000);
}
