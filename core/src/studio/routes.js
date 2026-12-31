// All /api/studio/* routes. Everything sits behind the existing API-key gate and rate limits.
import { METHODS } from "./methods.js";
import { TIERS, TIER_LIMITS, WORKSPACES, allFeatureStatuses } from "./flags.js";
import { GENRES } from "./brand.js";
import { TEMPLATES, SIZES, renderTemplate, makeThumb, rasterize } from "./graphics.js";
import { characterSvg, expressionSheetSvg, describeAppearance, validateAppearance, EXPRESSIONS, FRUITS, KINDS, ACCESSORIES, HAIR_STYLES } from "./characterArt.js";
import { SERIES_TEMPLATES, RELATIONSHIP_KINDS, characterBible } from "./story-schema.js";
import { runDiagnostics } from "./diagnostics.js";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const dataUrl = (buf, mime = "image/png") => `data:${mime};base64,${buf.toString("base64")}`;

export function registerStudioRoutes(app, s) {
  const { route, aiLimit, syncLimit, videos, library, story, storyAI, images, providers, kv, logEvent } = s;
  const DIAG_KEY = "studio_ffmpeg_diag";
  let diagRunning = false;

  async function flagContext() {
    const diag = await kv.load(DIAG_KEY, null);
    return { workspace: WORKSPACES.NOVA_MEDIA, imageAvailable: providers.image.cloudflare.available(), ffmpegVerified: diag?.verdict?.status === "verified", videoProviderAvailable: false, diag };
  }

  app.get("/api/studio/capabilities", route(async (req, res) => {
    const ctx = await flagContext();
    res.json({
      workspace: ctx.workspace,
      tiers: Object.fromEntries(Object.entries(TIERS).map(([k, v]) => [k, { ...v, limits: TIER_LIMITS[k] }])),
      features: allFeatureStatuses(ctx),
      methods: Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, { label: v.label, available: k === "puppet_animation" ? v.available && ctx.ffmpegVerified : v.available }])),
      providers: providers.status(),
      ffmpeg: ctx.diag ? { at: ctx.diag.at, source: ctx.diag.ffmpeg?.source, version: ctx.diag.ffmpeg?.version, verdict: ctx.diag.verdict, limits: ctx.diag.limits } : null,
      notes: [
        "Free launch: provider allowances can change or end; none is guaranteed.",
        "Medium (ad-supported) and Premium are planned only. No payment or advertising code exists.",
        "AI-generated video footage is not available. Assembled videos and animated scenes will always be labelled as what they are.",
      ],
    });
  }));

  app.post("/api/studio/diagnostics/ffmpeg", syncLimit, route(async (req, res) => {
    if (diagRunning) throw httpError(409, "A self-test is already running.");
    diagRunning = true;
    try {
      const level = req.body?.level === "standard" ? "standard" : "quick";
      const diag = await runDiagnostics({ level });
      await kv.save(DIAG_KEY, diag);
      await logEvent("studio_ffmpeg_selftest", { status: diag.verdict.status, level });
      res.json(diag);
    } finally { diagRunning = false; }
  }));

  app.get("/api/studio/videos", route(async (req, res) => res.json(await videos.list(req.userId))));
  app.post("/api/studio/videos/repair-frame-rate", syncLimit, route(async (req, res) => res.status(202).json(await videos.repairExisting(req.userId))));
  app.post("/api/studio/videos", syncLimit, route(async (req, res) => res.status(202).json(await videos.create(req.body || {}))));
  app.get("/api/studio/videos/:id", route(async (req, res) => res.json(await videos.file(req.params.id, req.userId))));

  app.get("/api/studio/options", route(async (req, res) => res.json({
    templates: TEMPLATES, sizes: Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, v.label])),
    genres: Object.fromEntries(Object.entries(GENRES).map(([k, v]) => [k, v.label])),
    expressions: EXPRESSIONS, fruits: FRUITS, kinds: KINDS, accessories: ACCESSORIES, hair: HAIR_STYLES, relationshipKinds: RELATIONSHIP_KINDS,
  })));

  // ---------- characters: preview, sheet, save to library ----------
  app.post("/api/studio/character-art/preview", route(async (req, res) => {
    const appearance = validateAppearance(req.body?.appearance || {});
    const sheet = req.body?.sheet === true;
    const expression = req.body?.expression || "neutral";
    if (!sheet && !EXPRESSIONS.includes(expression)) throw httpError(400, `Expression must be one of: ${EXPRESSIONS.join(", ")}`);
    const svg = sheet ? expressionSheetSvg(appearance, { name: String(req.body?.name || "").slice(0, 40) }) : characterSvg(appearance, { expression });
    const png = await rasterize(svg);
    res.json({ image: dataUrl(png.data), width: png.width, height: png.height, description: describeAppearance(appearance), method: "template_graphic" });
  }));
  app.post("/api/studio/characters/:id/art", route(async (req, res) => {
    const c = await story.getCharacter(req.params.id);
    if (!c) throw httpError(404, "Character not found");
    const sheet = req.body?.sheet === true;
    const expression = req.body?.expression || "neutral";
    if (!sheet && !EXPRESSIONS.includes(expression)) throw httpError(400, `Expression must be one of: ${EXPRESSIONS.join(", ")}`);
    const png = await rasterize(sheet ? expressionSheetSvg(c.appearance, { name: c.name }) : characterSvg(c.appearance, { expression }));
    if (req.body?.save === false) return res.json({ image: dataUrl(png.data), width: png.width, height: png.height });
    const asset = await library.saveAsset({ method: "template_graphic", provider: "nova-character-kit", title: `${c.name} ${sheet ? "expression sheet" : req.body?.expression || "neutral"}`, mimeType: "image/png", data: png.data, meta: { characterId: c.id, sheet } });
    await library.linkAsset({ assetId: asset.id, seriesId: c.seriesId, characterId: c.id, role: sheet ? "expression_sheet" : "character_art" });
    res.status(201).json(asset);
  }));

  // ---------- designed graphics ----------
  async function resolveCharacters(spec) {
    const out = { ...spec };
    const one = async (c) => (c?.characterId ? { appearance: (await story.getCharacter(c.characterId))?.appearance, expression: c.expression } : c);
    if (Array.isArray(spec.characters)) out.characters = (await Promise.all(spec.characters.slice(0, 3).map(one))).filter((c) => c?.appearance);
    if (spec.characterId) { const c = await story.getCharacter(spec.characterId); if (!c) throw httpError(404, "Character not found"); out.appearance = c.appearance; out.name = out.name || c.name; out.role = out.role || c.role; }
    return out;
  }
  app.post("/api/studio/graphics/render", route(async (req, res) => {
    const { template, size = "ig_feed", genre = "entertainment", save = false, title, seriesId = null, episodeId = null } = req.body || {};
    const spec = await resolveCharacters(req.body?.spec || {});
    const rendered = await renderTemplate(template, spec, { size, genre });
    const list = Array.isArray(rendered) ? rendered : [rendered];
    const out = [];
    for (const r of list) {
      if (save) {
        const asset = await library.saveAsset({ method: "template_graphic", provider: "nova-templates", title: title || `${template} ${r.meta.slide ? `(slide ${r.meta.slide})` : ""}`.trim(), mimeType: r.mimeType, data: r.data, meta: r.meta });
        if (seriesId || episodeId) await library.linkAsset({ assetId: asset.id, seriesId, episodeId, role: template });
        out.push(asset);
      } else out.push({ preview: dataUrl(await makeThumb(r.data, 640), "image/jpeg"), width: r.width, height: r.height, method: r.method, meta: r.meta });
    }
    res.status(save ? 201 : 200).json({ saved: !!save, results: out });
  }));

  // ---------- AI images (free provider, capped) ----------
  app.post("/api/studio/images/generate", aiLimit, route(async (req, res) => {
    const b = req.body || {};
    let characterBibleText = "";
    if (b.characterId) { const c = await story.getCharacter(b.characterId); if (!c) throw httpError(404, "Character not found"); characterBibleText = `${c.name}, ${describeAppearance(c.appearance)}`; }
    res.json(await images.generate({ prompt: b.prompt, variations: b.variations, genre: b.genre, characterBible: characterBibleText, seriesId: b.seriesId || null, characterId: b.characterId || null, title: b.title }));
  }));

  // ---------- library ----------
  app.get("/api/studio/assets", route(async (req, res) => res.json(await library.listAssets({ status: req.query.status || null, method: req.query.method || null, seriesId: req.query.seriesId || null, limit: req.query.limit }))));
  app.get("/api/studio/assets/:id", route(async (req, res) => { const a = await library.getAsset(req.params.id); if (!a) throw httpError(404, "Asset not found"); res.json(a); }));
  app.post("/api/studio/assets/upload", route(async (req, res) => {
    const b = req.body || {};
    if (typeof b.data !== "string" || !BASE64.test(b.data)) throw httpError(400, "The image data is missing or not valid base64.");
    res.status(201).json(await library.saveAsset({ method: "uploaded", provider: "upload", title: b.title, license: b.license, attribution: b.attribution, sourceUrl: b.sourceUrl, mimeType: b.mimeType, data: Buffer.from(b.data, "base64") }));
  }));
  app.patch("/api/studio/assets/:id", route(async (req, res) => {
    let a = await library.getAsset(req.params.id);
    if (!a) throw httpError(404, "Asset not found");
    if (req.body?.title !== undefined || req.body?.license !== undefined || req.body?.attribution !== undefined) a = await library.updateAsset(req.params.id, req.body);
    if (req.body?.status !== undefined) { a = await library.setStatus(req.params.id, req.body.status); await logEvent("studio_asset_status", { id: a.id, status: a.status }); }
    res.json(a);
  }));
  app.delete("/api/studio/assets/:id", route(async (req, res) => { if (!(await library.deleteAsset(req.params.id))) throw httpError(404, "Asset not found"); res.json({ deleted: true }); }));

  // ---------- stories ----------
  app.get("/api/studio/series-templates", route(async (req, res) => res.json(Object.entries(SERIES_TEMPLATES).map(([key, t]) => ({ key, title: t.series.title, genre: t.series.genre, audience: t.series.audience, premise: t.series.premise, cast: t.characters.map((c) => c.name) })))));
  app.post("/api/studio/series/from-template", route(async (req, res) => res.status(201).json(await story.createFromTemplate(String(req.body?.template || "")))));
  app.get("/api/studio/series", route(async (req, res) => res.json(await story.listSeries())));
  app.post("/api/studio/series", route(async (req, res) => res.status(201).json(await story.createSeries(req.body || {}))));
  app.get("/api/studio/series/:id", route(async (req, res) => res.json(await story.storyBible(req.params.id))));
  app.patch("/api/studio/series/:id", route(async (req, res) => res.json(await story.updateSeries(req.params.id, req.body || {}))));
  app.delete("/api/studio/series/:id", route(async (req, res) => { if (!(await story.archiveSeries(req.params.id))) throw httpError(404, "Series not found"); res.json({ archived: true }); }));
  app.post("/api/studio/series/:id/characters", route(async (req, res) => res.status(201).json(await story.addCharacter(req.params.id, req.body || {}))));
  app.patch("/api/studio/characters/:id", route(async (req, res) => res.json(await story.updateCharacter(req.params.id, req.body || {}))));
  app.delete("/api/studio/characters/:id", route(async (req, res) => { if (!(await story.retireCharacter(req.params.id))) throw httpError(404, "Character not found"); res.json({ retired: true }); }));
  app.post("/api/studio/series/:id/relationships", route(async (req, res) => res.status(201).json(await story.addRelationship(req.params.id, req.body || {}))));
  app.delete("/api/studio/relationships/:id", route(async (req, res) => { if (!(await story.removeRelationship(req.params.id))) throw httpError(404, "Relationship not found"); res.json({ removed: true }); }));
  app.post("/api/studio/series/:id/episodes", route(async (req, res) => res.status(201).json(await story.addEpisode(req.params.id, req.body || {}))));
  app.get("/api/studio/episodes/:id", route(async (req, res) => { const e = await story.getEpisode(req.params.id); if (!e) throw httpError(404, "Episode not found"); res.json(e); }));
  app.patch("/api/studio/episodes/:id", route(async (req, res) => res.json(await story.setEpisodeStatus(req.params.id, req.body?.status))));
  app.post("/api/studio/series/:id/events", route(async (req, res) => { await story.addEvent(req.params.id, req.body || {}); res.status(201).json({ ok: true }); }));

  // ---------- AI story help (validated, never saved without your action) ----------
  app.post("/api/studio/series/:id/suggest-cast", aiLimit, route(async (req, res) => {
    const bible = await story.storyBible(req.params.id);
    res.json({ suggestions: await storyAI.suggestCast({ series: bible.series, existing: bible.characters, count: Number(req.body?.count) || 4 }), note: "Suggestions are not saved. Add the ones you like." });
  }));
  app.post("/api/studio/series/:id/episodes/propose", aiLimit, route(async (req, res) => {
    const bible = await story.storyBible(req.params.id);
    if (bible.characters.length < 2) throw httpError(400, "Add at least two characters before proposing episodes.");
    const number = await story.nextEpisodeNumber(req.params.id);
    const outline = await storyAI.proposeEpisode({ ...bible, number });
    if (req.body?.save === false) return res.json({ number, outline });
    const episode = await story.addEpisode(req.params.id, { number, title: outline.title, logline: outline.logline, status: "outlined", outline });
    res.status(201).json({ episode });
  }));
  app.post("/api/studio/episodes/:id/script", aiLimit, route(async (req, res) => {
    const episode = await story.getEpisode(req.params.id);
    if (!episode) throw httpError(404, "Episode not found");
    const bible = await story.storyBible(episode.seriesId);
    const { script, flags } = await storyAI.draftScript({ ...bible, episode, maxSeconds: Math.min(Number(req.body?.maxSeconds) || 90, 180) });
    res.json(await story.saveScript(episode.id, { script, flags }));
  }));
}
export { characterBible };
