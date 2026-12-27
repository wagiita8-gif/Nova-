import test from "node:test";
import assert from "node:assert/strict";
import { createAuthGate, createRateLimiter, safeEqual, bearerToken } from "../src/auth.js";

const res = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const req = (token, path = "/api/queue", ip = "1.1.1.1", method = "GET") => ({ ip, path, method, headers: token ? { authorization: `Bearer ${token}` } : {} });
const KEY = "k".repeat(40);

test("no NOVA_API_KEY: protected routes are refused (fail closed), public ones still work", () => {
  const gate = createAuthGate({ env: {} });
  const r = res(); let passed = false;
  gate(req("x"), r, () => { passed = true; });
  assert.equal(r.code, 503); assert.equal(passed, false);
  gate(req(null, "/health"), res(), () => { passed = true; });
  assert.equal(passed, true);
});
test("NOVA_ALLOW_NO_AUTH=true is the explicit local-development escape hatch", () => {
  let passed = false;
  createAuthGate({ env: { NOVA_ALLOW_NO_AUTH: "true" } })(req(null), res(), () => { passed = true; });
  assert.equal(passed, true);
});
test("correct key passes; wrong or missing key gets 401", () => {
  const gate = createAuthGate({ env: { NOVA_API_KEY: KEY } });
  let ok = false; gate(req(KEY), res(), () => { ok = true; });
  assert.equal(ok, true);
  const bad = res(); gate(req("nope"), bad, () => assert.fail("must not pass"));
  assert.equal(bad.code, 401);
  const none = res(); gate(req(null), none, () => assert.fail("must not pass"));
  assert.equal(none.code, 401);
});
test("CORS preflight and signed Meta webhooks bypass the key check", () => {
  const gate = createAuthGate({ env: { NOVA_API_KEY: KEY } });
  let n = 0;
  gate(req(null, "/api/queue", "1.1.1.1", "OPTIONS"), res(), () => n++);
  gate(req(null, "/webhooks/whatsapp"), res(), () => n++);
  gate(req(null, "/webhooks/instagram"), res(), () => n++);
  assert.equal(n, 3);
});
test("repeated wrong keys lock the IP out, then it recovers after the window", () => {
  let t = 0;
  const gate = createAuthGate({ env: { NOVA_API_KEY: KEY }, now: () => t, maxFailures: 3, windowMs: 1000 });
  for (let i = 0; i < 3; i++) gate(req("bad"), res(), () => {});
  const blocked = res(); gate(req(KEY), blocked, () => assert.fail("blocked"));
  assert.equal(blocked.code, 429);
  t = 2000;
  let ok = false; gate(req(KEY), res(), () => { ok = true; });
  assert.equal(ok, true);
});
test("rate limiter and helpers", () => {
  let t = 0; const limit = createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
  let passed = 0;
  for (let i = 0; i < 3; i++) limit(req("k"), res(), () => { passed++; });
  assert.equal(passed, 2);
  assert.equal(safeEqual("a", "a"), true); assert.equal(safeEqual("a", "ab"), false);
  assert.equal(bearerToken({ headers: { authorization: "Bearer xyz" } }), "xyz");
});


test("signed public media route is allowed through the API-key gate for its own signature check", () => {
  const gate = createAuthGate({ env: {} });
  const r = res(); let passed = false;
  gate(req(null, "/media/public/item-123"), r, () => { passed = true; });
  assert.equal(passed, true);
  let videoPassed = false;
  gate(req(null, "/media/public-video/item-123"), res(), () => { videoPassed = true; });
  assert.equal(videoPassed, true);
});
