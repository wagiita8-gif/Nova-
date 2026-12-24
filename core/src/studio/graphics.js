// NOVA-designed graphics: SVG templates rendered to PNG with sharp. No provider, no cost. Fully deterministic.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { BRAND, genreStyle, escapeXml as esc, logoSvg, GENRES } from "./brand.js";
import { characterGroup } from "./characterArt.js";

export const SIZES = Object.freeze({
  ig_feed: { width: 1080, height: 1350, label: "Instagram feed (4:5)" },
  ig_square: { width: 1080, height: 1080, label: "Square (1:1)" },
  story: { width: 1080, height: 1920, label: "Story / Reel cover (9:16)" },
  fb_feed: { width: 1080, height: 1350, label: "Facebook feed (4:5)" },
  fb_landscape: { width: 1200, height: 630, label: "Facebook landscape (1.91:1)" },
  thumbnail: { width: 1280, height: 720, label: "Video thumbnail (16:9)" },
});
export const TEMPLATES = ["quote_card", "poster", "thumbnail", "infographic", "carousel", "episode_card", "character_card"];
export const sizeForPlatform = (platform, purpose = "feed") => (purpose === "story" ? "story" : purpose === "landscape" ? (platform === "facebook" ? "fb_landscape" : "thumbnail") : platform === "facebook" ? "fb_feed" : "ig_feed");

// ---------- fonts: bundled Inter (SIL OFL), so text looks the same on any server ----------
const FONT_DIR = process.env.NOVA_FONT_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "fonts");
let fontsConfigured = false;
export function buildFontConf({ fontDir = FONT_DIR, cacheDir, includeSystem = true } = {}) {
  return `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>${includeSystem ? '<include ignore_missing="yes">/etc/fonts/fonts.conf</include>' : ""}<dir>${fontDir}</dir><cachedir>${cacheDir}</cachedir></fontconfig>`;
}
/** Must run before the first text is rendered in this process. Safe to call repeatedly. */
export function ensureFonts() {
  if (fontsConfigured) return;
  fontsConfigured = true;
  try {
    const dir = path.join(os.tmpdir(), "nova-fontconfig");
    fs.mkdirSync(path.join(dir, "cache"), { recursive: true });
    const conf = path.join(dir, "fonts.conf");
    fs.writeFileSync(conf, buildFontConf({ cacheDir: path.join(dir, "cache"), includeSystem: process.env.NOVA_FONT_ONLY !== "true" }));
    process.env.FONTCONFIG_FILE = conf;
  } catch (e) { console.error("Could not configure bundled fonts:", e.message); }
}
ensureFonts();

// ---------- text layout (SVG has no automatic wrapping) ----------
export function wrapWords(text, maxChars) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (let w of words) {
    while (w.length > maxChars) { if (line) { lines.push(line); line = ""; } lines.push(w.slice(0, maxChars)); w = w.slice(maxChars); }
    if (!line) line = w;
    else if (line.length + 1 + w.length <= maxChars) line += ` ${w}`;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}
/** Largest font size (between min and max) whose wrapped text fits the box. Heavy weights are wider, hence charWidth. */
export function fitText({ text, width, height, maxFont = 96, minFont = 22, lineHeight = 1.2, charWidth = 0.58 }) {
  for (let fs = maxFont; fs >= minFont; fs -= 2) {
    const lines = wrapWords(text, Math.max(1, Math.floor(width / (fs * charWidth))));
    if (lines.length * fs * lineHeight <= height) return { fontSize: fs, lines, lineHeight };
  }
  const fs = minFont;
  const lines = wrapWords(text, Math.max(1, Math.floor(width / (fs * charWidth)))).slice(0, Math.max(1, Math.floor(height / (fs * lineHeight))));
  if (lines.length) lines[lines.length - 1] = `${lines[lines.length - 1].replace(/\s*\S{0,3}$/, "")}…`;
  return { fontSize: fs, lines, lineHeight, truncated: true };
}
const textBlock = ({ lines, fontSize, lineHeight, x, y, weight = 900, fill = BRAND.ink, anchor = "start", opacity = 1 }) =>
  `<text font-family="${BRAND.font}" font-weight="${weight}" font-size="${fontSize}" fill="${fill}" text-anchor="${anchor}" opacity="${opacity}">${lines.map((l, i) => `<tspan x="${x}" y="${y + i * fontSize * lineHeight}">${esc(l)}</tspan>`).join("")}</text>`;

