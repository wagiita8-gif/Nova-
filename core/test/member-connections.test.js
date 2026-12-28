import test from "node:test";
import assert from "node:assert/strict";
import { createMemberConnections } from "../src/member-connections.js";

function fakeDb() {
  const connections = new Map();
  const states = new Map();
  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (normalized.startsWith("create table") || normalized.startsWith("alter table")) return { rowCount: 0, rows: [] };
      if (normalized.startsWith("delete from nova_member_oauth_states")) {
        for (const [key, row] of states) {
          if (params.length >= 2 ? row.user_id === params[0] && row.platform === params[1] : row.consumed) states.delete(key);
        }
        return { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith("insert into nova_member_oauth_states")) {
        states.set(params[0], { user_id: params[1], platform: params[2], verifier_hash: params[3], expires: params[4], consumed: false });
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith("update nova_member_oauth_states")) {
        const row = states.get(params[0]);
        if (!row || row.platform !== params[1] || row.user_id !== params[2] || row.verifier_hash !== params[3] || row.consumed || row.expires <= Date.now()) return { rowCount: 0, rows: [] };
        row.consumed = true;
        return { rowCount: 1, rows: [{ user_id: row.user_id }] };
      }
      if (normalized.startsWith("insert into nova_member_platform_connections")) {
        connections.set(params[0] + ":" + params[1], {
          user_id: params[0], platform: params[1], encrypted_tokens: JSON.parse(params[2]),
          metadata: JSON.parse(params[3]), connected_at: "now", updated_at: "now",
        });
        return { rowCount: 1, rows: [] };
      }
      if (normalized.startsWith("select encrypted_tokens")) {
        const row = connections.get(params[0] + ":" + params[1]);
        return { rowCount: row ? 1 : 0, rows: row ? [{ encrypted_tokens: row.encrypted_tokens }] : [] };
      }
      if (normalized.startsWith("select platform,metadata")) {
        const rows = [...connections.values()].filter((row) => row.user_id === params[0]);
        return { rowCount: rows.length, rows };
      }
      if (normalized.startsWith("delete from nova_member_platform_connections")) {
        return { rowCount: connections.delete(params[0] + ":" + params[1]) ? 1 : 0, rows: [] };
      }
      throw new Error("Unexpected SQL: " + normalized);
    },
  };
}

const env = { NOVA_MEMBER_TOKEN_ENCRYPTION_KEY: "a".repeat(64) };

test("member connection tokens are encrypted and isolated by member", async () => {
  const workspace = createMemberConnections({ db: fakeDb(), env });
  await workspace.saveTokens("member-a", "facebook", { accessToken: "secret-token" }, { pageName: "A page" });
  assert.deepEqual(await workspace.getTokens("member-a", "facebook"), { accessToken: "secret-token" });
  assert.equal(await workspace.getTokens("member-b", "facebook"), null);
  const listed = await workspace.list("member-a");
  assert.deepEqual(listed[0].metadata, { pageName: "A page" });
  assert.equal(JSON.stringify(listed).includes("secret-token"), false);
});

test("member OAuth state is bound to its platform and can only be consumed once", async () => {
  const workspace = createMemberConnections({ db: fakeDb(), env });
  const state = "secure-state-value-with-more-than-24-characters";
  const verifier = "browser-verifier-value-with-more-than-32-characters";
  await workspace.beginState("member-a", "tiktok", state, verifier);
  assert.equal(await workspace.consumeState("facebook", state, "member-a", verifier), null);
  assert.equal(await workspace.consumeState("tiktok", state, "member-b", verifier), null);
  assert.equal(await workspace.consumeState("tiktok", state, "member-a", "wrong-browser-verifier-value-with-more-than-32"), null);
  assert.equal(await workspace.consumeState("tiktok", state, "member-a", verifier), "member-a");
  assert.equal(await workspace.consumeState("tiktok", state, "member-a", verifier), null);
});

test("member connection vault requires a valid encryption key", async () => {
  const workspace = createMemberConnections({ db: fakeDb(), env: {} });
  await assert.rejects(workspace.saveTokens("member-a", "youtube", { accessToken: "x" }), { statusCode: 503 });
});


test("disconnect removes stored tokens and cancels pending OAuth for that member/platform", async () => {
  const workspace = createMemberConnections({ db: fakeDb(), env });
  const state = "pending-oauth-state-that-is-long-enough";
  await workspace.beginState("member-a", "facebook", state, "browser-verifier-value-with-more-than-32-characters");
  await workspace.saveTokens("member-a", "facebook", { accessToken: "secret" });
  assert.deepEqual(await workspace.disconnect("member-a", "facebook"), { platform: "facebook", disconnected: true });
  assert.equal(await workspace.consumeState("facebook", state, "member-a", "browser-verifier-value-with-more-than-32-characters"), null);
  assert.equal(await workspace.getTokens("member-a", "facebook"), null);
});
