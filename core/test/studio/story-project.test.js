import test from "node:test";
import assert from "node:assert/strict";
import { buildEpisodeProject } from "../../src/studio/story-project.js";

const characters = [
  { name: "Leo Lemon", appearance: { kind: "fruit", fruit: "lemon", accessory: "cap", body: "#fff176", accent: "#7cb342" } },
  { name: "Ava Apple", appearance: { kind: "fruit", fruit: "apple", accessory: "glasses", body: "#e53935", accent: "#43a047" } },
];
const episode = { title: "The Secret", script: { scenes: [
  { setting: "A sunny park", summary: "Leo finds a note.", durationSec: 8, lines: [{ character: "Leo Lemon", emotion: "surprised", text: "What's this?" }, { character: "Ava Apple", emotion: "worried", text: "It's important." }] },
  { setting: "A park bench", summary: "They talk it through.", durationSec: 9, lines: [{ character: "Ava Apple", emotion: "happy", text: "We can solve it." }] },
] } };

test("builds an editable scene project from a saved fruit-character episode script", () => {
  const out = buildEpisodeProject({ series: { title: "Fruit Stories", styleGuide: "bright 3D cartoon" }, episode, characters });
  assert.match(out.title, /Fruit Stories — The Secret/);
  assert.equal(out.doc.format, "9:16");
  assert.equal(out.doc.scenes.length, 2);
  assert.match(out.doc.scenes[0].visualPrompt, /sunny park/);
  assert.equal(out.doc.scenes[0].layers.length, 2);
  assert.equal(out.doc.scenes[0].layers[0].fruit, "lemon");
  assert.equal(out.doc.scenes[0].layers[1].fruit, "apple");
  assert.match(out.doc.scenes[0].narration, /Leo Lemon: What's this\?/);
  assert.equal(out.doc.scenes[1].layers.length, 1);
});

test("rejects missing scripts and non-fruit rigs instead of silently changing character identity", () => {
  assert.throws(() => buildEpisodeProject({ series: {}, episode: { title: "No script" }, characters }), /Draft and save/);
  assert.throws(() => buildEpisodeProject({ series: {}, episode, characters: [{ name: "Leo Lemon", appearance: { kind: "person" } }, characters[1]] }), /supports fruit characters/);
});
