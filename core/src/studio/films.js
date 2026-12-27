// Saved animation films and their MP4 export (no voices or sound yet).
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { validateFilm, filmDuration, frame } from "./film.js";

const FPS = 12, MAX_SECONDS = 90;
const bad = (m, statusCode = 400) => Object.assign(new Error(m), { statusCode });

export async function encodeFilm({ ffmpeg, film, out, rasterize, onProgress = () => {} }) {
  const seconds = filmDuration(film);
  const child = spawn(ffmpeg, ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-threads", "1", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "pipe"], timeout: 900000 });
  let log = "";
  child.stderr.on("data", (d) => { log = (log + d).slice(-300); });
  const done = new Promise((res, rej) => { child.on("error", rej); child.on("close", (c) => (c === 0 ? res() : rej(new Error(`FFmpeg failed (${c}): ${log}`)))); });
  done.catch(() => {});
  child.stdin.on("error", () => {});
  try {
    const frames = Math.round(seconds * FPS);
    for (let f = 0; f < frames; f++) {
      const png = await rasterize(frame(film, f / FPS));
      if (!child.stdin.write(png)) await Promise.race([new Promise((r) => child.stdin.once("drain", r)), done]);
      onProgress(Math.round((f / frames) * 95));
    }
  } catch (e) { child.kill(); throw e; }
  child.stdin.end();
  await done;
}

export function createFilms({ db, videos, rasterize }) {
  const ensure = () => db.query("create table if not exists nova_films (id text primary key, title text, film jsonb not null, updated_at timestamptz not null default now())");
  const get = async (id) => {
    await ensure();
    const r = await db.query("select film from nova_films where id=$1", [String(id)]);
    if (!r.rows[0]) throw bad("Film not found", 404);
    return r.rows[0].film;
  };
  return {
    get,
    async list() { await ensure(); return (await db.query("select id,title from nova_films order by updated_at desc limit 30")).rows; },
    async save(film) {
      validateFilm(film);
      await ensure();
      const id = randomUUID();
      await db.query("insert into nova_films(id,title,film) values($1,$2,$3::jsonb)", [id, String(film.title || "Untitled").slice(0, 160), JSON.stringify(film)]);
      return { id };
    },
    async render(id) {
      const film = validateFilm(await get(id)), seconds = filmDuration(film);
      if (seconds > MAX_SECONDS) throw bad(`Keep the film to ${MAX_SECONDS} seconds or less.`);
      return videos.createJob({ title: String(film.title || "Untitled").slice(0, 160), seconds, meta: { method: "puppet_animation", filmId: id },
        job: (ffmpeg, out, onProgress) => encodeFilm({ ffmpeg, film, out, rasterize, onProgress }) });
    },
  };
}