function background(w, h, g) {
  const s = genreStyle(g);
  return `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${s.bg[0]}"/><stop offset="1" stop-color="${s.bg[1]}"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#bg)"/>
    <circle cx="${w * 0.9}" cy="${h * 0.12}" r="${Math.min(w, h) * 0.32}" fill="${s.accent}" opacity="0.10"/>
    <circle cx="${w * 0.05}" cy="${h * 0.95}" r="${Math.min(w, h) * 0.26}" fill="${s.accent2}" opacity="0.10"/>`;
}
const footer = (w, h, g) => logoSvg({ x: w * 0.07, y: h - h * 0.075 - 12, height: Math.max(34, h * 0.04), accent: genreStyle(g).accent });
const clip = (v, n) => String(v ?? "").slice(0, n);
const need = (spec, field) => { if (!String(spec?.[field] ?? "").trim()) throw Object.assign(new Error(`"${field}" is required for this template`), { statusCode: 400 }); };
const chars = (spec) => (Array.isArray(spec.characters) ? spec.characters.slice(0, 3) : []);

function charactersRow(list, { cx, baseY, height }) {
  if (!list.length) return "";
  const scale = height / 500;
  const gap = 400 * scale * 0.72;
  const total = gap * (list.length - 1);
  return list.map((c, i) => characterGroup(c.appearance, { expression: c.expression || "neutral", x: cx - total / 2 + i * gap - 200 * scale, y: baseY - height, scale })).join("");
}

