// Pure logic behind the Studio forms (no React), unit-tested with `node --test`.
export const TEMPLATE_FIELDS = { quote_card: ["quote", "author"], poster: ["title", "subtitle", "characters"], thumbnail: ["title", "characters"], infographic: ["title", "stats"], carousel: ["slides"], episode_card: ["title", "logline", "episodeNumber", "characters"], character_card: ["character"] };
export function buildGraphicSpec(template, f, series) {
  const spec = {};
  for (const field of TEMPLATE_FIELDS[template] || []) {
    if (field === "stats") spec.stats = f.lines.split("\n").map((l) => l.split("|")).filter((p) => p[0]?.trim()).map((p) => ({ value: p[0].trim(), label: (p[1] || "").trim() }));
    else if (field === "slides") spec.slides = f.lines.split("\n").map((l) => l.split("|")).filter((p) => p[0]?.trim()).map((p) => ({ title: p[0].trim(), body: (p[1] || "").trim() }));
    else if (field === "characters") spec.characters = f.characterIds.map((id) => ({ characterId: id, expression: f.expression }));
    else if (field === "character") { spec.characterId = f.characterIds[0]; spec.expression = f.expression; }
    else if (field === "episodeNumber") spec.episodeNumber = Number(f.episodeNumber) || undefined;
    else spec[field] = f[field] || "";
  }
  if (template === "episode_card" && series) spec.seriesTitle = series.title;
  return spec;
}

// AI results arrive late. Find the scene that asked, even if it was moved meanwhile; -1 if it changed or is gone.
export function sceneIndex(scenes, n, asked, keys) {
  const same = (s) => !!s && keys.every((k) => s[k] === asked[k]);
  return same(scenes[n]) ? n : scenes.findIndex(same);
}
