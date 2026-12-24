import test from "node:test";
import assert from "node:assert/strict";
import { validateSeries, validateCharacter, validateRelationship, validateEpisode, validateVoice, characterBible, SERIES_TEMPLATES, slugify, RELATIONSHIP_KINDS } from "../../src/studio/story-schema.js";
import { createStoryAI } from "../../src/studio/story-ai.js";
import { createImageService } from "../../src/studio/images.js";

const chars = (names) => names.map((name, i) => ({ id: `c${i}`, name, role: "r", appearance: { kind: "fruit", fruit: "apple" }, personality: { traits: ["bold"] } }));
const ai = (...replies) => { let i = 0; const calls = []; return { calls, generate: async (messages, opts) => { calls.push({ messages, opts }); const r = replies[Math.min(i++, replies.length - 1)]; return typeof r === "string" ? r : JSON.stringify(r); } }; };

test("series validation: genre, audience and rating are controlled; slugs are safe", () => {
  const s = validateSeries({ title: "Fruit Drama!", genre: "entertainment" });
  assert.equal(s.slug, "fruit-drama"); assert.equal(s.contentRating, "PG"); assert.equal(s.audience, "general");
  assert.throws(() => validateSeries({ title: "x", genre: "horror" }), /Genre must be/);
  assert.throws(() => validateSeries({ title: "" }), /Title is required/);
  assert.throws(() => validateSeries({ title: "x", audience: "adults" }), /Audience/);
  assert.equal(validateSeries({ title: "x", contentRating: "R" }).contentRating, "PG", "rating cannot be raised");
  assert.equal(slugify("  Ünï  Cödé / series "), "uni-code-series");
});
test("character validation completes appearance, trims lists and clamps voice settings", () => {
  const c = validateCharacter({ name: " Mia ", appearance: { kind: "fruit", fruit: "mango" }, personality: { traits: ["a", "b", "", "c", "d", "e", "f", "g", "h", "i"] }, voice: { pitch: 99, speed: 0.1 } });
  assert.equal(c.name, "Mia"); assert.equal(c.personality.traits.length, 8);
  assert.deepEqual([c.voice.pitch, c.voice.speed, c.voice.provider], [6, 0.8, "none"]);
  assert.throws(() => validateCharacter({ name: "" }), /Name is required/);
  assert.throws(() => validateCharacter({ name: "x", appearance: { kind: "fruit", fruit: "durian" } }), /Fruit must be/);
  assert.throws(() => validateVoice({ provider: "elevenlabs" }), /Voice provider/);
});
test("relationships and episodes validate", () => {
  assert.equal(validateRelationship({ aId: "a", bId: "b", kind: "rival" }).kind, "rival");
  assert.throws(() => validateRelationship({ aId: "a", bId: "a", kind: "friend" }), /themselves/);
  assert.throws(() => validateRelationship({ aId: "a", bId: "b", kind: "frenemy" }), /kind must be/);
  assert.throws(() => validateRelationship({ aId: "a", kind: "friend" }), /Both characters/);
  assert.equal(validateEpisode({ number: 3, title: "The Breakup" }).status, "idea");
  assert.throws(() => validateEpisode({ title: "x" }), /number is required/);
  assert.throws(() => validateEpisode({ number: 1, title: "x", status: "done" }), /Status/);
  assert.ok(RELATIONSHIP_KINDS.includes("ex"));
});
test("the character bible carries personality, relationships and the exact look", () => {
  const mia = { id: "m", name: "Mia", role: "romantic", personality: { traits: ["dramatic"], catchphrase: "I cannot even!" }, appearance: { kind: "fruit", fruit: "mango" } };
  const text = characterBible(mia, [{ aId: "m", bId: "b", kind: "ex", description: "messy" }], () => "Benny");
  assert.match(text, /Mia, romantic/); assert.match(text, /dramatic/); assert.match(text, /I cannot even!/); assert.match(text, /ex of Benny \(messy\)/); assert.match(text, /mango/);
});
test("all four starter series are valid, family-friendly and internally consistent", () => {
  assert.deepEqual(Object.keys(SERIES_TEMPLATES).sort(), ["fruit_drama", "life_happens", "mystery_files", "school_diaries"]);
  for (const [key, t] of Object.entries(SERIES_TEMPLATES)) {
    validateSeries(t.series);
    const made = t.characters.map((c) => validateCharacter(c));
    assert.ok(made.length >= 3, key);
    assert.equal(new Set(made.map((c) => c.name)).size, made.length, `${key} names are unique`);
    for (const [a, b, kind] of t.relationships) validateRelationship({ aId: `i${a}`, bId: `i${b}`, kind });
  }
  assert.equal(SERIES_TEMPLATES.school_diaries.series.audience, "young");
});

