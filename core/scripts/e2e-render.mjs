// Offline end-to-end test: create a project, build 3 scenes, render, write a real MP4.
// Uses the real renderer and FFmpeg with an in-memory database. No AI is called: the "voice" is a plain test tone.
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import "../src/studio/graphics.js";
import { createProjects } from "../src/studio/scene.js";
import { createVideos } from "../src/studio/video.js";

const projects = new Map(), videos = new Map();
const db = { async query(sql, a = []) {
  if (sql.startsWith("insert into nova_projects")) projects.set(a[0], { id: a[0], title: a[1], doc: JSON.parse(a[2]), owner: a[3] });
  if (sql.startsWith("select id,title,doc")) return { rows: [projects.get(a[0])].filter((p) => p?.owner === a[1]) };
  if (sql.startsWith("select count")) return { rows: [{ n: 0 }] };
  if (sql.startsWith("insert into nova_videos")) videos.set(a[0], { status: "rendering" });
  if (sql.includes("status='ready', data")) Object.assign(videos.get(a[0]), { status: "ready", data: a[1] });
  if (sql.includes("status='failed', error=$2")) Object.assign(videos.get(a[0]), { status: "failed", error: a[1] });
  return { rows: [] };
} };

const picture = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#2a9d8f" } }).jpeg().toBuffer();
const tone = Buffer.alloc(24000 * 2 * 2);
for (let i = 0; i < tone.length / 2; i++) tone.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / 24000) * 8000), i * 2);

const jobs = createVideos({ db, sharp, resolveFfmpeg: async () => ({ path: process.env.FFMPEG_PATH || (await import("ffmpeg-static").then((m) => m.default).catch(() => "ffmpeg")) }), isVerified: async () => true });
const studio = createProjects({ db, videos: jobs, rasterize: (svg) => sharp(Buffer.from(svg)).png().toBuffer(),
  library: { getAsset: async () => ({ status: "approved" }), getAssetData: async () => ({ mimeType: "image/jpeg", data: picture }) },
  narration: async () => ({ rate: 24000, pcm: tone }) });

const saved = await studio.save({ title: "NOVA end-to-end test", doc: { format: "9:16", music: "calm", scenes: [
  { seconds: 3, narration: "Scene one: create a project.", visualId: "pic", audioId: "tone", zoom: true },
  { seconds: 3, caption: "Scene two: build your scenes.", background: "#5b3df5", transition: "fade", layers: [{ type: "character", fruit: "mango", pose: "walking", from: { x: -200, y: 420 }, to: { x: 150, y: 420 } }] },
  { seconds: 3, caption: "Scene three: render a real MP4.", background: "#141124", transition: "slide" },
] } });
const { id } = await studio.render(saved.id);
let shown = 0;
while (videos.get(id).status === "rendering") {
  await new Promise((r) => setTimeout(r, 500));
  const p = (await jobs.list()) && videos.get(id).status; if (++shown % 4 === 0) console.log("status:", p);
}
const out = videos.get(id);
if (out.status !== "ready") throw new Error(out.error);
await writeFile(process.argv[2] || "nova-e2e.mp4", out.data);
console.log(`PASS: wrote ${process.argv[2] || "nova-e2e.mp4"} (${Math.round(out.data.length / 1024)} KB)`);
