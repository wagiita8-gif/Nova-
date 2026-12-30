import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";
import { EXPRESSIONS, FRUITS, validateAppearance, describeAppearance, characterSvg, characterGroup, expressionSheetSvg } from "../../src/studio/characterArt.js";
import { wrapWords, fitText, renderTemplate, adaptToSize, makeThumb, SIZES, TEMPLATES, sizeForPlatform } from "../../src/studio/graphics.js";
import { GENRES } from "../../src/studio/brand.js";

const png = async (svg) => sharp(Buffer.from(svg)).png().toBuffer();
const dims = async (b) => { const m = await sharp(b).metadata(); return [m.width, m.height]; };

test("appearance validation fills defaults and rejects unknown values (never guesses)", () => {
  const a = validateAppearance({ kind: "fruit", fruit: "mango" });
  assert.equal(a.body, "#fb8c00"); assert.equal(a.accessory, "none");
  assert.equal(validateAppearance({}).fruit, "apple");
  assert.equal(validateAppearance({ kind: "robot" }).kind, "robot");
  assert.throws(() => validateAppearance({ kind: "fruit", fruit: "durian" }), /Fruit must be/);
  assert.throws(() => validateAppearance({ accessory: "jetpack" }), /Accessory/);
  assert.throws(() => validateAppearance({ kind: "person", hair: "mohawk" }), /Hair/);
  assert.equal(validateAppearance({ kind: "fruit", body: "javascript:alert(1)" }).body, "#e53935"); // bad colours are ignored, not injected
  assert.throws(() => characterGroup({ kind: "fruit" }, { expression: "furious" }), /Expression must be/);
});
test("a character description for AI prompts reflects the appearance", () => {
  assert.match(describeAppearance({ kind: "fruit", fruit: "pear", accessory: "glasses" }), /pear.*glasses/);
  assert.match(describeAppearance({ kind: "person", hair: "curly" }), /curly/);
  assert.match(describeAppearance({ kind: "silhouette" }), /silhouette/);
});

test("every fruit, person and silhouette renders every expression to a valid image", async () => {
  const looks = [...FRUITS.map((fruit) => ({ kind: "fruit", fruit })), { kind: "person", hair: "long" }, { kind: "person", hair: "curly" }, { kind: "person", hair: "bald" }, { kind: "robot" }, { kind: "silhouette" }];
  for (const look of looks) for (const ex of EXPRESSIONS) {
    const [w, h] = await dims(await png(characterSvg(look, { expression: ex })));
    assert.deepEqual([w, h], [400, 500], `${look.fruit || look.kind}/${ex}`);
  }
});
test("expressions visibly differ, accessories change the drawing, and the same character is pixel-identical every time", async () => {
  const look = { kind: "fruit", fruit: "pear" };
  const imgs = await Promise.all(EXPRESSIONS.map((e) => png(characterSvg(look, { expression: e }))));
  const unique = new Set(imgs.map((b) => b.toString("base64")));
  assert.equal(unique.size, EXPRESSIONS.length, "each expression must look different");
  const again = await png(characterSvg(look, { expression: "happy" }));
  assert.ok(again.equals(imgs[EXPRESSIONS.indexOf("happy")]), "same character + expression = identical image");
  const glasses = await png(characterSvg({ ...look, accessory: "glasses" }, { expression: "happy" }));
  assert.ok(!glasses.equals(again));
  const redPear = await png(characterSvg({ ...look, body: "#ff0000" }, { expression: "happy" }));
  assert.ok(!redPear.equals(again));
});
test("expression sheet shows all eight expressions", async () => {
  const [w, h] = await dims(await png(expressionSheetSvg({ kind: "fruit", fruit: "mango" }, { name: "Mango" })));
  assert.equal(w, 1040); assert.ok(h > 700);
});

test("text layout: wrapping and fitting", () => {
  assert.deepEqual(wrapWords("one two three four", 9), ["one two", "three", "four"]);
  assert.deepEqual(wrapWords("abcdefghij", 4), ["abcd", "efgh", "ij"]);
  assert.deepEqual(wrapWords("", 10), []);
  const short = fitText({ text: "Hi", width: 800, height: 400 });
  const long = fitText({ text: "word ".repeat(60), width: 800, height: 400 });
  assert.ok(short.fontSize > long.fontSize);
  assert.ok(long.lines.length * long.fontSize * long.lineHeight <= 400 || long.truncated);
  const huge = fitText({ text: "x".repeat(5000), width: 300, height: 100 });
  assert.equal(huge.truncated, true); assert.match(huge.lines.at(-1), /…$/);
});

