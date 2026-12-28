import test from "node:test";
import assert from "node:assert/strict";
import { createMemberWorkspace } from "../src/member-workspace.js";

function fakeDb() {
  const preferences = new Map();
  const queue = new Map();
  const uploads = new Map();
  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (normalized.startsWith("create table") || normalized.startsWith("create index") || normalized.startsWith("alter table")) return { rowCount: 0, rows: [] };
      if (normalized.startsWith("insert into nova_member_preferences(user_id)")) {
        if (!preferences.has(params[0])) preferences.set(params[0], { auto_approve: true, updated_at: "initial" });
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith("select auto_approve")) {
        const row = preferences.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (normalized.startsWith("insert into nova_member_preferences(user_id, auto_approve)")) {
        const row = { auto_approve: params[1], updated_at: "updated" };
        preferences.set(params[0], row);
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.startsWith("insert into nova_member_video_uploads")) {
        uploads.set(params[0], params[1]);
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith("select upload_id from nova_member_video_uploads")) {
        const owner = uploads.get(params[0]);
        return { rowCount: owner === params[1] ? 1 : 0, rows: owner === params[1] ? [{ upload_id: params[0] }] : [] };
      }
      if (normalized.startsWith("delete from nova_member_video_uploads")) {
        const owner = uploads.get(params[0]);
        if (owner !== params[1]) return { rowCount: 0, rows: [] };
        uploads.delete(params[0]);
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith("select id, payload")) {
        const rows = [...queue.values()].filter((row) => row.user_id === params[0]);
        return { rowCount: rows.length, rows };
      }
      if (normalized.startsWith("select id,payload")) {
        const row = queue.get(params[0]);
        return { rowCount: row && row.user_id === params[1] ? 1 : 0, rows: row && row.user_id === params[1] ? [row] : [] };
      }
      if (normalized.startsWith("insert into nova_member_queue_items")) {
        const row = { id: params[0], user_id: params[1], payload: JSON.parse(params[2]), status: params[3], approved: params[4], scheduled_for: params[5], publish_result: null };
        queue.set(row.id, row);
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.startsWith("update nova_member_queue_items")) {
        const row = queue.get(params[0]);
        if (!row || row.user_id !== params[1]) return { rowCount: 0, rows: [] };
        if (normalized.includes("status='needs_approval'")) {
          if (row.status !== "needs_approval") return { rowCount: 0, rows: [] };
          Object.assign(row, { approved: true, status: "approved" });
        } else if (normalized.includes("status='approved'")) {
          if (row.status !== "approved" || !row.approved || !row.payload.platforms.includes("tiktok")) return { rowCount: 0, rows: [] };
          row.status = "publishing";
        } else if (normalized.includes("publish_result")) {
          if (row.status !== "publishing" || !row.approved) return { rowCount: 0, rows: [] };
          Object.assign(row, { status: params[2], publish_result: JSON.parse(params[3]) });
        }
        return { rowCount: 1, rows: [row] };
      }
      throw new Error("Unexpected SQL: " + normalized);
    },
  };
}

test("member preferences default to auto-approve without sharing state", async () => {
  const workspace = createMemberWorkspace({ db: fakeDb() });
  assert.deepEqual(await workspace.get("member-a"), { autoApprove: true, updatedAt: "initial" });
  assert.deepEqual(await workspace.get("member-b"), { autoApprove: true, updatedAt: "initial" });
  await workspace.update("member-a", { autoApprove: false });
  assert.equal((await workspace.get("member-a")).autoApprove, false);
  assert.equal((await workspace.get("member-b")).autoApprove, true);
});

test("member preferences reject missing identity and non-boolean values", async () => {
  const workspace = createMemberWorkspace({ db: fakeDb() });
  await assert.rejects(workspace.get(), { statusCode: 401 });
  await assert.rejects(workspace.update("member-a", { autoApprove: "false" }), { statusCode: 400 });
});

