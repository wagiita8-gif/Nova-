import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { registerStudioRoutes } from "../../src/studio/routes.js";
import { createProviderRegistry } from "../../src/studio/providers.js";
import { request } from "../helpers.js";

const route = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(e.statusCode || 500).json({ error: e.message }));
const pass = (req, res, next) => next();
function build({ env = {}, library = {}, story = {}, images = {}, storyAI = {} } = {}) {
  const store = new Map();
  const events = [];
  const app = express();
  app.use(express.json());
  const providers = createProviderRegistry({ env });
  registerStudioRoutes(app, { route, aiLimit: pass, syncLimit: pass, library, story, storyAI, images, providers, kv: { load: async (k, d) => (store.has(k) ? store.get(k) : d), save: async (k, v) => store.set(k, v) }, logEvent: async (t, d) => events.push([t, d]) });
  return { app, store, events };
}

test("capabilities tell the honest truth: free on, paid tiers off, no AI video, ffmpeg unverified until tested", async () => {
  const { app } = build();
  const r = await request(app, "GET", "/api/studio/capabilities");
  assert.equal(r.status, 200);
  const feat = Object.fromEntries(r.body.features.map((f) => [f.feature, f]));
  assert.equal(feat.studio_graphics.enabled, true);
  assert.equal(feat.studio_ai_images.enabled, false); assert.match(feat.studio_ai_images.reason, /Cloudflare/);
  assert.equal(feat.studio_video_render.enabled, false); assert.match(feat.studio_video_render.reason, /self-test/);
  assert.equal(feat.ai_video_generation.enabled, false); assert.equal(feat.rewarded_ads.enabled, false); assert.equal(feat.priority_processing.enabled, false);
  assert.equal(r.body.tiers.PREMIUM.enabled, false); assert.equal(r.body.methods.ai_video.available, false);
  assert.equal(r.body.workspace, "nova_media"); assert.equal(r.body.ffmpeg, null);
  assert.ok(r.body.notes.some((n) => /none is guaranteed/.test(n)));
});
test("with Cloudflare keys set, AI images become available (nothing else changes)", async () => {
  const { app } = build({ env: { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" } });
  const r = await request(app, "GET", "/api/studio/capabilities");
  assert.equal(r.body.features.find((f) => f.feature === "studio_ai_images").enabled, true);
  assert.equal(r.body.features.find((f) => f.feature === "ai_video_generation").enabled, false);
});
test("the FFmpeg self-test runs, is stored, and unlocks video rendering only if verified", async () => {
  const { app, store, events } = build();
  const r = await request(app, "POST", "/api/studio/diagnostics/ffmpeg", { body: { level: "quick" } });
  assert.equal(r.status, 200);
  assert.ok(r.body.verdict.status);
  assert.deepEqual(store.get("studio_ffmpeg_diag").verdict, r.body.verdict);
  assert.equal(events[0][0], "studio_ffmpeg_selftest");
  const caps = await request(app, "GET", "/api/studio/capabilities");
  const video = caps.body.features.find((f) => f.feature === "studio_video_render");
  assert.equal(video.enabled, r.body.verdict.status === "verified");
  assert.equal(caps.body.ffmpeg.verdict.status, r.body.verdict.status);
});
test("options expose templates, sizes, genres and character choices for the UI", async () => {
  const r = await request(build().app, "GET", "/api/studio/options");
  assert.ok(r.body.templates.includes("carousel")); assert.ok(r.body.sizes.story); assert.ok(r.body.genres.mystery);
  assert.equal(r.body.expressions.length, 8); assert.ok(r.body.fruits.includes("mango")); assert.ok(r.body.relationshipKinds.includes("ex"));
});
test("character art previews render humans, robots and fruit, validate input, and can show the whole expression sheet", async () => {
  const { app } = build();
  const one = await request(app, "POST", "/api/studio/character-art/preview", { body: { appearance: { kind: "fruit", fruit: "pear" }, expression: "sad" } });
  assert.equal(one.status, 200); assert.match(one.body.image, /^data:image\/png;base64,/); assert.equal(one.body.width, 400);
  assert.match(one.body.description, /pear/);
  const sheet = await request(app, "POST", "/api/studio/character-art/preview", { body: { appearance: { kind: "fruit", fruit: "pear" }, sheet: true, name: "Pip" } });
  assert.equal(sheet.body.width, 1040);
  assert.equal((await request(app, "POST", "/api/studio/character-art/preview", { body: { appearance: { kind: "robot" } } })).status, 200);
  assert.equal((await request(app, "POST", "/api/studio/character-art/preview", { body: { appearance: { kind: "dragon" } } })).status, 400);
  assert.equal((await request(app, "POST", "/api/studio/character-art/preview", { body: { appearance: {}, expression: "furious" } })).status, 400);
});
test("graphics: preview without saving, save to the library as a designed graphic, and clear errors", async () => {
  const saved = [];
  const library = { saveAsset: async (a) => { saved.push(a); return { id: `a${saved.length}`, method: a.method, title: a.title }; }, linkAsset: async () => {} };
  const { app } = build({ library });
  const prev = await request(app, "POST", "/api/studio/graphics/render", { body: { template: "quote_card", spec: { quote: "Hello", author: "Mia" }, size: "ig_square", genre: "mystery" } });
  assert.equal(prev.status, 200); assert.equal(prev.body.saved, false); assert.match(prev.body.results[0].preview, /^data:image\/jpeg;base64,/);
  assert.equal(prev.body.results[0].width, 1080); assert.equal(saved.length, 0);
  const keep = await request(app, "POST", "/api/studio/graphics/render", { body: { template: "carousel", spec: { slides: [{ title: "A" }, { title: "B" }] }, save: true, title: "Facts" } });
  assert.equal(keep.status, 201); assert.equal(saved.length, 2); assert.ok(saved.every((a) => a.method === "template_graphic" && a.provider === "nova-templates"));
  assert.equal((await request(app, "POST", "/api/studio/graphics/render", { body: { template: "quote_card", spec: {} } })).status, 400);
  assert.equal((await request(app, "POST", "/api/studio/graphics/render", { body: { template: "nope", spec: {} } })).status, 400);
});
test("graphics can use a saved character by id", async () => {
  const story = { getCharacter: async (id) => (id === "c1" ? { id: "c1", name: "Mango", role: "Drama", seriesId: "s1", appearance: { kind: "fruit", fruit: "mango" } } : null) };
  const { app } = build({ story });
  const ok = await request(app, "POST", "/api/studio/graphics/render", { body: { template: "character_card", spec: { characterId: "c1" } } });
  assert.equal(ok.status, 200);
  assert.equal((await request(app, "POST", "/api/studio/graphics/render", { body: { template: "character_card", spec: { characterId: "zzz" } } })).status, 404);
});
test("AI image route: passes the request through, includes the character look, and reports unavailability with fallbacks", async () => {
  const seen = [];
  const story = { getCharacter: async () => ({ id: "c1", name: "Mia", appearance: { kind: "fruit", fruit: "mango" } }) };
  const images = { generate: async (a) => { seen.push(a); return { assets: [], requested: 1 }; } };
  const { app } = build({ story, images });
  const r = await request(app, "POST", "/api/studio/images/generate", { body: { prompt: "Mia at the beach", characterId: "c1", variations: 2 } });
  assert.equal(r.status, 200); assert.match(seen[0].characterBible, /Mia, a cartoon mango/); assert.equal(seen[0].variations, 2);
  const off = build({ images: { generate: async () => { throw Object.assign(new Error("AI images are not available: CLOUDFLARE_API_TOKEN is not set."), { statusCode: 503 }); } } });
  assert.equal((await request(off.app, "POST", "/api/studio/images/generate", { body: { prompt: "x y z w" } })).status, 503);
});
test("library routes: list, approve, edit licence, upload validation, delete", async () => {
  const calls = [];
  const library = {
    listAssets: async (q) => { calls.push(["list", q]); return [{ id: "a1" }]; }, getAsset: async (id) => (id === "a1" ? { id, status: "draft" } : null),
    updateAsset: async (id, b) => { calls.push(["update", b]); return { id, status: "draft", ...b }; }, setStatus: async (id, status) => { calls.push(["status", status]); return { id, status }; },
    saveAsset: async (a) => { calls.push(["save", a.method, a.license]); return { id: "new" }; }, deleteAsset: async (id) => id === "a1",
  };
  const { app, events } = build({ library });
  assert.deepEqual((await request(app, "GET", "/api/studio/assets?status=approved&seriesId=s1")).body, [{ id: "a1" }]);
  assert.deepEqual(calls[0][1], { status: "approved", method: null, seriesId: "s1", limit: undefined });
  assert.equal((await request(app, "GET", "/api/studio/assets/zzz")).status, 404);
  const patched = await request(app, "PATCH", "/api/studio/assets/a1", { body: { license: "cc0", status: "approved" } });
  assert.equal(patched.body.status, "approved"); assert.deepEqual(calls.filter((c) => c[0] === "update" || c[0] === "status").map((c) => c[0]), ["update", "status"]);
  assert.equal(events.at(-1)[0], "studio_asset_status");
  assert.equal((await request(app, "PATCH", "/api/studio/assets/zzz", { body: { status: "approved" } })).status, 404);
  assert.equal((await request(app, "POST", "/api/studio/assets/upload", { body: { mimeType: "image/png", data: "%%%not base64" } })).status, 400);
  const up = await request(app, "POST", "/api/studio/assets/upload", { body: { mimeType: "image/png", data: Buffer.from("x").toString("base64"), license: "cc0", title: "t" } });
  assert.equal(up.status, 201); assert.deepEqual(calls.find((c) => c[0] === "save"), ["save", "uploaded", "cc0"]);
  assert.equal((await request(app, "DELETE", "/api/studio/assets/a1")).status, 200);
  assert.equal((await request(app, "DELETE", "/api/studio/assets/none")).status, 404);
});
test("story routes: templates, creating from a template, AI helpers need a real cast, and nothing AI-made is saved silently", async () => {
  const created = [];
  const story = {
    createFromTemplate: async (key) => { if (key !== "fruit_drama") { const e = new Error("Unknown template"); e.statusCode = 400; throw e; } created.push(key); return { series: { id: "s1" }, characters: [] }; },
    storyBible: async () => ({ series: { id: "s1" }, characters: [{ id: "c1", name: "A" }], relationships: [], episodes: [], events: [] }),
    nextEpisodeNumber: async () => 1, addEpisode: async (id, e) => ({ id: "e1", ...e }),
  };
  const storyAI = { suggestCast: async () => [{ name: "Pip" }], proposeEpisode: async () => ({ title: "T", logline: "L", beats: [] }) };
  const { app } = build({ story, storyAI });
  const tpl = await request(app, "GET", "/api/studio/series-templates");
  assert.deepEqual(tpl.body.map((t) => t.key).sort(), ["fruit_drama", "life_happens", "mystery_files", "school_diaries"]);
  assert.equal((await request(app, "POST", "/api/studio/series/from-template", { body: { template: "fruit_drama" } })).status, 201);
  assert.equal((await request(app, "POST", "/api/studio/series/from-template", { body: { template: "nope" } })).status, 400);
  const sug = await request(app, "POST", "/api/studio/series/s1/suggest-cast", { body: {} });
  assert.match(sug.body.note, /not saved/);
  assert.equal((await request(app, "POST", "/api/studio/series/s1/episodes/propose", { body: {} })).status, 400); // only one character
  story.storyBible = async () => ({ series: { id: "s1" }, characters: [{ id: "c1", name: "A" }, { id: "c2", name: "B" }], relationships: [], episodes: [], events: [] });
  const preview = await request(app, "POST", "/api/studio/series/s1/episodes/propose", { body: { save: false } });
  assert.equal(preview.status, 200); assert.equal(preview.body.outline.title, "T");
  const saved = await request(app, "POST", "/api/studio/series/s1/episodes/propose", { body: {} });
  assert.equal(saved.status, 201); assert.equal(saved.body.episode.status, "outlined");
});
