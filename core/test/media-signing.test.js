import test from "node:test";
import assert from "node:assert/strict";
import { signPublicMediaUrl, verifyPublicMediaUrl } from "../src/media-signing.js";

const secret = "media-url-test-secret";
const now = Date.parse("2026-12-20T10:00:00Z");
const expires = Math.floor(now / 1000) + 3600;

test("signed media URLs validate only for the matching item and expiry", () => {
  const signature = signPublicMediaUrl("queue-item-1", expires, secret);
  assert.equal(verifyPublicMediaUrl("queue-item-1", expires, signature, { secret, now }), true);
  assert.equal(verifyPublicMediaUrl("queue-item-2", expires, signature, { secret, now }), false);
  assert.equal(verifyPublicMediaUrl("queue-item-1", expires + 1, signature, { secret, now }), false);
});

test("signed media URLs expire and reject unreasonable future expiries", () => {
  const signature = signPublicMediaUrl("queue-item-1", expires, secret);
  assert.equal(verifyPublicMediaUrl("queue-item-1", expires, signature, { secret, now: (expires + 1) * 1000 }), false);
  const tooFar = Math.floor(now / 1000) + 25 * 3600;
  assert.equal(verifyPublicMediaUrl("queue-item-1", tooFar, signPublicMediaUrl("queue-item-1", tooFar, secret), { secret, now }), false);
});
