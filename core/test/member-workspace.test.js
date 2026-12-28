import test from "node:test";
import assert from "node:assert/strict";
import { createMemberWorkspace } from "../src/member-workspace.js";

function fakeDb() {
  const preferences = new Map();
  const queue = new Map();
  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (normalized.startsWith("create table") || normalized.startsWith("create index")) return { rowCount: 0, rows: [] };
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
      if (normalized.startsWith("select id, payload")) {
        const rows = [...queue.values()].filter((row) => row.user_id === params[0]);
        return { rowCount: rows.length, rows };
      }
      if (normalized.startsWith("insert into nova_member_queue_items")) {
        const row = { id: params[0], user_id: params[1], payload: JSON.parse(params[2]), status: params[3], approved: params[4], scheduled_for: params[5] };
        queue.set(row.id, row);
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.startsWith("update nova_member_queue_items")) {
        const row = queue.get(params[0]);
        if (!row || row.user_id !== params[1] || row.status !== "needs_approval") return { rowCount: 0, rows: [] };
        Object.assign(row, { approved: true, status: "approved" });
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

test("member queue validates content and platform selection", async () => {
  const workspace = createMemberWorkspace({ db: fakeDb() });
  await assert.rejects(workspace.createQueueItem("member-a", { title: "Missing platform", caption: "No platform" }), { statusCode: 400 });
  await assert.rejects(workspace.createQueueItem("member-a", { title: "Bad date", caption: "Caption", platforms: ["facebook"], scheduledFor: "not-a-date" }), { statusCode: 400 });
});