const series = { title: "Fruit Drama", genre: "entertainment", premise: "p", tone: "t", styleGuide: "s", audience: "general" };
test("script drafting: valid output is normalised to the exact cast names and emotions", async () => {
  const cast = chars(["Mia Mango", "Benny Banana"]);
  const { generate } = ai({ scenes: [
    { setting: "Kitchen", summary: "Argument", durationSec: 9, musicMood: "tense", sfx: ["door slam"], lines: [{ character: "mia mango", emotion: "angry", text: "You forgot again!" }, { character: "Narrator", emotion: "neutral", text: "Trouble in the bowl." }] },
    { setting: "Garden", summary: "Making up", durationSec: 8, lines: [{ character: "BENNY BANANA", emotion: "worried", text: "Sorry!" }] },
  ] });
  const r = await createStoryAI({ generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "l" }, characters: cast, relationships: [], events: [] });
  assert.equal(r.script.scenes[0].lines[0].character, "Mia Mango");
  assert.equal(r.script.scenes[1].lines[0].character, "Benny Banana");
  assert.equal(r.script.totalSeconds, 17); assert.equal(r.flags.requiresApproval, false);
});
test("script drafting: invented characters, bad emotions and over-length scripts are rejected, then retried once, then refused", async () => {
  const cast = chars(["Mia Mango"]);
  const good = { scenes: [{ summary: "a", durationSec: 5, lines: [{ character: "Mia Mango", emotion: "happy", text: "hi" }] }, { summary: "b", durationSec: 5, lines: [{ character: "Mia Mango", emotion: "sad", text: "bye" }] }] };
  const stranger = { scenes: [{ lines: [{ character: "Stranger Danger", emotion: "happy", text: "hi" }] }, { lines: [{ character: "Mia Mango", emotion: "happy", text: "x" }] }] };
  const a = ai(stranger, good);
  const ok = await createStoryAI({ generate: a.generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "" }, characters: cast, relationships: [], events: [] });
  assert.equal(ok.script.scenes.length, 2); assert.equal(a.calls.length, 2);
  assert.match(a.calls[1].messages[0].content, /not in the cast/);
  const b = ai({ scenes: [{ lines: [{ character: "Mia Mango", emotion: "furious", text: "x" }] }, { lines: [{ character: "Mia Mango", emotion: "happy", text: "x" }] }] });
  await assert.rejects(() => createStoryAI({ generate: b.generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "" }, characters: cast, relationships: [], events: [] }), /Nothing was saved/);
  const long = { scenes: [{ summary: "a", durationSec: 30, lines: [{ character: "Mia Mango", emotion: "happy", text: "x" }] }, { summary: "b", durationSec: 30, lines: [{ character: "Mia Mango", emotion: "happy", text: "x" }] }] };
  await assert.rejects(() => createStoryAI({ generate: ai(long).generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "" }, characters: cast, relationships: [], events: [], maxSeconds: 40 }), /limit is 40/);
  await assert.rejects(() => createStoryAI({ generate: ai("not json at all").generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "" }, characters: cast, relationships: [], events: [] }), /valid JSON/);
});
test("script drafting: sensitive text is flagged for approval and blocked content is refused", async () => {
  const cast = chars(["Mia Mango"]);
  const mk = (text) => ({ scenes: [{ summary: "a", durationSec: 5, lines: [{ character: "Mia Mango", emotion: "happy", text }] }, { summary: "b", durationSec: 5, lines: [{ character: "Mia Mango", emotion: "happy", text: "ok" }] }] });
  const flagged = await createStoryAI({ generate: ai(mk("Vote for me in the election!")).generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "" }, characters: cast, relationships: [], events: [] });
  assert.equal(flagged.flags.requiresApproval, true); assert.ok(flagged.flags.reasons.includes("political topic"));
  await assert.rejects(() => createStoryAI({ generate: ai(mk("an erotic scene")).generate }).draftScript({ series, episode: { number: 1, title: "T", logline: "" }, characters: cast, relationships: [], events: [] }), /blocked content/);
});
test("episode outlines: cast-only, 3-7 beats, and no repeats of earlier episodes", async () => {
  const cast = chars(["Mia Mango", "Benny Banana"]);
  const outline = (title, logline) => ({ title, logline, beats: [{ summary: "one", characters: ["Mia Mango"] }, { summary: "two", characters: ["mia mango", "Benny Banana"] }, { summary: "three", characters: [] }], setsUp: "a mystery text" });
  const base = { series, characters: cast, relationships: [], events: [], number: 4 };
  const episodes = [{ number: 3, title: "The Big Breakup", logline: "Mia leaves Benny after he forgets her birthday party" }];
  const a = ai(outline("The Big Breakup 2", "Mia leaves Benny after he forgets her birthday party again"), outline("Lemon's Secret", "Leo hides a surprise delivery from the group"));
  const r = await createStoryAI({ generate: a.generate }).proposeEpisode({ ...base, episodes });
  assert.equal(r.title, "Lemon's Secret"); assert.equal(a.calls.length, 2); assert.match(a.calls[1].messages[0].content, /too similar/);
  assert.deepEqual(r.beats[1].characters, ["Mia Mango", "Benny Banana"]);
  await assert.rejects(() => createStoryAI({ generate: ai({ title: "x", logline: "y", beats: [{ summary: "a", characters: ["Ghost"] }, { summary: "b" }, { summary: "c" }] }).generate }).proposeEpisode({ ...base, episodes: [] }), /Nothing was saved/);
  await assert.rejects(() => createStoryAI({ generate: ai({ title: "x", logline: "y", beats: [{ summary: "a" }] }).generate }).proposeEpisode({ ...base, episodes: [] }), /3 to 7 beats/);
});
test("cast suggestions are validated, deduplicated against the existing cast and given real appearances", async () => {
  const r = await createStoryAI({ generate: ai({ characters: [{ name: "Pip Pear", role: "gossip", kind: "fruit", fruit: "pear", traits: ["nosy"] }, { name: "Mia Mango", role: "dup", kind: "fruit", fruit: "mango" }, { name: "Odd", role: "x", kind: "dragon", fruit: "durian" }] }).generate }).suggestCast({ series, existing: chars(["Mia Mango"]) });
  assert.deepEqual(r.map((c) => c.name), ["Pip Pear", "Odd"]);
  assert.equal(r[0].appearance.fruit, "pear"); assert.equal(r[1].appearance.kind, "fruit");
});

