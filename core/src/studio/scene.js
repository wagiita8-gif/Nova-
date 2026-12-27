// Scene projects. One frameSvg() draws both the preview and the exported video.
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { synthMusic } from "./video.js";
import { characterGroup, EXPRESSIONS, FRUITS, POSES, ACCESSORIES } from "./characterArt.js";

export const W = 540, H = 960, FPS = 12, MAX_SECONDS = 90;
export const FORMATS = { "9:16": [540, 960], "1:1": [720, 720], "16:9": [960, 540] };
const text = (v, n) => String(v ?? "").slice(0, n);
const bad = (m, s = 400) => Object.assign(new Error(m), { statusCode: s });
const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== "" && v !== null ? +v : d));
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
const pick = (v, list) => (list.includes(v) ? v : list[0]);
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const point = (p, d) => ({ x: num(p?.x, d.x, -W, 2 * W), y: num(p?.y, d.y, -H, 2 * H) });

export function cleanDoc(doc) {
  const scenes = (doc?.scenes || []).slice(0, 12).map((s) => ({
    seconds: num(s.seconds, 3, 1, 15),
    narration: text(s.narration, 250), caption: text(s.caption, 120), visualPrompt: text(s.visualPrompt, 500),
    visualId: text(s.visualId, 80), audioId: text(s.audioId, 80), audioSeconds: num(s.audioSeconds, 0, 0, 30), zoom: !!s.zoom,
    transition: pick(s.transition, ["cut", "fade", "slide"]),
    background: color(s.background, "#1d3557"),
    layers: (s.layers || []).slice(0, 8).map((l) => {
      const type = pick(l.type, ["text", "character", "image"]);
      const from = point(l.from, { x: 70, y: 300 });
      const base = { type, from, to: point(l.to, from), scale: num(l.scale, 1, 0.1, 3) };
      if (type === "text") return { ...base, text: String(l.text ?? "").slice(0, 60), color: color(l.color, "#ffffff") };
      if (type === "image") return { ...base, assetId: String(l.assetId ?? "") };
      return { ...base, accessory: pick(l.accessory, ACCESSORIES), body: color(l.body, undefined), accent: color(l.accent, undefined), fruit: pick(l.fruit, FRUITS), expression: pick(l.expression, EXPRESSIONS), pose: pick(l.pose, POSES) };
    }),
  }));
  if (!scenes.length) throw bad("Add at least one scene.");
  if (scenes.reduce((n, s) => n + s.seconds, 0) > MAX_SECONDS) throw bad(`Keep the video to ${MAX_SECONDS} seconds or less.`);
  return {
    scenes, format: pick(doc.format, Object.keys(FORMATS)), style: text(doc.style, 200), captions: doc.captions !== false,
    music: pick(doc.music, ["calm", "off"]), musicVolume: num(doc.musicVolume, 0.3, 0, 1), voice: text(doc.voice, 40) || "Kore",
  };
}

function captionSvg(words, w, h) {
  const size = 30, per = Math.floor((w - 60) / (size * 0.58)), lines = [""];
  for (const word of words.split(/\s+/).filter(Boolean)) {
    const i = lines.length - 1, next = `${lines[i]} ${word}`.trim();
    if (next.length > per && lines[i]) lines.push(word); else lines[i] = next;
  }
  const shown = lines.slice(0, 4), top = h - 70 - shown.length * 38;
  return `<rect x="20" y="${top - 12}" width="${w - 40}" height="${shown.length * 38 + 22}" rx="14" fill="#000" opacity="0.6"/>` +
    shown.map((l, n) => `<text x="${w / 2}" y="${top + 26 + n * 38}" text-anchor="middle" font-family="Inter,sans-serif" font-weight="bold" font-size="${size}" fill="#fff">${esc(l)}</text>`).join("");
}

export const duration = (doc) => doc.scenes.reduce((n, s) => n + s.seconds, 0);

