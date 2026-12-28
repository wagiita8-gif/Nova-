// AI creation: scene plan and rewrite (configured chat provider), visuals (Cloudflare), narration (Gemini TTS).
// Owner only: these routes are not in MEMBER_ROUTES, because they spend the owner's API quota.
import { createHash, randomUUID } from "node:crypto";

export const TTS_MODEL = "gemini-3.8-flash-tts";
const bad = (m, s = 400) => Object.assign(new Error(m), { statusCode: s });
const str = (v, n) => String(v ?? "").trim().slice(0, n);

export function parsePlan(reply) {
  const text = String(reply || "");
  let data;
  try { data = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); }
  catch { throw bad("The AI did not return a usable plan. Try again.", 502); }
  const scenes = (Array.isArray(data.scenes) ? data.scenes : []).slice(0, 12).map((s) => ({
    seconds: Math.min(15, Math.max(2, Number(s.seconds) || 5)), background: "#141124", transition: "fade", layers: [],
    narration: str(s.narration, 250), caption: str(s.caption, 120), visualPrompt: str(s.visualPrompt, 500),
  }));
  if (!scenes.length) throw bad("The AI plan had no scenes. Try again.", 502);
  return { title: str(data.title, 160) || "Untitled video", concept: str(data.concept, 600), scenes };
}

/** Accepts the WAV that Gemini 3.8 returns, or raw PCM from older models. Returns mono 16-bit samples. */
export function toPcm(buf, mimeType = "") {
  const unsupported = () => bad("Unsupported narration audio format.", 502);
  const checked = (rate, pcm) => {
    if (!rate || pcm.length < 2 || pcm.length % 2) throw bad("The narration audio was empty or cut off.", 502);
    return { rate, pcm };
  };
  if (buf.toString("ascii", 0, 4) !== "RIFF") {
    if (mimeType && !/L16|pcm/i.test(mimeType)) throw unsupported(); // never treat MP3 etc. as samples
    return checked(Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000, buf);
  }
  if (buf.toString("ascii", 8, 12) !== "WAVE") throw unsupported();
  let rate = 0, at = 12;
  while (at + 8 <= buf.length) {
    const id = buf.toString("ascii", at, at + 4), size = buf.readUInt32LE(at + 4);
    if (id === "fmt ") {
      // PCM, mono, 16-bit
      if (size < 16 || at + 24 > buf.length || buf.readUInt16LE(at + 8) !== 1 || buf.readUInt16LE(at + 10) !== 1 || buf.readUInt16LE(at + 22) !== 16) throw unsupported();
      rate = buf.readUInt32LE(at + 12);
    }
    if (id === "data") {
      if (at + 8 + size > buf.length) throw bad("The narration audio was empty or cut off.", 502);
      return checked(rate, buf.subarray(at + 8, at + 8 + size));
    }
    at += 8 + size + (size % 2);
  }
  throw bad("The narration audio was empty.", 502);
}

function planningReady(env) {
  const p = (env.AI_PROVIDER || "gemini").toLowerCase();
  if (p === "openai" || p === "chatgpt") return !!env.OPENAI_API_KEY;
  if (p === "claude" || p === "anthropic") return !!env.ANTHROPIC_API_KEY;
  return p === "gemini" && !!(env.GEMINI_API_KEY && env.GEMINI_MODEL);
}