const provider = (over = {}) => ({ id: "cf", available: () => true, unavailableReason: () => "x", generate: async () => ({ data: Buffer.alloc(10), mimeType: "image/jpeg", meta: { model: "m" } }), ...over });
const lib = () => { const saved = []; return { saved, saveAsset: async (a) => { saved.push(a); return { id: `a${saved.length}`, ...a }; }, linkAsset: async () => {} }; };
test("image generation: refuses clearly when no provider is configured and offers free fallbacks", async () => {
  const svc = createImageService({ provider: provider({ available: () => false, unavailableReason: () => "CLOUDFLARE_API_TOKEN is not set" }), library: lib(), reserveDaily: async () => true });
  await assert.rejects(() => svc.generate({ prompt: "a red apple" }), (e) => e.statusCode === 503 && /CLOUDFLARE_API_TOKEN/.test(e.message) && e.fallbacks.length === 2);
});
test("image generation: enforces the daily cap, drafts only, one provider, and states used slots are not refunded", async () => {
  let used = 0; const l = lib();
  const svc = createImageService({ provider: provider(), library: l, reserveDaily: async (limit) => (used < limit ? ++used : false), dailyLimit: () => 3, today: () => "2026-12-20" });
  const r = await svc.generate({ prompt: "A mango crying dramatically", variations: 4 });
  assert.equal(r.assets.length, 3); assert.match(r.stopped, /Daily AI image limit reached \(3\)/);
  assert.ok(l.saved.every((a) => a.method === "ai_image" && !a.status), "saved as drafts with the ai_image method");
  assert.match(r.note, /stay used/);
  const again = await createStoryImage();
  async function createStoryImage() { return createImageService({ provider: provider(), library: lib(), reserveDaily: async () => false, dailyLimit: () => 3 }).generate({ prompt: "another idea here" }); }
  assert.equal(again.assets.length, 0); assert.match(again.stopped, /limit/);
});
test("image generation: a provider failure stops the batch, keeps what exists and never tries another provider", async () => {
  let calls = 0; const l = lib();
  const svc = createImageService({ provider: provider({ generate: async () => { calls++; if (calls === 2) throw Object.assign(new Error("free allowance used up"), { statusCode: 429 }); return { data: Buffer.alloc(10), mimeType: "image/jpeg", meta: {} }; } }), library: l, reserveDaily: async () => true });
  const r = await svc.generate({ prompt: "four variations please", variations: 4 });
  assert.equal(r.assets.length, 1); assert.equal(calls, 2); assert.match(r.stopped, /allowance used up/);
  await assert.rejects(() => svc.generate({ prompt: "x" }), /at least a few words/);
});
