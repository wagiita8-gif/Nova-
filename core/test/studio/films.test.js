import test from "node:test";
import assert from "node:assert/strict";
import { buildLipSyncEnvelope } from "../../src/studio/films.js";

test("lip-sync envelope tracks silence and louder voice sections", () => {
  const rate = 30000, pcm = Buffer.alloc(rate / 10 * 2);
  for (let i = 0; i < rate / 20; i++) pcm.writeInt16LE(0, i * 2);
  for (let i = rate / 20; i < rate / 10; i++) pcm.writeInt16LE(10000, i * 2);
  const envelope = buildLipSyncEnvelope(pcm, rate);
  assert.equal(envelope.length, 3);
  assert.equal(envelope[0], 0);
  assert.ok(envelope[1] > 0.8);
  assert.ok(envelope[2] > 0.8);
});

test("lip-sync envelope rejects unsupported audio data", () => {
  assert.throws(() => buildLipSyncEnvelope(Buffer.alloc(0), 24000), /Voice audio was empty/);
  assert.throws(() => buildLipSyncEnvelope(Buffer.from([1]), 24000), /Voice audio was empty/);
});
