// Scene projects. One frameSvg() draws both the preview and the exported video.
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { characterGroup, EXPRESSIONS, FRUITS, POSES } from "./characterArt.js";

export const W = 540, H = 960, FPS = 12, MAX_SECONDS = 30;
const bad = (m, s = 400) => Object.assign(new Error(m), { statusCode: s });
const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== "" && v !== null ? +v : d));
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
const pick = (v, list) => (list.includes(v) ? v : list[0]);
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const point = (p, d) => ({ x: num(p?.x, d.x, -W, 2 * W), y: num(p?.y, d.y, -H, 2 * H) });

export function cleanDoc(doc) {
  const scenes = (doc?.scenes || []).slice(0, 10).map((s) => ({
    seconds: num(s.seconds, 3, 1, 10),
    background: color(s.background, "#1d3557"),
    layers: (s.layers || []).slice(0, 8).map((l) => {
      const type = pick(l.type, ["text", "character", "image"]);
      const from = point(l.from, { x: 70, y: 300 });
      const base = { type, from, to: point(l.to, from), scale: num(l.scale, 1, 0.1, 3) };
      if (type === "text") return { ...base, text: String(l.text ?? "").slice(0, 60), color: color(l.color, "#ffffff") };
      if (type === "image") return { ...base, assetId: String(l.assetId ?? "") };
      return { ...base, fruit: pick(l.fruit, FRUITS), expression: pick(l.expression, EXPRESSIONS), pose: pick(l.pose, POSES) };
    }),
  }));
  if (!scenes.length) throw bad("Add at least one scene.");
  if (scenes.reduce((n, s) => n + s.seconds, 0) > MAX_SECONDS) throw bad(`Keep the video to ${MAX_SECONDS} seconds or less.`);
  return { scenes };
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
    const blink = l.expression === "neutral" && local % 2.5 > 2.35 ? "wink" : l.expression;
    return characterGroup({ kind: "fruit", fruit: l.fruit }, { expression: blink, pose: l.pose, x, y, scale: l.scale });
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${s.background}"/>${body}</svg>`;
}

export async function encode({ ffmpeg, doc, images, out, rasterize }) {
  const child = spawn(ffmpeg, ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-threads", "1", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "ignore"], timeout: 900000 });
  const done = new Promise((res, rej) => { child.on("error", rej); child.on("close", (c) => (c === 0 ? res() : rej(new Error(`FFmpeg failed (${c})`)))); });
  done.catch(() => {});
  child.stdin.on("error", () => {});
  try {
    for (let f = 0; f < Math.round(duration(doc) * FPS); f++) {
      if (!child.stdin.write(await rasterize(frameSvg(doc, f / FPS, images)))) await Promise.race([new Promise((r) => child.stdin.once("drain", r)), done]);
    }
  } catch (e) { child.kill(); throw e; }
  child.stdin.end();
  await done;
}

export function createProjects({ db, library, videos, rasterize, userImages }) {
  let ready;
  const ensure = () => (ready ||= db.query("create table if not exists nova_projects (id text primary key, title text not null, doc jsonb not null, updated_at timestamptz not null default now()); alter table nova_projects add column if not exists owner_id text not null default 'owner'").catch((e) => { ready = null; throw e; }));
  // The owner draws from the approved library; a member only ever from their own uploads.
  const loadImage = async (id, uid) => {
    if (uid !== "owner") {
      const mine = await userImages.data(id, uid);
      if (!mine) throw bad("An image in this scene is not in your images. Choose another or remove the layer.");
      return mine;
    }
    if ((await library.getAsset(id))?.status !== "approved") throw bad("Images must be approved library assets.");
    return library.getAssetData(id);
  };
  const images = async (doc, uid) => {
    const out = {};
    for (const l of doc.scenes.flatMap((s) => s.layers).filter((l) => l.type === "image" && l.assetId)) {
      if (out[l.assetId]) continue;
      const a = await loadImage(l.assetId, uid);
      out[l.assetId] = `data:${a.mimeType || "image/png"};base64,${Buffer.from(a.data).toString("base64")}`;
    }
    return out;
  };
  const get = async (id, uid = "owner") => {
    await ensure();
    const r = await db.query("select id,title,doc from nova_projects where id=$1 and owner_id=$2", [String(id), uid]);
    if (!r.rows[0]) throw bad("Project not found", 404);
    return r.rows[0];
  };
  return {
    get,
    async list(uid = "owner") { await ensure(); return (await db.query("select id,title from nova_projects where owner_id=$1 order by updated_at desc limit 30", [uid])).rows; },
    async save({ id, title, doc }, uid = "owner") {
      await ensure();
      const key = id ? (await get(id, uid)).id : randomUUID();
      const clean = cleanDoc(doc), name = String(title || "Untitled").slice(0, 160);
      await db.query("insert into nova_projects(id,title,doc,owner_id) values($1,$2,$3::jsonb,$4) on conflict(id) do update set title=$2, doc=$3::jsonb, updated_at=now()", [key, name, JSON.stringify(clean), uid]);
      return { id: key, title: name, doc: clean };
    },
    async preview({ doc, t }, uid = "owner") {
      const clean = cleanDoc(doc);
      const png = await rasterize(frameSvg(clean, num(t, 0, 0, MAX_SECONDS), await images(clean, uid)));
      return { image: `data:image/png;base64,${png.toString("base64")}` };
    },
    async render(id, uid = "owner") {
      const p = await get(id, uid), doc = cleanDoc(p.doc), imgs = await images(doc, uid);
      return videos.createJob({ ownerId: uid, title: p.title, seconds: duration(doc), meta: { method: "scene_animation", projectId: p.id },
        job: (ffmpeg, out) => encode({ ffmpeg, doc, images: imgs, out, rasterize }) });
    },
  };
}
