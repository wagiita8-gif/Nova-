// Assembled videos: approved library images + NOVA's own synth music, rendered with FFmpeg. Not AI footage.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** A soft four-chord pad as a mono 16-bit WAV. Original, generated in code. */
export function synthMusic(seconds, rate = 22050) {
  const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]];
  const n = Math.ceil(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const beat = t % 2;
    const env = Math.min(1, beat / 0.3, (2 - beat) / 0.3, t / 1, (seconds - t) / 1.5);
    const v = chords[Math.floor(t / 2) % 4].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) / 3;
    buf.writeInt16LE(Math.round(v * Math.max(0, env) * 7000), 44 + i * 2);
  }
  return buf;
}

export const ffmpegArgs = ({ list, music, seconds, out }) => [
  "-y", "-f", "concat", "-safe", "0", "-i", list, ...(music ? ["-i", music] : []),
  "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-threads", "1",
  ...(music ? ["-c:a", "aac", "-b:a", "96k"] : []), "-t", String(seconds), "-movflags", "+faststart", out,
];

export function createVideos({ db, library, sharp, resolveFfmpeg, isVerified, dailyLimit = 3 }) {
  let ready, busy = false;
  const progress = new Map();
  const ensure = () => (ready ||= db.query(`create table if not exists nova_videos (
    id text primary key, title text, status text not null default 'rendering', error text, seconds real,
    data bytea, meta jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()); alter table nova_videos add column if not exists owner_id text not null default 'owner'`)
    .catch((e) => { ready = null; throw e; }));

  async function render(id, ffmpeg, images, secondsEach, music) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nova-video-"));
    try {
      const lines = [];
      for (const [i, data] of images.entries()) {
        const file = path.join(dir, `${i}.jpg`);
        await fs.writeFile(file, await sharp(data).resize(720, 1280, { fit: "contain", background: "#000" }).flatten({ background: "#000" }).jpeg({ quality: 90 }).toBuffer());
        lines.push(`file '${file}'`, `duration ${secondsEach}`);
      }
      lines.push(lines.at(-2)); // the concat demuxer needs the last file repeated
      const list = path.join(dir, "list.txt"), out = path.join(dir, "out.mp4");
      const seconds = images.length * secondsEach;
      await fs.writeFile(list, lines.join("\n"));
      const wav = music ? path.join(dir, "music.wav") : null;
      if (wav) await fs.writeFile(wav, synthMusic(seconds));
      await new Promise((resolve, reject) => {
        const child = spawn(ffmpeg, ffmpegArgs({ list, music: wav, seconds, out }), { stdio: ["ignore", "ignore", "pipe"], timeout: 900000 });
        let log = "";
        child.stderr.on("data", (d) => { log = (log + d).slice(-400); });
        child.on("error", reject);
        child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg failed: ${log}`))));
      });
      await db.query("update nova_videos set status='ready', data=$2 where id=$1", [id, await fs.readFile(out)]);
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }

  return {
    async assertReady() {
      if (!(await isVerified())) throw httpError(400, "Run the FFmpeg self-test in Studio > Overview first.");
      if (!(await resolveFfmpeg())) throw httpError(500, "FFmpeg was not found.");
      return true;
    },
    async create({ assetIds, secondsEach = 3, title, music = true }) {
      await ensure();
      if (!(await isVerified())) throw httpError(400, "Run the FFmpeg self-test in Studio > Overview first.");
      if (!Array.isArray(assetIds) || assetIds.length < 1 || assetIds.length > 8) throw httpError(400, "Choose 1 to 8 images.");
      if (busy) throw httpError(409, "A video is already rendering.");
      busy = true;
      try {
        const limit = Number(process.env.NOVA_RENDER_DAILY_LIMIT) || dailyLimit;
        const used = await db.query("select count(*)::int as n from nova_videos where owner_id='owner' and status<>'failed' and created_at > now() - interval '1 day'");
        if (used.rows[0].n >= limit) throw httpError(429, `Limit of ${limit} videos in 24 hours reached.`);
        const images = [];
        for (const assetId of assetIds) {
          const asset = await library.getAsset(assetId);
          if (asset?.status !== "approved") throw httpError(400, "Every image must exist and be approved.");
          images.push((await library.getAssetData(assetId)).data);
        }
        const ffmpeg = await resolveFfmpeg();
        if (!ffmpeg) throw httpError(500, "FFmpeg was not found.");
        const each = Math.min(5, Math.max(2, Number(secondsEach) || 3));
        const id = randomUUID();
        await db.query("insert into nova_videos(id,title,seconds,meta) values($1,$2,$3,$4::jsonb)",
          [id, String(title || "Untitled video").slice(0, 160), images.length * each, JSON.stringify({ method: "assembled_video", assetIds, music: music ? "nova-synth-audio" : null })]);
        render(id, ffmpeg.path, images, each, music)
          .catch((e) => db.query("update nova_videos set status='failed', error=$2 where id=$1", [id, e.message.slice(0, 500)]))
          .catch(() => {})
          .finally(() => { busy = false; });
        return { id, status: "rendering" };
      } catch (e) { busy = false; throw e; }
    },
    async createJob({ title, seconds, meta, job, ownerId = "owner" }) {
      await ensure();
      if (!(await isVerified())) throw httpError(400, "Run the FFmpeg self-test in Studio > Overview first.");
      if (busy) throw httpError(409, "A video is already rendering.");
      busy = true;
      try {
        const used = await db.query("select count(*)::int as n from nova_videos where status<>'failed' and created_at > now() - interval '1 day' and owner_id=$1", [ownerId]);
        const limit = ownerId === "owner" ? Number(process.env.NOVA_RENDER_DAILY_LIMIT) || 10 : dailyLimit;
        if (used.rows[0].n >= limit) throw httpError(429, `Limit of ${limit} videos in 24 hours reached.`);
        const ffmpeg = await resolveFfmpeg();
        if (!ffmpeg) throw httpError(500, "FFmpeg was not found.");
        const id = randomUUID();
        await db.query("insert into nova_videos(id,title,seconds,meta,owner_id) values($1,$2,$3,$4::jsonb,$5)", [id, title, seconds, JSON.stringify(meta), ownerId]);
        (async () => {
          const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nova-scene-"));
          try {
            const out = path.join(dir, "out.mp4");
            await job(ffmpeg.path, out, (n) => progress.set(id, n));
            await db.query("update nova_videos set status='ready', data=$2 where id=$1", [id, await fs.readFile(out)]);
          } finally { await fs.rm(dir, { recursive: true, force: true }); }
        })()
          .catch((e) => db.query("update nova_videos set status='failed', error=$2 where id=$1", [id, e.message.slice(0, 500)]))
          .catch(() => {})
          .finally(() => { busy = false; progress.delete(id); });
        return { id, status: "rendering" };
      } catch (e) { busy = false; throw e; }
    },
    async repairExisting(uid = "owner") {
      await ensure();
      if (!(await isVerified())) throw httpError(400, "Run the FFmpeg self-test in Studio > Overview first.");
      if (busy) throw httpError(409, "A video render or repair is already running.");
      const ffmpeg = await resolveFfmpeg();
      if (!ffmpeg) throw httpError(500, "FFmpeg was not found.");
      const rows = await db.query("select id,data from nova_videos where owner_id=$1 and status='ready' and data is not null order by created_at asc", [uid]);
      if (!rows.rowCount) return { status: "complete", total: 0, repaired: 0, failed: 0 };
      busy = true;
      await db.query("update nova_videos set status='repairing',error=null,meta=coalesce(meta,'{}'::jsonb) || jsonb_build_object('repairStartedAt',now()) where owner_id=$1 and status='ready' and data is not null", [uid]);
      (async () => {
        try {
          for (const row of rows.rows) {
            const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nova-video-repair-"));
            try {
              const input = path.join(dir, "original.mp4"), output = path.join(dir, "repaired.mp4");
              await fs.writeFile(input, Buffer.from(row.data));
              await new Promise((resolve, reject) => {
                const child = spawn(ffmpeg.path, [
                  "-y", "-i", input, "-map", "0:v:0", "-map", "0:a?",
                  "-vf", "fps=30,format=yuv420p", "-r", "30", "-fps_mode", "cfr",
                  "-c:v", "libx264", "-preset", "ultrafast", "-threads", "1",
                  "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
                  "-movflags", "+faststart", output
                ], { stdio: ["ignore", "ignore", "pipe"], timeout: 900000 });
                let log = "";
                child.stderr.on("data", (d) => { log = (log + d).slice(-500); });
                child.on("error", reject);
                child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg failed (${code}): ${log}`)));
              });
              const repaired = await fs.readFile(output);
              if (repaired.length < 1024) throw new Error("Re-encoded MP4 is unexpectedly small.");
              // Replace the library copy only after the complete new MP4 exists.
              await db.query("update nova_videos set data=$2,status='ready',error=null,meta=(coalesce(meta,'{}'::jsonb) - 'repairStartedAt') || jsonb_build_object('frameRateRepair','30fps-cfr','frameRateRepairedAt',now()) where id=$1", [row.id, repaired]);
            } catch (e) {
              await db.query("update nova_videos set status='ready',error=$2,meta=coalesce(meta,'{}'::jsonb) - 'repairStartedAt' where id=$1", [row.id, String(e.message || e).slice(0, 500)]);
            } finally {
              await fs.rm(dir, { recursive: true, force: true });
            }
          }
        } finally { busy = false; }
      })().catch(() => { busy = false; });
      return { status: "repairing", total: rows.rowCount };
    },
    async list(uid = "owner") {
      await ensure();
      // A server restart kills a render: don't leave it "rendering" forever.
      await db.query("update nova_videos set status='failed', error='Interrupted by a server restart' where status='rendering' and created_at < now() - interval '20 minutes'");
      await db.query("update nova_videos set status='ready', error='Repair interrupted; original video preserved. You can retry repair.', meta=coalesce(meta,'{}'::jsonb) - 'repairStartedAt' where status='repairing' and meta->>'repairStartedAt' is not null and (meta->>'repairStartedAt')::timestamptz < now() - interval '20 minutes'");
      return (await db.query("select id,title,status,error,seconds,created_at from nova_videos where owner_id=$1 order by created_at desc limit 10", [uid])).rows.map((v) => ({ ...v, progress: progress.get(v.id) }));
    },
    async file(id, uid = "owner") {
      await ensure();
      const r = await db.query("select data from nova_videos where id=$1 and status='ready' and owner_id=$2", [String(id), uid]);
      if (!r.rowCount) throw httpError(404, "Video not ready");
      return { video: `data:video/mp4;base64,${Buffer.from(r.rows[0].data).toString("base64")}` };
    },
  };
}
