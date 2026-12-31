// Saved animation films, Gemini character voices, waveform-driven mouth motion and captioned MP4 export.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { validateFilm, ensureDistinctVoices, filmDuration, frame } from "./film.js";
import { synthMusic } from "./video.js";

const FPS = 30, MAX_SECONDS = 90, LIP_SYNC_RATE = 30;
const bad = (m, statusCode = 400) => Object.assign(new Error(m), { statusCode });

/** Convert generated 16-bit PCM speech into a lightweight 30 Hz mouth-opening envelope. */
export function buildLipSyncEnvelope(pcm, rate) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2 || pcm.length % 2 || !Number.isInteger(rate) || rate < 8000 || rate > 96000) {
    throw bad("Voice audio was empty or had an unsupported sample rate.", 502);
  }
  const samples = pcm.length / 2, windowSize = Math.max(1, Math.round(rate / LIP_SYNC_RATE));
  const envelope = [];
  for (let start = 0; start < samples; start += windowSize) {
    const end = Math.min(samples, start + windowSize);
    let sum = 0;
    for (let i = start; i < end; i++) { const value = pcm.readInt16LE(i * 2); sum += value * value; }
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    // Gate silence, then expand normal speech energy into a clear but not exaggerated jaw opening.
    const normalized = Math.max(0, Math.min(1, (rms - 220) / 3300));
    envelope.push(Math.pow(normalized, 0.72));
  }
  return envelope;
}