const BUILDERS = {
  quote_card(spec, w, h, g) {
    need(spec, "quote");
    const s = genreStyle(g);
    const m = w * 0.1;
    const fit = fitText({ text: clip(spec.quote, 400), width: w - 2 * m, height: h * 0.5, maxFont: 82, minFont: 30 });
    const startY = h * 0.3 + (h * 0.5 - fit.lines.length * fit.fontSize * fit.lineHeight) / 2 + fit.fontSize;
    return `${background(w, h, g)}<text x="${m}" y="${h * 0.24}" font-family="${BRAND.font}" font-weight="900" font-size="${w * 0.22}" fill="${s.accent}" opacity="0.85">“</text>
      ${textBlock({ ...fit, x: m, y: startY })}
      ${spec.author ? `<rect x="${m}" y="${h * 0.8 - 78}" width="${w * 0.12}" height="6" fill="${s.accent}"/>${textBlock({ lines: [clip(spec.author, 60)], fontSize: Math.round(w * 0.036), lineHeight: 1.2, x: m, y: h * 0.8, weight: 700, fill: s.accent })}` : ""}
      ${footer(w, h, g)}`;
  },
  poster(spec, w, h, g) {
    need(spec, "title");
    const s = genreStyle(g);
    const m = w * 0.08;
    const t = fitText({ text: clip(spec.title, 120).toUpperCase(), width: w - 2 * m, height: h * 0.26, maxFont: 120, minFont: 38, lineHeight: 1.08 });
    const sub = spec.subtitle ? fitText({ text: clip(spec.subtitle, 200), width: w - 2 * m, height: h * 0.1, maxFont: 44, minFont: 22 }) : null;
    const list = chars(spec);
    return `${background(w, h, g)}<rect x="${m}" y="${h * 0.07}" width="${w * 0.14}" height="8" fill="${s.accent}"/>
      ${textBlock({ ...t, x: m, y: h * 0.07 + 40 + t.fontSize })}
      ${sub ? textBlock({ ...sub, x: m, y: h * 0.07 + 70 + t.lines.length * t.fontSize * t.lineHeight + sub.fontSize, weight: 500, fill: "#e2e8f0" }) : ""}
      ${charactersRow(list, { cx: w / 2, baseY: h * 0.9, height: h * (list.length ? 0.42 : 0) })}${footer(w, h, g)}`;
  },
  thumbnail(spec, w, h, g) {
    need(spec, "title");
    const s = genreStyle(g);
    const list = chars(spec);
    const textW = list.length ? w * 0.56 : w * 0.84;
    const t = fitText({ text: clip(spec.title, 80).toUpperCase(), width: textW, height: h * 0.6, maxFont: 140, minFont: 44, lineHeight: 1.05 });
    return `${background(w, h, g)}<rect x="0" y="0" width="${w * 0.018}" height="${h}" fill="${s.accent}"/>
      ${textBlock({ ...t, x: w * 0.06, y: h * 0.2 + t.fontSize })}
      ${charactersRow(list, { cx: w * 0.78, baseY: h * 1.02, height: h * 0.92 })}${logoSvg({ x: w * 0.06, y: h * 0.86, height: 40, accent: s.accent })}`;
  },
  infographic(spec, w, h, g) {
    need(spec, "title");
    const s = genreStyle(g);
    const stats = (Array.isArray(spec.stats) ? spec.stats : []).slice(0, 5).filter((x) => x && String(x.value ?? "").trim());
    if (!stats.length) throw Object.assign(new Error('"stats" needs at least one { value, label }'), { statusCode: 400 });
    const m = w * 0.08;
    const t = fitText({ text: clip(spec.title, 100), width: w - 2 * m, height: h * 0.16, maxFont: 72, minFont: 34 });
    const top = h * 0.07 + t.fontSize + t.lines.length * t.fontSize * t.lineHeight;
    const rowH = (h * 0.82 - top) / stats.length;
    const rows = stats.map((st, i) => {
      const y = top + i * rowH;
      const vf = Math.min(rowH * 0.5, 110);
      return `<rect x="${m}" y="${y + rowH * 0.1}" width="${w - 2 * m}" height="${rowH * 0.8}" rx="22" fill="#ffffff" opacity="0.08"/>
        <text x="${m + 28}" y="${y + rowH * 0.62}" font-family="${BRAND.font}" font-weight="900" font-size="${vf}" fill="${s.accent}">${esc(clip(st.value, 12))}</text>
        <text x="${m + 28 + Math.min(String(st.value).length, 12) * vf * 0.62 + 24}" y="${y + rowH * 0.6}" font-family="${BRAND.font}" font-weight="700" font-size="${Math.min(rowH * 0.28, 44)}" fill="#fff">${esc(clip(st.label, 40))}</text>`;
    }).join("");
    return `${background(w, h, g)}${textBlock({ ...t, x: m, y: h * 0.07 + t.fontSize })}${rows}${footer(w, h, g)}`;
  },
  episode_card(spec, w, h, g) {
    need(spec, "title");
    const s = genreStyle(g);
    const m = w * 0.08;
    const list = chars(spec);
    const t = fitText({ text: clip(spec.title, 90), width: w - 2 * m, height: h * 0.2, maxFont: 92, minFont: 36, lineHeight: 1.1 });
    const label = `${clip(spec.seriesTitle, 40).toUpperCase()}${spec.episodeNumber ? `  ·  EPISODE ${Number(spec.episodeNumber) || ""}` : ""}`;
    const log = spec.logline ? fitText({ text: clip(spec.logline, 220), width: w - 2 * m, height: h * 0.12, maxFont: 40, minFont: 22 }) : null;
    return `${background(w, h, g)}${textBlock({ lines: [label], fontSize: Math.round(w * 0.032), lineHeight: 1.2, x: m, y: h * 0.09, weight: 800, fill: s.accent })}
      ${textBlock({ ...t, x: m, y: h * 0.09 + 30 + t.fontSize })}
      ${log ? textBlock({ ...log, x: m, y: h * 0.09 + 50 + t.fontSize + t.lines.length * t.fontSize * t.lineHeight + log.fontSize, weight: 500, fill: "#e2e8f0" }) : ""}
      ${charactersRow(list, { cx: w / 2, baseY: h * 0.9, height: h * (list.length ? 0.44 : 0) })}${footer(w, h, g)}`;
  },
  character_card(spec, w, h, g) {
    need(spec, "name");
    const s = genreStyle(g);
    const m = w * 0.08;
    const nameFit = fitText({ text: clip(spec.name, 40).toUpperCase(), width: w - 2 * m, height: h * 0.1, maxFont: 100, minFont: 40 });
    return `${background(w, h, g)}${characterGroup(spec.appearance, { expression: spec.expression || "happy", x: w / 2 - (400 * (h * 0.55) / 500) / 2, y: h * 0.12, scale: (h * 0.55) / 500 })}
      ${textBlock({ ...nameFit, x: m, y: h * 0.72 + nameFit.fontSize })}
      ${spec.role ? textBlock({ lines: [clip(spec.role, 70)], fontSize: Math.round(w * 0.04), lineHeight: 1.2, x: m, y: h * 0.72 + nameFit.fontSize + 54, weight: 700, fill: s.accent }) : ""}
      ${spec.tagline ? textBlock({ lines: wrapWords(clip(spec.tagline, 140), 34), fontSize: Math.round(w * 0.032), lineHeight: 1.25, x: m, y: h * 0.72 + nameFit.fontSize + 110, weight: 500, fill: "#e2e8f0" }) : ""}
      ${footer(w, h, g)}`;
  },
};
// carousel slides reuse the poster/quote style
function carouselSlide(slide, index, total, w, h, g) {
  const s = genreStyle(g);
  const m = w * 0.09;
  const kind = slide.kind || (index === 0 ? "cover" : index === total - 1 ? "outro" : "content");
  const title = clip(slide.title, 100);
  const t = fitText({ text: kind === "cover" ? title.toUpperCase() : title, width: w - 2 * m, height: h * (kind === "cover" ? 0.4 : 0.22), maxFont: kind === "cover" ? 110 : 70, minFont: 34, lineHeight: 1.1 });
  const body = slide.body ? fitText({ text: clip(slide.body, 500), width: w - 2 * m, height: h * 0.42, maxFont: 46, minFont: 24, charWidth: 0.52 }) : null;
  const dots = Array.from({ length: total }, (_, i) => `<circle cx="${w / 2 - (total - 1) * 16 + i * 32}" cy="${h * 0.955}" r="${i === index ? 9 : 6}" fill="${i === index ? s.accent : "#ffffff"}" opacity="${i === index ? 1 : 0.4}"/>`).join("");
  return `${background(w, h, g)}<rect x="${m}" y="${h * 0.09}" width="${w * 0.12}" height="8" fill="${s.accent}"/>
    ${textBlock({ ...t, x: m, y: h * 0.09 + 40 + t.fontSize })}
    ${body ? textBlock({ ...body, x: m, y: h * 0.09 + 80 + t.lines.length * t.fontSize * t.lineHeight + body.fontSize, weight: 500, fill: "#f1f5f9" }) : ""}
    ${kind === "outro" ? textBlock({ lines: ["Follow for more"], fontSize: Math.round(w * 0.05), lineHeight: 1.2, x: m, y: h * 0.82, weight: 800, fill: s.accent }) : ""}
    ${index === 0 || kind === "outro" ? logoSvg({ x: m, y: h * 0.86, height: 44, accent: s.accent }) : ""}${dots}`;
}

