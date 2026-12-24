// Database-backed studio tests. Run only when DATABASE_URL is set (CI provides Postgres); skipped otherwise.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set";
let m;
async function mods() {
  if (m) return m;
  const store = await import("../../src/store.js");
  const media = await import("../../src/media.js");
  const { createLibrary } = await import("../../src/studio/library.js");
  const { createStoryStore } = await import("../../src/studio/story-store.js");
  const db = { query: store.query };
  m = { store, media, db, library: createLibrary({ db, saveMedia: media.saveMedia }), story: createStoryStore({ db }) };
  return m;
}
const png = (color = "#3366cc") => sharp({ create: { width: 300, height: 200, channels: 3, background: color } }).png().toBuffer();

test("library: saving records provenance, makes a thumbnail, starts as draft and honours approval", { skip }, async () => {
  const { library } = await mods();
  const a = await library.saveAsset({ method: "template_graphic", provider: "nova-templates", title: "Poster", mimeType: "image/png", data: await png() });
  assert.equal(a.status, "draft"); assert.equal(a.license, "nova-original"); assert.equal(a.method, "template_graphic");
  assert.equal([a.width, a.height].join("x"), "300x200"); assert.match(a.thumb, /^data:image\/jpeg;base64,/);
  const up = await library.saveAsset({ method: "uploaded", title: "Mine", mimeType: "image/png", data: await png("#aa3366") });
  assert.equal(up.license, "unknown");
  await library.setStatus(a.id, "approved");
  const approved = await library.listAssets({ status: "approved", limit: 100 });
  assert.ok(approved.some((x) => x.id === a.id) && !approved.some((x) => x.id === up.id));
  await assert.rejects(() => library.setStatus(a.id, "bogus"), /Status must be/);
  const forComposer = await library.getForComposer(a.id);
  assert.deepEqual([forComposer.status, forComposer.license], ["approved", "nova-original"]);
  await library.updateAsset(up.id, { license: "cc0", attribution: "Me" });
  assert.equal((await library.getAsset(up.id)).license, "cc0");
});
test("library: methods that are not built yet, bad files and oversized files are refused", { skip }, async () => {
  const { library } = await mods();
  const data = await png();
  await assert.rejects(() => library.saveAsset({ method: "ai_video", mimeType: "image/png", data }), /not available/);
  await assert.rejects(() => library.saveAsset({ method: "stock", mimeType: "image/png", data }), /not available/);
  await assert.rejects(() => library.saveAsset({ method: "uploaded", mimeType: "image/png", data: Buffer.from("nope") }), /valid item ID|does not match/);
  await assert.rejects(() => library.saveAsset({ method: "uploaded", mimeType: "image/gif", data }), /Unsupported/);
});
test("library: copying an approved asset onto a post stores the image for the publishers and links it", { skip }, async () => {
  const { library, media } = await mods();
  const a = await library.saveAsset({ method: "ai_image", provider: "cloudflare-flux-schnell", title: "AI", mimeType: "image/png", data: await png("#22aa55") });
  const itemId = `item-${randomUUID()}`;
  const desc = await library.copyToItem(a.id, itemId, { platform: "instagram" });
  assert.deepEqual([desc.assetId, desc.method], [a.id, "ai_image"]);
  assert.ok(await media.getMedia(itemId));
  const full = await library.getAsset(a.id);
  assert.ok(full.links.some((l) => l.item_id === itemId && l.platform === "instagram"));
  assert.equal(await library.deleteAsset(a.id), true);
  assert.ok(await media.getMedia(itemId), "the post keeps its own copy after the library asset is deleted");
});

test("story: a starter series is created with its cast and relationships; duplicates are refused", { skip }, async () => {
  const { story } = await mods();
  await story.ensure();
  const title = `Fruit Drama ${randomUUID().slice(0, 6)}`;
  const s = await story.createSeries({ title, genre: "entertainment", premise: "p" });
  await assert.rejects(() => story.createSeries({ title, genre: "entertainment" }), (e) => e.statusCode === 409);
  const mia = await story.addCharacter(s.id, { name: "Mia", appearance: { kind: "fruit", fruit: "mango" }, personality: { traits: ["dramatic"] } });
  const ben = await story.addCharacter(s.id, { name: "Benny", appearance: { kind: "fruit", fruit: "banana" } });
  await assert.rejects(() => story.addCharacter(s.id, { name: "Mia", appearance: {} }), (e) => e.statusCode === 409);
  const rel = await story.addRelationship(s.id, { aId: mia.id, bId: ben.id, kind: "ex", description: "messy" });
  await assert.rejects(() => story.addRelationship(s.id, { aId: mia.id, bId: ben.id, kind: "ex" }), (e) => e.statusCode === 409);
  await assert.rejects(() => story.addRelationship(s.id, { aId: mia.id, bId: "not-in-series", kind: "friend" }), /belong to this series/);
  const bible = await story.storyBible(s.id);
  assert.deepEqual([bible.characters.length, bible.relationships.length], [2, 1]);
  assert.equal(bible.characters.find((c) => c.name === "Mia").appearance.fruit, "mango");
  await story.updateCharacter(mia.id, { appearance: { accessory: "bow" }, voice: { pitch: 2 } });
  const edited = await story.getCharacter(mia.id);
  assert.deepEqual([edited.appearance.fruit, edited.appearance.accessory, edited.voice.pitch], ["mango", "bow", 2]);
  assert.equal(await story.removeRelationship(rel.id), true);
});
test("story: episodes are numbered, scripts and continuity are saved, retired characters leave the cast", { skip }, async () => {
  const { story } = await mods();
  const s = await story.createSeries({ title: `Mystery ${randomUUID().slice(0, 6)}`, genre: "mystery" });
  const c = await story.addCharacter(s.id, { name: "Reed", appearance: { kind: "silhouette" } });
  assert.equal(await story.nextEpisodeNumber(s.id), 1);
  const ep = await story.addEpisode(s.id, { number: 1, title: "The File", logline: "l", status: "outlined", outline: { beats: [{ summary: "x" }] } });
  assert.equal(await story.nextEpisodeNumber(s.id), 2);
  await assert.rejects(() => story.addEpisode(s.id, { number: 1, title: "Again" }), (e) => e.statusCode === 409);
  const scripted = await story.saveScript(ep.id, { script: { scenes: [], totalSeconds: 0 }, flags: { requiresApproval: true, reasons: ["political topic"] } });
  assert.equal(scripted.status, "scripted"); assert.equal(scripted.flags.requiresApproval, true);
  await story.addEvent(s.id, { episodeId: ep.id, kind: "fact", text: "Reed has a scar.", characters: ["Reed"] });
  await assert.rejects(() => story.addEvent(s.id, { kind: "gossip", text: "x" }), /Event kind/);
  assert.equal((await story.listEvents(s.id)).length, 1);
  assert.equal(await story.retireCharacter(c.id), true);
  assert.equal((await story.listCharacters(s.id)).length, 0);
});
test("story: every starter template can be created end to end", { skip }, async () => {
  const { story } = await mods();
  const { SERIES_TEMPLATES } = await import("../../src/studio/story-schema.js");
  for (const key of Object.keys(SERIES_TEMPLATES)) {
    const t = SERIES_TEMPLATES[key];
    const made = await story.createSeries({ ...t.series, title: `${t.series.title} ${randomUUID().slice(0, 6)}` });
    for (const c of t.characters) await story.addCharacter(made.id, c);
    assert.equal((await story.listCharacters(made.id)).length, t.characters.length, key);
  }
});