test("every template renders at the exact platform size for every size and genre", async () => {
  const mango = { kind: "fruit", fruit: "mango" };
  const specs = {
    quote_card: { quote: "Never trust a banana.", author: "Mango" },
    poster: { title: "Fruit Drama", subtitle: "Episode 1", characters: [{ appearance: mango, expression: "sad" }] },
    thumbnail: { title: "She left!", characters: [{ appearance: mango, expression: "surprised" }] },
    infographic: { title: "Facts", stats: [{ value: "3", label: "hearts" }, { value: "9", label: "brains" }] },
    episode_card: { seriesTitle: "Fruit Drama", episodeNumber: 2, title: "The Breakup", logline: "Mango finds out.", characters: [{ appearance: mango }] },
    character_card: { name: "Mango", role: "Drama queen", tagline: "Feels loudly.", appearance: mango },
  };
  for (const [name, spec] of Object.entries(specs)) for (const size of Object.keys(SIZES)) {
    const r = await renderTemplate(name, spec, { size, genre: "technology" });
    assert.deepEqual([r.width, r.height], [SIZES[size].width, SIZES[size].height], `${name}/${size}`);
    assert.equal(r.method, "template_graphic"); assert.equal(r.mimeType, "image/png");
  }
  for (const genre of Object.keys(GENRES)) assert.equal((await renderTemplate("quote_card", specs.quote_card, { genre })).width, 1080);
});
test("carousel returns one image per slide; bad input is refused with clear messages", async () => {
  const slides = await renderTemplate("carousel", { slides: [{ title: "3 facts" }, { title: "One", body: "Body text" }, { title: "Follow" }] }, { genre: "mystery" });
  assert.equal(slides.length, 3); assert.equal(slides[1].meta.slide, 2);
  await assert.rejects(() => renderTemplate("carousel", { slides: [{ title: "only one" }] }), /at least two slides/);
  await assert.rejects(() => renderTemplate("quote_card", {}), /"quote" is required/);
  await assert.rejects(() => renderTemplate("infographic", { title: "x", stats: [] }), /stats/);
  await assert.rejects(() => renderTemplate("nope", {}), /Unknown template/);
  await assert.rejects(() => renderTemplate("quote_card", { quote: "x" }, { size: "huge" }), /Unknown size/);
  await assert.rejects(() => renderTemplate("quote_card", { quote: "x" }, { genre: "horror" }), /Unknown genre/);
  assert.deepEqual(TEMPLATES.length, 7);
});
test("template text changes the image, and hostile markup in text cannot break the SVG", async () => {
  const a = await renderTemplate("quote_card", { quote: "Hello world" });
  const b = await renderTemplate("quote_card", { quote: "Goodbye world" });
  assert.ok(!a.data.equals(b.data));
  const evil = await renderTemplate("quote_card", { quote: '</text><script>alert(1)</script><rect width="999999"/>' });
  assert.deepEqual([evil.width, evil.height], [1080, 1350]);
});
test("platform sizing helpers", () => {
  assert.equal(sizeForPlatform("instagram"), "ig_feed"); assert.equal(sizeForPlatform("facebook"), "fb_feed");
  assert.equal(sizeForPlatform("instagram", "story"), "story"); assert.equal(sizeForPlatform("facebook", "landscape"), "fb_landscape");
});

test("adapting existing images to a platform size (crop, or keep whole over a blurred copy) and library thumbnails", async () => {
  const src = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#3366cc" } }).jpeg().toBuffer();
  for (const mode of ["cover", "blur-contain"]) {
    const r = await adaptToSize(src, { width: 1080, height: 1350, mode, format: "jpeg" });
    assert.deepEqual(await dims(r.data), [1080, 1350]); assert.equal(r.mimeType, "image/jpeg");
  }
  const thumb = await makeThumb(src);
  assert.ok((await dims(thumb))[0] <= 480); assert.ok(thumb.length < src.length);
});

test("bundled fonts are really used: with system fonts excluded, text renders with the bundled Inter and not without it", async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const graphics = pathToFileURL(path.join(here, "..", "..", "src", "studio", "graphics.js")).href;
  const script = `import { rasterize } from ${JSON.stringify(graphics)};
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><rect width="400" height="120" fill="#000"/><text x="10" y="85" font-family="Inter" font-weight="900" font-size="80" fill="#fff">NOVA</text></svg>';
    process.stdout.write((await rasterize(svg)).data.toString("base64"));`;
  const run = (env) => spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: path.join(here, "..", ".."), env: { ...process.env, NOVA_FONT_ONLY: "true", ...env }, encoding: "utf8", maxBuffer: 20_000_000 });
  const lit = async (res) => { assert.equal(res.status, 0, res.stderr); const raw = await sharp(Buffer.from(res.stdout, "base64")).greyscale().raw().toBuffer(); return raw.filter((v) => v > 128).length; };
  const withFont = await lit(run({}));
  const noFont = await lit(run({ NOVA_FONT_DIR: path.join(here, "no-such-fonts") }));
  assert.ok(withFont > 3000, `expected bundled text, got ${withFont} lit pixels`);
  assert.ok(noFont < withFont / 5, `without the bundled font text should not render the same (${noFont} vs ${withFont})`);
});