test("member queue items are isolated and respect each member's approval preference", async () => {
  const workspace = createMemberWorkspace({ db: fakeDb() });
  await workspace.update("member-a", { autoApprove: false });
  const item = await workspace.createQueueItem("member-a", {
    title: "A private draft", caption: "A draft caption", platforms: ["facebook", "instagram", "not-a-platform"],
  });
  assert.equal(item.status, "needs_approval");
  assert.equal(item.approved, false);
  assert.equal((await workspace.listQueue("member-a")).length, 1);
  assert.equal((await workspace.listQueue("member-b")).length, 0);
  await assert.rejects(workspace.approveQueueItem("member-b", item.id), { statusCode: 404 });
  assert.equal((await workspace.approveQueueItem("member-a", item.id)).status, "approved");
});

test("member publishing claims are single-use and remain scoped to the member", async () => {
  const media = {
    async saveVideoUpload() { return { uploadId: "claim-video", filename: "clip.mp4", mimeType: "video/mp4", size: 5 }; },
    async hasVideoUpload() { return true; },
    async consumeVideoUpload(uploadId, itemId) { return { itemId, filename: "clip.mp4", mimeType: "video/mp4", size: 5 }; },
  };
  const workspace = createMemberWorkspace({ db: fakeDb(), media });
  const upload = await workspace.uploadVideo("member-a", { data: Buffer.from("video"), mimeType: "video/mp4", filename: "clip.mp4" });
  const item = await workspace.createQueueItem("member-a", { title: "TikTok video", caption: "A caption", platforms: ["tiktok"], videoUploadId: upload.uploadId });
  await assert.rejects(workspace.claimPublish("member-b", item.id), { statusCode: 409 });
  const claimed = await workspace.claimPublish("member-a", item.id);
  assert.equal(claimed.status, "publishing");
  await assert.rejects(workspace.claimPublish("member-a", item.id), { statusCode: 409 });
  const saved = await workspace.recordPublishResult("member-a", item.id, { ok: true, status: "PUBLISH_COMPLETE" });
  assert.equal(saved.status, "published");
  assert.equal(saved.publish_result.status, "PUBLISH_COMPLETE");
});


test("video uploads can only be attached by the member who uploaded them", async () => {
  const db = fakeDb();
  const media = {
    async saveVideoUpload() { return { uploadId: "upload-a", filename: "clip.mp4", mimeType: "video/mp4", size: 1024 }; },
    async hasVideoUpload() { return true; },
    async consumeVideoUpload(uploadId, itemId) { return { itemId, filename: "clip.mp4", mimeType: "video/mp4", size: 1024 }; },
  };
  const workspace = createMemberWorkspace({ db, media });
  const asset = await workspace.uploadVideo("member-a", { data: Buffer.from("video"), mimeType: "video/mp4", filename: "clip.mp4" });
  assert.equal(asset.uploadId, "upload-a");
  await assert.rejects(workspace.createQueueItem("member-b", { title: "Other member", caption: "No access", platforms: ["tiktok"], videoUploadId: asset.uploadId }), { statusCode: 404 });
  const item = await workspace.createQueueItem("member-a", { title: "My video", caption: "My caption", platforms: ["tiktok"], videoUploadId: asset.uploadId });
  assert.deepEqual(item.payload.media, { type: "video", filename: "clip.mp4", mimeType: "video/mp4", size: 1024 });
});

test("member queue validates content and platform selection", async () => {
  const workspace = createMemberWorkspace({ db: fakeDb() });
  await assert.rejects(workspace.createQueueItem("member-a", { title: "Missing platform", caption: "No platform" }), { statusCode: 400 });
  await assert.rejects(workspace.createQueueItem("member-a", { title: "TikTok text only", caption: "Caption", platforms: ["tiktok"] }), { statusCode: 400, message: /TikTok drafts need an attached MP4 or MOV video/ });
  await assert.rejects(workspace.createQueueItem("member-a", { title: "Bad date", caption: "Caption", platforms: ["facebook"], scheduledFor: "not-a-date" }), { statusCode: 400 });
  await assert.rejects(workspace.createQueueItem("member-a", { title: "Future post", caption: "Caption", platforms: ["facebook"], scheduledFor: "2030-01-01T12:00:00.000Z" }), { statusCode: 400, message: /Automatic member scheduling is not enabled yet/ });
});
