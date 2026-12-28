import test from "node:test";
import assert from "node:assert/strict";
import { createMemberWorkspace } from "../src/member-workspace.js";

function fakeDb() {
  const rows = new Map();
  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (normalized.startsWith("create table")) return { rowCount: 0, rows: [] };
      if (normalized.startsWith("insert into nova_member_preferences(user_id)")) {
        if (!rows.has(params[0])) rows.set(params[0], { auto_approve: true, updated_at: "initial" });
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith("select auto_approve")) {
        const row = rows.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (normalized.startsWith("insert into nova_member_preferences(user_id, auto_approve)")) {
        const row = { auto_approve: params[1], updated_at: "updated" };
        rows.set(params[0], row);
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