export function frameSvg(doc, t, images = {}) {
  let i = 0, local = t;
  while (i < doc.scenes.length - 1 && local >= doc.scenes[i].seconds) local -= doc.scenes[i++].seconds;
  const s = doc.scenes[i], p = Math.min(1, Math.max(0, local / s.seconds)), ease = p * p * (3 - 2 * p);
  const body = s.layers.map((l) => {
    const x = l.from.x + (l.to.x - l.from.x) * ease;
    let y = l.from.y + (l.to.y - l.from.y) * ease;
    if (l.type === "text") return `<text x="${x}" y="${y}" font-family="sans-serif" font-weight="bold" font-size="${40 * l.scale}" fill="${l.color}">${esc(l.text)}</text>`;
    if (l.type === "image") return images[l.assetId] ? `<image x="${x}" y="${y}" width="${400 * l.scale}" height="${400 * l.scale}" href="${images[l.assetId]}"/>` : "";
    y += Math.sin(local * Math.PI * (l.pose === "walking" ? 4 : 1)) * (l.pose === "walking" ? 12 : 4); // step bounce / breathing
    const blink = l.expression === "neutral" && local % 2.5 > 2.35;
    return characterGroup({ kind: "fruit", fruit: l.fruit, accessory: l.accessory, body: l.body, accent: l.accent }, { expression: l.expression, blink, pose: l.pose, x, y, scale: l.scale });
  }).join("");
  const [w, h] = FORMATS[doc.format] || FORMATS["9:16"];
  const z = s.zoom ? 1 + 0.08 * p : 1;
  const visual = images[s.visualId] ? `<image x="${(w - w * z) / 2}" y="${(h - h * z) / 2}" width="${w * z}" height="${h * z}" preserveAspectRatio="xMidYMid slice" href="${images[s.visualId]}"/>` : "";
  const words = doc.captions === false ? "" : s.caption || s.narration || "";
  // Transitions run over the first 0.4 s of every scene after the first.
  const tr = i > 0 ? Math.min(1, local / 0.4) : 1;
  const shift = s.transition === "slide" ? (1 - tr) * w : 0;
  const veil = s.transition === "fade" && tr < 1 ? `<rect width="${w}" height="${h}" fill="#000" opacity="${1 - tr}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/><g transform="translate(${shift} 0)"><rect width="${w}" height="${h}" fill="${s.background}"/>${visual}${body}${words ? captionSvg(words, w, h) : ""}</g>${veil}</svg>`;
}

/** One mono WAV for the whole video: music bed plus each scene's narration at its start time. */
export function mixAudio(doc, narrations = {}) {
  const music = doc.music !== "off" && doc.musicVolume > 0, voiced = doc.scenes.some((s) => narrations[s.audioId]);
  if (!music && !voiced) return null;
  const rate = 24000, total = duration(doc);
  const out = synthMusic(total, rate);
  const n = (out.length - 44) / 2;
  for (let i = 0; i < n; i++) out.writeInt16LE(music ? Math.round(out.readInt16LE(44 + i * 2) * doc.musicVolume) : 0, 44 + i * 2);
  let start = 0;
  for (const s of doc.scenes) {
    const a = narrations[s.audioId];
    if (a) {
      const from = Math.round(start * rate), len = Math.floor((a.pcm.length / 2) * (rate / a.rate));
      for (let i = 0; i < len && from + i < n; i++) {
        const v = out.readInt16LE(44 + (from + i) * 2) + a.pcm.readInt16LE(Math.floor(i * a.rate / rate) * 2);
        out.writeInt16LE(Math.max(-32768, Math.min(32767, v)), 44 + (from + i) * 2);
      }
    }
    start += s.seconds;
  }
  return out;
}

export async function encode({ ffmpeg, doc, images, narrations, out, rasterize, onProgress = () => {} }) {
  const wav = mixAudio(doc, narrations), wavFile = `${out}.wav`;
  if (wav) await fs.writeFile(wavFile, wav);
  const child = spawn(ffmpeg, ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", ...(wav ? ["-i", wavFile] : []), "-c:v", "libx264", "-preset", "ultrafast", "-threads", "1", "-pix_fmt", "yuv420p", ...(wav ? ["-c:a", "aac", "-b:a", "96k"] : []), "-t", String(duration(doc)), "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "pipe"], timeout: 900000 });
  let log = "";
  child.stderr.on("data", (d) => { log = (log + d).slice(-300); });
  const done = new Promise((res, rej) => { child.on("error", rej); child.on("close", (c) => (c === 0 ? res() : rej(new Error(`FFmpeg failed (${c}): ${log}`)))); });
  done.catch(() => {});
  child.stdin.on("error", () => {});
  try {
    const frames = Math.round(duration(doc) * FPS);
    let lastSvg, lastPng;
    for (let f = 0; f < frames; f++) {
      const svg = frameSvg(doc, f / FPS, images);
      if (svg !== lastSvg) { lastSvg = svg; lastPng = await rasterize(svg); } // still frames are drawn once
      if (!child.stdin.write(lastPng)) await Promise.race([new Promise((r) => child.stdin.once("drain", r)), done]);
      onProgress(Math.round((f / frames) * 95));
    }
  } catch (e) { child.kill(); throw e; }
  child.stdin.end();
  await done;
}

export const SCENE_PROJECTS_TABLE = "nova_scene_projects";

