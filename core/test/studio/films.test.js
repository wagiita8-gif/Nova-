import test from "node:test";
import assert from "node:assert/strict";
import { buildLipSyncEnvelope } from "../../src/studio/films.js";

test("lip-sync envelope tracks silence and louder voice sections", () => {
  const rate = 30000, pcm = Buffer.alloc(rate / 10 * 2);
  for (let i = 0; i < rate / 20; i++) pcm.writeInt16LE(0, i * 2);
  for (let i = rate / 20; i < rate / 10; i++) pcm.writeInt16LE(10000, i * 2);
  const envelope = buildLipSyncEnvelope(pcm, rate);
  assert.equal(envelope.length, 3);
  assert.equal(envelope[0], 0);
  assert.ok(envelope[1] > 0.8);
  assert.ok(envelope[2] > 0.8);
});

test("lip-sync envelope rejects unsupported audio data", () => {
  assert.throws(() => buildLipSyncEnvelope(Buffer.alloc(0), 24000), /Voice audio was empty/);
  assert.throws(() => buildLipSyncEnvelope(Buffer.from([1]), 24000), /Voice audio was empty/);
});

test("film export requests a separate Gemini voice for each speaking character", async () => {
  const { createFilms } = await import("../../src/studio/films.js");
  const { DEMO_FILM } = await import("../../src/studio/demo-film.js");
  const film = structuredClone(DEMO_FILM);
  for (const scene of film.scenes) for (const shot of scene.shots) shot.events = shot.events.filter((event) => event.type !== "say");
  film.scenes[0].shots[0].events.push(
    { who: "leo", type: "say", at: 1, dur: 1, text: "Hello there" },
    { who: "ava", type: "say", at: 3, dur: 1, text: "Hi Leo" },
  );
  const calls = [], clips = [];
  const db = { query: async (sql) => sql.includes("select film") ? { rows: [{ film }] } : { rows: [], rowCount: 1 } };
  const videos = { assertReady: async () => {}, createJob: async (job) => { clips.push(job); return { id: "job-1" }; } };
  const service = createFilms({ db, videos, rasterize: async () => Buffer.alloc(0),
    narrate: async ({ text, voice }) => { calls.push({ text, voice }); return { audioId: `audio-${calls.length}`, seconds: 0.8 }; },
    audio: async () => ({ rate: 24000, pcm: Buffer.alloc(24000 * 2) }),
  });
  await service.render("film-1", "owner", { includeVoices: true });
  assert.deepEqual(calls, [{ text: "Hello there", voice: "Kore" }, { text: "Hi Leo", voice: "Puck" }]);
});

test("voice-enabled export refuses a film with no dialogue instead of silently exporting it", async () => {
  const { createFilms } = await import("../../src/studio/films.js");
  const { DEMO_FILM } = await import("../../src/studio/demo-film.js");
  const film = structuredClone(DEMO_FILM);
  for (const scene of film.scenes) for (const shot of scene.shots) shot.events = shot.events.filter((event) => event.type !== "say");
  const db = { query: async (sql) => sql.includes("select film") ? { rows: [{ film }] } : { rows: [], rowCount: 1 } };
  let created = false;
  const service = createFilms({ db, videos: { assertReady: async () => {}, createJob: async () => { created = true; } },
    rasterize: async () => Buffer.alloc(0), narrate: async () => ({ audioId: "x", seconds: 1 }), audio: async () => ({ rate: 24000, pcm: Buffer.alloc(48000) }) });
  await assert.rejects(service.render("film-1", "owner", { includeVoices: true }), /no spoken dialogue.*export would be silent/i);
  assert.equal(created, false);
});

test("voice-enabled export never queues a film when narration generation fails", async () => {
  const { createFilms } = await import("../../src/studio/films.js");
  const { DEMO_FILM } = await import("../../src/studio/demo-film.js");
  const film = structuredClone(DEMO_FILM);
  const db = { query: async (sql) => sql.includes("select film") ? { rows: [{ film }] } : { rows: [], rowCount: 1 } };
  let created = false;
  const service = createFilms({ db, videos: { assertReady: async () => {}, createJob: async () => { created = true; } },
    rasterize: async () => Buffer.alloc(0), narrate: async () => { throw new Error("Narration failed: quota exceeded (429)"); },
    audio: async () => ({ rate: 24000, pcm: Buffer.alloc(48000) }) });
  await assert.rejects(service.render("film-1", "owner", { includeVoices: true }), /Narration failed.*quota exceeded/);
  assert.equal(created, false);
});
