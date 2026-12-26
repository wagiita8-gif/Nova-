import test from "node:test";
import assert from "node:assert/strict";
import { createAccounts, MEMBER_ROUTES } from "../src/accounts.js";
import { createAuthGate } from "../src/auth.js";

// In-memory stand-in for Postgres: this checks the logic, not the SQL.
const users = [];
const db = { async query(sql, a) {
  if (sql.startsWith("insert")) { if (users.some((u) => u.email === a[1])) return { rowCount: 0 }; users.push({ id: a[0], email: a[1], pass: a[2] }); return { rowCount: 1 }; }
  const rows = users.filter((u) => (sql.includes("where email") ? u.email === a?.[0] : u.id === a?.[0]));
  return { rows, rowCount: rows.length };
} };
const env = { NOVA_API_KEY: "k".repeat(40) };

test("invite, register, login and member route limits", async () => {
  const acc = createAccounts({ db, env });
  const { invite } = acc.invite("A@b.co");
  const { token } = await acc.register({ invite, password: "long-password" });
  await assert.rejects(acc.register({ invite, password: "long-password" }), /already used/);
  await assert.rejects(acc.login({ email: "a@b.co", password: "wrong-password" }), /wrong/);
  assert.ok((await acc.login({ email: "a@b.co", password: "long-password" })).token);
  await assert.rejects(acc.register({ invite: invite + "x", password: "long-password" }), /invalid/);
  const gate = createAuthGate({ env, member: acc.member, memberRoutes: MEMBER_ROUTES });
  const hit = async (method, path) => { let code = 200; await gate({ method, path, headers: { authorization: `Bearer ${token}` } }, { status: (c) => { code = c; return { json() {} }; } }, () => {}); return code; };
  assert.equal(await hit("GET", "/api/studio/projects"), 200);
  assert.equal(await hit("POST", "/api/queue/1/approve"), 403);
  assert.equal(await hit("POST", "/api/auth/invite"), 403);
  users.length = 0;
  assert.equal(await hit("GET", "/api/studio/projects"), 401);
});
