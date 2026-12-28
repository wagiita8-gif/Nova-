import { randomUUID } from "node:crypto";

// Member-owned preferences and draft queue. No owner/global publishing adapters are used here.
export function createMemberWorkspace({ db, media }) {
  let ready;
  const ensure = () => (ready ||= db.query(
    "create table if not exists nova_member_preferences (user_id text primary key references nova_users(id) on delete cascade, auto_approve boolean not null default true, updated_at timestamptz not null default now())"
  ).catch((error) => { ready = null; throw error; }));

  let queueReady;
  const ensureQueue = () => (queueReady ||= db.query(
    "create table if not exists nova_member_queue_items (id text primary key, user_id text not null references nova_users(id) on delete cascade, payload jsonb not null, status text not null default 'needs_approval', approved boolean not null default false, scheduled_for timestamptz, publish_result jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now())"
  ).then(() => db.query("alter table nova_member_queue_items add column if not exists publish_result jsonb")).then(() => db.query("create table if not exists nova_member_video_uploads (upload_id text primary key, user_id text not null references nova_users(id) on delete cascade, created_at timestamptz not null default now())")).then(() => db.query("create index if not exists nova_member_queue_owner_created_idx on nova_member_queue_items(user_id, created_at desc)")).catch((error) => { queueReady = null; throw error; }));

  async function get(userId) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensure();
    await db.query("insert into nova_member_preferences(user_id) values($1) on conflict(user_id) do nothing", [userId]);
    const row = (await db.query("select auto_approve, updated_at from nova_member_preferences where user_id=$1", [userId])).rows[0];
    return { autoApprove: row.auto_approve, updatedAt: row.updated_at };
  }

  async function update(userId, input = {}) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    if (typeof input.autoApprove !== "boolean") throw Object.assign(new Error("autoApprove must be true or false."), { statusCode: 400 });
    await ensure();
    const row = (await db.query(
      "insert into nova_member_preferences(user_id, auto_approve) values($1,$2) on conflict(user_id) do update set auto_approve=excluded.auto_approve, updated_at=now() returning auto_approve, updated_at",
      [userId, input.autoApprove]
    )).rows[0];
    return { autoApprove: row.auto_approve, updatedAt: row.updated_at };
  }

  async function listQueue(userId) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensureQueue();
    return (await db.query(
      "select id, payload, status, approved, scheduled_for, publish_result, created_at, updated_at from nova_member_queue_items where user_id=$1 order by created_at desc limit 200",
      [userId]
    )).rows;
  }

  async function uploadVideo(userId, file) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    if (!media?.saveVideoUpload || !Buffer.isBuffer(file?.data)) throw Object.assign(new Error("A video upload is required."), { statusCode: 400 });
    await ensureQueue();
    const asset = await media.saveVideoUpload(file);
    await db.query("insert into nova_member_video_uploads(upload_id,user_id) values($1,$2)", [asset.uploadId, userId]);
    return asset;
  }

  async function createQueueItem(userId, input = {}) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    const title = String(input.title || "").trim().slice(0, 180);
    const caption = String(input.caption || input.body || "").trim().slice(0, 5000);
    const allowed = new Set(["facebook", "instagram", "tiktok", "youtube"]);
    const selected = [...new Set((Array.isArray(input.platforms) ? input.platforms : []).filter((p) => allowed.has(p)))];
    if (!title || !caption || !selected.length) {
      throw Object.assign(new Error("A title, caption and at least one supported platform are required."), { statusCode: 400 });
    }
    if (selected.includes("tiktok") && !input.videoUploadId) {
      throw Object.assign(new Error("TikTok drafts need an attached MP4 or MOV video. Remove TikTok from the platform selection to save a text-only draft."), { statusCode: 400 });
    }
    let scheduledFor = null;
    if (input.scheduledFor) {
      const date = new Date(input.scheduledFor);
      if (Number.isNaN(date.getTime())) throw Object.assign(new Error("scheduledFor must be a valid date."), { statusCode: 400 });
      throw Object.assign(new Error("Automatic member scheduling is not enabled yet. Save this as a draft instead."), { statusCode: 400 });
    }
    const preferences = await get(userId);
    const approved = preferences.autoApprove;
    const id = randomUUID();
    const payload = { title, caption, platforms: selected };
    await ensureQueue();
    if (input.videoUploadId) {
      const owned = (await db.query("select upload_id from nova_member_video_uploads where upload_id=$1 and user_id=$2", [input.videoUploadId, userId])).rowCount > 0;
      if (!owned || !await media?.hasVideoUpload?.(input.videoUploadId)) throw Object.assign(new Error("That video upload is missing, expired, or belongs to another workspace."), { statusCode: 404 });
      if (!selected.includes("tiktok")) throw Object.assign(new Error("Member video uploads currently support TikTok publishing only."), { statusCode: 400 });
      const attached = await media.consumeVideoUpload(input.videoUploadId, id);
      await db.query("delete from nova_member_video_uploads where upload_id=$1 and user_id=$2", [input.videoUploadId, userId]);
      payload.media = { type: "video", filename: attached.filename, mimeType: attached.mimeType, size: attached.size };
    }
    return (await db.query(
      "insert into nova_member_queue_items(id,user_id,payload,status,approved,scheduled_for) values($1,$2,$3,$4,$5,$6) returning id,payload,status,approved,scheduled_for,publish_result,created_at,updated_at",
      [id, userId, JSON.stringify(payload), approved ? "approved" : "needs_approval", approved, scheduledFor]
    )).rows[0];
  }

  async function getQueueItem(userId, id) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensureQueue();
    return (await db.query("select id,payload,status,approved,scheduled_for,publish_result,created_at,updated_at from nova_member_queue_items where id=$1 and user_id=$2", [id, userId])).rows[0] || null;
  }

  async function claimPublish(userId, id) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensureQueue();
    const claimed = await db.query("update nova_member_queue_items set status='publishing',updated_at=now() where id=$1 and user_id=$2 and approved=true and status='approved' and payload->'platforms' ? 'tiktok' returning id,payload,status,approved,scheduled_for,publish_result,created_at,updated_at", [id, userId]);
    if (!claimed.rowCount) throw Object.assign(new Error("This TikTok draft is not approved, is already processing, or does not belong to your workspace."), { statusCode: 409 });
    return claimed.rows[0];
  }

  async function recordPublishResult(userId, id, result) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensureQueue();
    const status = result?.status === "SEND_TO_USER_INBOX" ? "uploaded_to_inbox" : result?.ok ? "published" : result?.uncertain ? "processing" : "failed";
    const updated = await db.query("update nova_member_queue_items set status=$3,publish_result=$4,updated_at=now() where id=$1 and user_id=$2 and approved=true and status='publishing' returning id,payload,status,approved,scheduled_for,publish_result,created_at,updated_at", [id, userId, status, JSON.stringify(result || {})]);
    if (!updated.rowCount) throw Object.assign(new Error("Approved draft not found in your workspace."), { statusCode: 404 });
    return updated.rows[0];
  }

  async function refreshPublishResult(userId, id, result) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensureQueue();
    const status = result?.status === "SEND_TO_USER_INBOX" ? "uploaded_to_inbox" : result?.status === "PUBLISH_COMPLETE" ? "published" : result?.permanent ? "failed" : "processing";
    const updated = await db.query("update nova_member_queue_items set status=$3,publish_result=$4,updated_at=now() where id=$1 and user_id=$2 and status in ('processing','uploaded_to_inbox','published','failed') and publish_result->>'publishId'=$5 returning id,payload,status,approved,scheduled_for,publish_result,created_at,updated_at", [id, userId, status, JSON.stringify(result || {}), String(result?.publishId || "")]);
    if (!updated.rowCount) throw Object.assign(new Error("TikTok publishing record not found in your workspace."), { statusCode: 404 });
    return updated.rows[0];
  }

  async function approveQueueItem(userId, id) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensureQueue();
    const result = await db.query(
      "update nova_member_queue_items set approved=true,status='approved',updated_at=now() where id=$1 and user_id=$2 and status='needs_approval' returning id,payload,status,approved,scheduled_for,created_at,updated_at",
      [id, userId]
    );
    if (!result.rowCount) throw Object.assign(new Error("Pending queue item not found in your workspace."), { statusCode: 404 });
    return result.rows[0];
  }

  return { get, update, listQueue, uploadVideo, createQueueItem, getQueueItem, claimPublish, recordPublishResult, refreshPublishResult, approveQueueItem };
}