export const wrapSvg = (inner, w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;

export async function rasterize(svg) {
  ensureFonts();
  const data = await sharp(Buffer.from(svg)).png().toBuffer();
  const meta = await sharp(data).metadata();
  return { data, width: meta.width, height: meta.height };
}

/** Render one template. Returns a result (or an array for "carousel"). Method is always "template_graphic". */
export async function renderTemplate(template, spec = {}, { size = "ig_feed", genre = "entertainment" } = {}) {
  if (!TEMPLATES.includes(template)) throw Object.assign(new Error(`Unknown template "${template}". Use one of: ${TEMPLATES.join(", ")}`), { statusCode: 400 });
  if (!SIZES[size]) throw Object.assign(new Error(`Unknown size "${size}". Use one of: ${Object.keys(SIZES).join(", ")}`), { statusCode: 400 });
  if (!GENRES[genre]) throw Object.assign(new Error(`Unknown genre "${genre}". Use one of: ${Object.keys(GENRES).join(", ")}`), { statusCode: 400 });
  const { width: w, height: h } = SIZES[size];
  const meta = { template, genre, size };
  if (template === "carousel") {
    const slides = (Array.isArray(spec.slides) ? spec.slides : []).slice(0, 10).filter((s) => s && String(s.title ?? "").trim());
    if (slides.length < 2) throw Object.assign(new Error('"slides" needs at least two slides with a title'), { statusCode: 400 });
    const out = [];
    for (const [i, sl] of slides.entries()) out.push({ ...(await rasterize(wrapSvg(carouselSlide(sl, i, slides.length, w, h, genre), w, h))), mimeType: "image/png", method: "template_graphic", meta: { ...meta, slide: i + 1, of: slides.length } });
    return out;
  }
  return { ...(await rasterize(wrapSvg(BUILDERS[template](spec, w, h, genre), w, h))), mimeType: "image/png", method: "template_graphic", meta };
}

/** Fit an existing image to a platform size. "cover" crops; "blur-contain" keeps the whole image over a soft blurred copy. */
export async function adaptToSize(buffer, { width, height, mode = "cover", format = "png" }) {
  const encode = (img) => (format === "jpeg" ? img.jpeg({ quality: 90 }) : img.png()).toBuffer();
  if (mode === "blur-contain") {
    const bg = await sharp(buffer).resize(width, height, { fit: "cover" }).blur(28).modulate({ brightness: 0.7 }).toBuffer();
    const fg = await sharp(buffer).resize(width, height, { fit: "inside" }).toBuffer();
    return { data: await encode(sharp(bg).composite([{ input: fg, gravity: "centre" }])), width, height, mimeType: format === "jpeg" ? "image/jpeg" : "image/png" };
  }
  return { data: await encode(sharp(buffer).resize(width, height, { fit: "cover", position: "centre" })), width, height, mimeType: format === "jpeg" ? "image/jpeg" : "image/png" };
}

/** Small JPEG preview for the library grid. */
export async function makeThumb(buffer, width = 480) {
  return sharp(buffer).resize({ width, withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
}
