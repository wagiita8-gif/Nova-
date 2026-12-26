import test from "node:test";
import assert from "node:assert/strict";
import { createProviderRegistry } from "../../src/studio/providers.js";

test("built-in NOVA music synthesizer is reported as ready for assembled videos", () => {
  const registry = createProviderRegistry({ env: {}, fetchImpl: async () => { throw new Error("not used"); } });
  const music = registry.status().music.find((provider) => provider.id === "nova-synth-audio");
  assert.equal(music.available, true);
  assert.equal(music.reason, null);
  assert.equal(music.usedFor, "assembled_video");
  assert.match(music.cost, /Free/);
});