export function createProjects({ db, library, videos, rasterize, userImages, narration }) {
  let ready;
  const ensure = () => (ready ||= (async () => {
    // Personal-manager projects use nova_projects with a numeric ID and status fields.
    // Scene documents have a different schema and must never share that table.
    await db.query(`create table if not exists ${SCENE_PROJECTS_TABLE} (
      id text primary key, title text not null, doc jsonb not null,
      owner_id text not null default 'owner', updated_at timestamptz not null default now()
    )`);
    // Preserve scene projects created by older builds, but only when the legacy table
    // actually contains a JSON doc column. This is safe if nova_projects is now the
    // personal-manager table (which intentionally has no doc column).
    const legacy = await db.query(`select exists (
      select 1 from information_schema.columns
      where table_schema=current_schema() and table_name='nova_projects' and column_name='doc'
    ) as has_legacy_scene_docs`);
    if (legacy.rows?.[0]?.has_legacy_scene_docs) {
      await db.query(`insert into ${SCENE_PROJECTS_TABLE}(id,title,doc,owner_id,updated_at)
        select id::text,title,doc,coalesce(owner_id,'owner'),coalesce(updated_at,now())
        from nova_projects where doc is not null
        on conflict(id) do nothing`);
    }
  })().catch((e) => { ready = null; throw e; }));
  // The owner draws from the approved library; a member only ever from their own uploads.
  const loadImage = async (id, uid) => {
    if (uid !== "owner") {
      const mine = await userImages.data(id, uid);
      if (!mine) throw bad("An image in this scene is not in your images. Choose another or remove the layer.");
      return mine;
    }
    const asset = await library.getAsset(id);
    // AI drafts may be used in your own video; publishing them still needs approval.
    if (!(asset?.status === "approved" || (asset?.status === "draft" && asset.method === "ai_image"))) throw bad("Images must be approved library assets.");
    return library.getAssetData(id);
  };
  const images = async (doc, uid) => {
    const out = {};
    const ids = doc.scenes.flatMap((s) => [s.visualId, ...s.layers.filter((l) => l.type === "image").map((l) => l.assetId)]).filter(Boolean);
    for (const id of ids) {
      if (out[id]) continue;
      const a = await loadImage(id, uid);
      out[id] = `data:${a.mimeType || "image/png"};base64,${Buffer.from(a.data).toString("base64")}`;
    }
    return out;
  };
  const get = async (id, uid = "owner") => {
    await ensure();
    const r = await db.query("select id,title,doc from nova_scene_projects where id=$1 and owner_id=$2", [String(id), uid]);
    if (!r.rows[0]) throw bad("Project not found", 404);
    return r.rows[0];
  };
  return {
    get,
    async list(uid = "owner") { await ensure(); return (await db.query("select id,title from nova_scene_projects where owner_id=$1 order by updated_at desc limit 30", [uid])).rows; },
    async save({ id, title, doc }, uid = "owner") {
      await ensure();
      const key = id ? (await get(id, uid)).id : randomUUID();
      const clean = cleanDoc(doc), name = String(title || "Untitled").slice(0, 160);
      await db.query("insert into nova_scene_projects(id,title,doc,owner_id) values($1,$2,$3::jsonb,$4) on conflict(id) do update set title=$2, doc=$3::jsonb, updated_at=now() where nova_scene_projects.owner_id=$4", [key, name, JSON.stringify(clean), uid]);
      return { id: key, title: name, doc: clean };
    },
    async preview({ doc, t }, uid = "owner") {
      const clean = cleanDoc(doc);
      const png = await rasterize(frameSvg(clean, num(t, 0, 0, MAX_SECONDS), await images(clean, uid)));
      return { image: `data:image/png;base64,${png.toString("base64")}` };
    },
    async render(id, uid = "owner") {
      const p = await get(id, uid), doc = cleanDoc(p.doc), imgs = await images(doc, uid);
      const narrations = {};
      for (const s of doc.scenes.filter((s) => s.audioId)) {
        const a = await narration?.(s.audioId, uid);
        if (!a) throw bad("A scene's narration is missing. Generate it again.");
        narrations[s.audioId] = a;
        s.seconds = Math.max(s.seconds, Math.ceil(a.pcm.length / 2 / a.rate + 0.4)); // never cut speech off
      }
      if (duration(doc) > MAX_SECONDS) throw bad(`Keep the video to ${MAX_SECONDS} seconds or less.`);
      return videos.createJob({ ownerId: uid, title: p.title, seconds: duration(doc), meta: { method: "scene_animation", projectId: p.id },
        job: (ffmpeg, out, onProgress) => encode({ ffmpeg, doc, images: imgs, narrations, out, rasterize, onProgress }) });
    },
  };
}