function wavFromPcm(pcm, rate) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2 || pcm.length % 2 || !Number.isInteger(rate) || rate < 8000 || rate > 96000) {
    throw bad("Voice audio was empty or had an unsupported sample rate.", 502);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function runFfmpeg(ffmpeg, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["pipe", "ignore", "pipe"], timeout: 900000 });
    let log = "";
    child.stderr.on("data", (d) => { log = (log + d).slice(-500); });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg failed (${code}): ${log}`)));
  });
}

export async function encodeFilm({ ffmpeg, film, out, rasterize, audioClips = [], onProgress = () => {} }) {
  const seconds = filmDuration(film);
  const dir = path.dirname(out), silent = path.join(dir, "film-silent.mp4");
  // Export social-first portrait video (9:16). Keep the complete animated scene visible
  // in the foreground and use a softly blurred, full-height crop as the background.
  const portraitFilter = "[0:v]split=2[bgsrc][fgsrc];[bgsrc]scale=540:960:force_original_aspect_ratio=increase,crop=540:960,boxblur=20:10[bg];[fgsrc]scale=540:304:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[out]";
  const child = spawn(ffmpeg, ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-filter_complex", portraitFilter, "-map", "[out]", "-r", String(FPS), "-fps_mode", "cfr", "-c:v", "libx264", "-preset", "ultrafast", "-threads", "1", "-pix_fmt", "yuv420p", "-movflags", "+faststart", silent], { stdio: ["pipe", "ignore", "pipe"], timeout: 900000 });
  let log = "";
  child.stderr.on("data", (d) => { log = (log + d).slice(-300); });
  const done = new Promise((res, rej) => { child.on("error", rej); child.on("close", (c) => (c === 0 ? res() : rej(new Error(`FFmpeg failed (${c}): ${log}`)))); });
  done.catch(() => {});
  child.stdin.on("error", () => {});
  try {
    const frames = Math.round(seconds * FPS);
    for (let f = 0; f < frames; f++) {
      const png = await rasterize(frame(film, f / FPS, { audioClips }));
      if (!child.stdin.write(png)) await Promise.race([new Promise((r) => child.stdin.once("drain", r)), done]);
      onProgress(Math.round((f / frames) * 90));
    }
    child.stdin.end();
    await done;

    // Every exported Studio film gets an original NOVA-generated soundtrack.
    // Character dialogue is mixed above the music; there is no silent-MP4 success path.
    const inputs = [];
    for (let i = 0; i < audioClips.length; i++) {
      const clip = audioClips[i];
      const file = path.join(dir, `voice-${i}.wav`);
      await fs.writeFile(file, wavFromPcm(clip.pcm, clip.rate));
      inputs.push(file);
    }
    const music = path.join(dir, "nova-original-music.wav");
    await fs.writeFile(music, synthMusic(seconds, 22050));
    const args = ["-y", "-i", silent, ...inputs.flatMap((file) => ["-i", file]), "-i", music];
    const filters = audioClips.map((clip, i) => `[${i + 1}:a]adelay=${Math.max(0, Math.round(clip.at * 1000))}:all=1[voice${i}]`);
    const musicIndex = audioClips.length + 1;
    filters.push(`[${musicIndex}:a]volume=0.32[music]`);
    if (audioClips.length) {
      const mixInputs = audioClips.map((_, i) => `[voice${i}]`).join("");
      filters.push(`${mixInputs}amix=inputs=${audioClips.length}:duration=longest:dropout_transition=0,volume=0.9[voices]`);
      filters.push("[voices][music]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95,apad[aout]");
    } else {
      filters.push("[music]apad[aout]");
    }
    await runFfmpeg(ffmpeg, [...args, "-filter_complex", filters.join(";"),
      "-map", "0:v:0", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-t", String(seconds), "-movflags", "+faststart", out]);
    onProgress(100);
  } catch (e) {
    child.kill();
    throw e;
  }
}

export function createFilms({ db, videos, rasterize, narrate, audio }) {
  const ensure = () => db.query("create table if not exists nova_films (id text primary key, title text, film jsonb not null, updated_at timestamptz not null default now()); alter table nova_films add column if not exists owner_id text not null default 'owner'; create index if not exists nova_films_owner_updated_idx on nova_films(owner_id, updated_at desc)");
  const get = async (id, ownerId = "owner") => {
    await ensure();
    const r = await db.query("select film from nova_films where id=$1 and owner_id=$2", [String(id), ownerId]);
    if (!r.rows[0]) throw bad("Film not found", 404);
    return ensureDistinctVoices(r.rows[0].film);
  };
  return {
    get,
    async list(ownerId = "owner") { await ensure(); return (await db.query("select id,title,updated_at from nova_films where owner_id=$1 order by updated_at desc limit 30", [ownerId])).rows; },
    async save(film, ownerId = "owner") {
      ensureDistinctVoices(film);
      validateFilm(film);
      await ensure();
      const id = randomUUID();
      await db.query("insert into nova_films(id,title,film,owner_id) values($1,$2,$3::jsonb,$4)", [id, String(film.title || "Untitled").slice(0, 160), JSON.stringify(film), ownerId]);
      return { id };
    },
    async update(id, film, ownerId = "owner") {
      ensureDistinctVoices(film);
      validateFilm(film);
      await ensure();
      const result = await db.query("update nova_films set title=$3,film=$4::jsonb,updated_at=now() where id=$1 and owner_id=$2 returning id",
        [String(id), ownerId, String(film.title || "Untitled").slice(0, 160), JSON.stringify(film)]);
      if (!result.rowCount) throw bad("Film not found", 404);
      return { id: String(id) };
    },
    async render(id, ownerId = "owner", { includeVoices = true } = {}) {
      const film = validateFilm(ensureDistinctVoices(await get(id, ownerId))), seconds = filmDuration(film);
      if (seconds > MAX_SECONDS) throw bad(`Keep the film to ${MAX_SECONDS} seconds or less.`);
      if (typeof videos.assertReady === "function") await videos.assertReady();
      const audioClips = [];
      const hasDialogue = film.scenes.some((scene) => scene.shots.some((shot) => (shot.events || []).some((event) => event.type === "say")));
      if (includeVoices && !hasDialogue) {
        throw bad("This film has no spoken dialogue, so its export would be silent. Add at least one dialogue event, or direct a new film.", 400);
      }
      if (includeVoices && hasDialogue) {
        if (typeof narrate !== "function" || typeof audio !== "function") throw bad("Character voice generation is not connected.", 503);
        let sceneOffset = 0;
        for (const scene of film.scenes) {
          let shotOffset = 0;
          for (const shot of scene.shots) {
            for (const event of shot.events || []) {
              if (event.type !== "say") continue;
              const cast = film.cast.find((c) => c.id === event.who);
              const castIndex = film.cast.findIndex((c) => c.id === event.who);
              const voice = cast?.voice || (castIndex % 2 ? "Puck" : "Kore");
              const generated = await narrate({ text: event.text, voice }, ownerId);
              if (Number.isFinite(generated?.seconds) && generated.seconds > 0) {
                event.dur = Math.min(shot.seconds - event.at, Math.max(event.dur, generated.seconds));
              }
              const clip = await audio(generated.audioId, ownerId);
              if (!clip) throw bad(`Generated voice audio for ${cast?.name || event.who} could not be retrieved.`, 502);
              const maxSamples = Math.floor(Math.max(0.2, event.dur) * clip.rate);
              const pcm = clip.pcm.subarray(0, Math.min(clip.pcm.length, maxSamples * 2));
              audioClips.push({ who: event.who, at: sceneOffset + shotOffset + event.at, rate: clip.rate, pcm, envelope: buildLipSyncEnvelope(pcm, clip.rate) });
            }
            shotOffset += shot.seconds;
          }
          sceneOffset += shotOffset;
        }
      }
      return videos.createJob({ title: String(film.title || "Untitled").slice(0, 160), seconds, meta: { method: "puppet_animation", filmId: id, voices: audioClips.length }, ownerId,
        job: (ffmpeg, out, onProgress) => encodeFilm({ ffmpeg, film, out, rasterize, audioClips, onProgress }) });
    },
  };
}
