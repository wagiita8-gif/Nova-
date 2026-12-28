// Plan -> images -> narration -> scene editing -> MP4. The three AI services are FAKE (no network, no keys).
// The creator, image service, project store, renderer, sharp and FFmpeg are REAL. The database is in memory.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createCreator } from "../../src/studio/creator.js";
import { createImageService } from "../../src/studio/images.js";
import { createCloudflareImageProvider } from "../../src/studio/cloudflare.js";
import { createProjects } from "../../src/studio/scene.js";
import { createVideos } from "../../src/studio/video.js";
import { resolveFfmpeg } from "../../src/studio/diagnostics.js";
import { toneWav } from "../tone.js";

const sharp = (await import("sharp").catch(() => null))?.default;
const ffmpeg = await resolveFfmpeg();

test("full pipeline: each scene keeps its own picture and voice in the MP4", { skip: !(sharp && ffmpeg) && "needs sharp and FFmpeg", timeout: 180_000 }, async () => {
  const projects = new Map(), videos = new Map(), voices = new Map(), assets = new Map();
  const db = { async query(sql, a = []) {
    if (sql.startsWith("insert into nova_narrations")) voices.set(a[0], { owner: a[1], rate: a[2], data: a[3] });
    if (sql.startsWith("select rate,data")) return { rows: [voices.get(a[0])].filter((v) => v?.owner === a[1]) };
    if (sql.startsWith("insert into nova_scene_projects")) projects.set(a[0], { id: a[0], title: a[1], doc: JSON.parse(a[2]), owner: a[3] });
    if (sql.startsWith("select id,title,doc")) return { rows: [projects.get(a[0])].filter((p) => p?.owner === a[1]) };
    if (sql.startsWith("select count")) return { rows: [{ n: 0 }] };
    if (sql.startsWith("insert into nova_videos")) videos.set(a[0], { status: "rendering" });
    if (sql.includes("status='ready', data")) Object.assign(videos.get(a[0]), { status: "ready", data: a[1] });
    if (sql.includes("status='failed', error=$2")) Object.assign(videos.get(a[0]), { status: "failed", error: a[1] });
    return { rows: [] };
  } };
  const library = {
    async saveAsset(x) { const id = `img${assets.size}`; assets.set(id, { ...x, id, status: "draft" }); return assets.get(id); },
    async linkAsset() {}, async getAsset(id) { return assets.get(id); }, async getAssetData(id) { return assets.get(id); },
  };

  // Fake services: red then blue pictures, a 440 Hz then 880 Hz "voice".
  const env = { GEMINI_API_KEY: "fake", GEMINI_MODEL: "fake", CLOUDFLARE_ACCOUNT_ID: "fake", CLOUDFLARE_API_TOKEN: "fake" };
  const colours = ["#e00000", "#0000e0"], tones = [440, 880];
  const jpeg = async (background) => sharp({ create: { width: 512, height: 512, channels: 3, background } }).jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).withMetadata().toBuffer();
  let pictures = 0, speeches = 0;
  const images = createImageService({ library, reserveDaily: async () => true,
    provider: createCloudflareImageProvider({ env, fetchImpl: async () => {
      const image = await jpeg(colours[pictures++]);
      return { ok: true, json: async () => ({ success: true, result: { image: Buffer.concat([image, Buffer.alloc(1000)]).toString("base64") } }) };
    } }) });
  const creator = createCreator({ db, env, images,
    chat: async () => JSON.stringify({ title: "Two scenes", scenes: [
      { narration: "First line.", caption: " ", visualPrompt: "a red wall", seconds: 3 },
      { narration: "Second line.", caption: " ", visualPrompt: "a blue wall", seconds: 3 }] }),
    fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: toneWav(tones[speeches++], 1.5).toString("base64") } }] } }] }) }),
  });

  const plan = await creator.plan({ topic: "two walls", seconds: 10 });
  for (const s of plan.scenes) {
    s.visualId = (await creator.visual({ prompt: s.visualPrompt })).visualId;
    s.audioId = (await creator.narrate({ text: s.narration })).audioId;
  }

  const jobs = createVideos({ db, sharp, resolveFfmpeg: async () => ffmpeg, isVerified: async () => true });
  const studio = createProjects({ db, library, videos: jobs, narration: creator.audio, rasterize: (svg) => sharp(Buffer.from(svg)).png().toBuffer() });
  const saved = await studio.save({ title: plan.title, doc: { music: "off", captions: false, format: "9:16", scenes: plan.scenes } });
  // Scene editing: swap the two scenes, lengthen the new first one, save again.
  const [first, second] = saved.doc.scenes;
  await studio.save({ id: saved.id, title: saved.title, doc: { ...saved.doc, scenes: [{ ...second, seconds: 4 }, first] } });

  const { id } = await studio.render(saved.id);
  while (videos.get(id).status === "rendering") await new Promise((r) => setTimeout(r, 200));
  assert.equal(videos.get(id).status, "ready", videos.get(id).error);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nova-pipeline-"));
  try {
    const mp4 = path.join(dir, "out.mp4");
    await fs.writeFile(mp4, videos.get(id).data);
    const read = (at, ...args) => execFileSync(ffmpeg.path, ["-v", "error", "-ss", String(at), "-i", mp4, ...args, "-"], { maxBuffer: 1 << 25 });
    const audio = (at) => {
      const pcm = read(at, "-t", "1", "-vn", "-ac", "1", "-ar", "24000", "-f", "s16le");
      let crossings = 0, peak = 0;
      for (let i = 2; i + 1 < pcm.length; i += 2) {
        const v = pcm.readInt16LE(i);
        peak = Math.max(peak, Math.abs(v));
        if (pcm.readInt16LE(i - 2) < 0 && v >= 0) crossings++;
      }
      return { hz: crossings / (pcm.length / 48000), peak };
    };
    const pixel = (at) => [...read(at, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24")];
    // Blue + 880 Hz now comes first (0-4 s), red + 440 Hz second (4-7 s).
    assert.ok(Math.abs(audio(0.2).hz - 880) < 20);
    assert.ok(audio(2.5).peak < 300, "silence after the first voice ends");
    assert.ok(Math.abs(audio(4.2).hz - 440) < 20);
    assert.ok(pixel(1)[2] > 180 && pixel(1)[0] < 60);
    assert.ok(pixel(5)[0] > 180 && pixel(5)[2] < 60);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