export function createCreator({ db, chat, images, env = process.env, fetchImpl = globalThis.fetch }) {
  let ready;
  const ensure = () => (ready ||= Promise.all([
    db.query("create table if not exists nova_narrations (id text primary key, owner_id text not null, rate integer not null, data bytea not null, created_at timestamptz not null default now())"),
    db.query("create table if not exists nova_narration_cache (owner_id text not null, cache_key text not null, narration_id text not null, created_at timestamptz not null default now(), primary key(owner_id, cache_key))"),
  ]).catch((e) => { ready = null; throw e; }));
  const ask = async (instruction) => parsePlan(await chat([{ role: "user", content: instruction }], {
    system: 'You write short videos. Reply with JSON only: {"title":"","concept":"","scenes":[{"narration":"","caption":"","visualPrompt":"","seconds":5}]}. Narration is spoken text of at most 30 words. Caption is at most 10 words. visualPrompt describes one picture with no text in it, and repeats character and style details so scenes look consistent. Do not invent facts, quotes or statistics.',
  }));
  return {
    // "Configured" only: whether the key and quota work is known after a real request.
    status: () => ({
      planning: planningReady(env),
      narration: !!str(env.GEMINI_API_KEY, 500),
      visuals: !!(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN),
    }),
    async plan({ topic, seconds = 30, style = "" } = {}) {
      if (str(topic, 600).length < 3) throw bad("Give NOVA a topic or idea.");
      const total = Math.min(60, Math.max(10, Number(seconds) || 30));
      return ask(`Topic: ${str(topic, 600)}\nTotal length: about ${total} seconds, ${Math.max(2, Math.round(total / 6))} scenes.\nVisual style: ${str(style, 200) || "cinematic illustration"}.`);
    },
    async rewrite({ title, scene = {}, instruction = "" } = {}) {
      const r = await ask(`Rewrite ONE scene of the video "${str(title, 160)}". Return exactly one scene.\nCurrent scene: ${JSON.stringify({ narration: str(scene.narration, 250), caption: str(scene.caption, 120), visualPrompt: str(scene.visualPrompt, 500) })}\nChange requested: ${str(instruction, 300) || "make it stronger"}`);
      const { narration, caption, visualPrompt } = r.scenes[0];
      return { narration, caption, visualPrompt };
    },
    async visual({ prompt, style = "" } = {}) {
      const out = await images.generate({ prompt: [str(prompt, 500), str(style, 200)].filter(Boolean).join(". "), variations: 1 });
      if (!out.assets[0]) throw bad(out.stopped || "No image was generated.", 502);
      return { visualId: out.assets[0].id, title: out.assets[0].title };
    },
    async narrate({ text, voice = "Kore" } = {}, uid = "owner") {
      const key = str(env.GEMINI_API_KEY, 500);
      if (!key) throw bad("Narration needs GEMINI_API_KEY on the backend.", 503);
      if (!str(text, 250)) throw bad("Write the narration first.");
      const model = env.NOVA_TTS_MODEL || TTS_MODEL;
      await ensure();
      const spokenText = str(text, 250);
      const selectedVoice = str(voice, 40) || "Kore";
      const cacheKey = createHash("sha256").update(`${model}\\0${selectedVoice}\\0${spokenText}`).digest("hex");
      const cached = await db.query("select narration_id from nova_narration_cache where owner_id=$1 and cache_key=$2", [uid, cacheKey]);
      if (cached.rows[0]) {
        const existing = await db.query("select id,rate,data from nova_narrations where id=$1 and owner_id=$2", [cached.rows[0].narration_id, uid]);
        if (existing.rows[0]) return { audioId: existing.rows[0].id, seconds: Math.round((Buffer.from(existing.rows[0].data).length / 2 / existing.rows[0].rate) * 10) / 10, cached: true };
      }
      const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: spokenText }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: selectedVoice } } } } }),
      });
      const data = await res.json().catch(() => ({}));
      const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
      if (!res.ok || !part) throw bad(`Narration failed: ${data?.error?.message || `HTTP ${res.status}`}`, res.status === 429 ? 429 : 502);
      const { rate, pcm } = toPcm(Buffer.from(part.data, "base64"), part.mimeType);
      const id = randomUUID();
      await db.query("insert into nova_narrations(id,owner_id,rate,data) values($1,$2,$3,$4)", [id, uid, rate, pcm]);
      await db.query("insert into nova_narration_cache(owner_id,cache_key,narration_id) values($1,$2,$3) on conflict(owner_id,cache_key) do nothing", [uid, cacheKey, id]);
      return { audioId: id, seconds: Math.round((pcm.length / 2 / rate) * 10) / 10, cached: false };
    },
    async audio(id, uid = "owner") {
      await ensure();
      const r = await db.query("select rate,data from nova_narrations where id=$1 and owner_id=$2", [String(id), uid]);
      return r.rows[0] ? { rate: r.rows[0].rate, pcm: Buffer.from(r.rows[0].data) } : null;
    },
  };
}

function wavFromPcm(pcm, rate) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function registerCreatorRoutes(app, { creator, route, aiLimit }) {
  app.get("/api/studio/creator/status", route(async (req, res) => res.json(creator.status())));
  app.get("/api/studio/creator/audio/:id", route(async (req, res) => {
    const clip = await creator.audio(req.params.id, req.userId);
    if (!clip) throw bad("Preview voice audio was not found. Generate it again.", 404);
    res.json({ audio: wavFromPcm(clip.pcm, clip.rate).toString("base64"), pcm: clip.pcm.toString("base64"), rate: clip.rate });
  }));
  for (const name of ["plan", "rewrite", "visual", "narrate"])
    app.post(`/api/studio/creator/${name}`, aiLimit, route(async (req, res) => res.json(await creator[name](req.body || {}))));
}
