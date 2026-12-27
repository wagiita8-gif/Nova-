import test from "node:test";
import assert from "node:assert/strict";
import { createFilms } from "../../src/studio/films.js";
import { DEMO_FILM } from "../../src/studio/demo-film.js";

test("saving validates the film and scopes saved films to their owner", async () => {
  const calls = [];
  const db = { query: async (sql, values = []) => {
    calls.push({ sql, values });
    if (sql.includes("select film")) return { rows: [{ film: DEMO_FILM }] };
    if (sql.includes("select id,title,updated_at")) return { rows: [{ id: "film-1", title: "Demo" }] };
    return { rows: [] };
  } };
  const films = createFilms({ db, videos: {}, rasterize: async () => Buffer.from("png") });
  const saved = await films.save(DEMO_FILM, "member-1");
  assert.ok(saved.id);
  assert.ok(calls.some((x) => x.sql.includes("insert into nova_films") && x.values[3] === "member-1"));
  assert.deepEqual(await films.list("member-1"), [{ id: "film-1", title: "Demo" }]);
  await films.get("film-1", "member-1");
  assert.ok(calls.some((x) => x.sql.includes("select film") && x.values[1] === "member-1"));
  await assert.rejects(films.save({ version: 9 }, "member-1"), /Film version/);
});

test("render queues the saved film as an animation MP4 job for the same owner", async () => {
  let job;
  const db = { query: async (sql) => sql.includes("select film") ? { rows: [{ film: DEMO_FILM }] } : { rows: [] } };
  const films = createFilms({ db, videos: { createJob: async (value) => (job = value, { id: "video-1", status: "rendering" }) }, rasterize: async () => Buffer.from("png") });
  const result = await films.render("film-1", "member-1");
  assert.deepEqual(result, { id: "video-1", status: "rendering" });
  assert.equal(job.meta.method, "puppet_animation");
  assert.equal(job.ownerId, "member-1");
  assert.equal(job.title, DEMO_FILM.title);
  assert.equal(typeof job.job, "function");
});

test("a missing or differently owned film cannot be exported", async () => {
  const db = { query: async () => ({ rows: [] }) };
  const films = createFilms({ db, videos: { createJob: async () => { throw new Error("must not queue"); } }, rasterize: async () => Buffer.from("png") });
  await assert.rejects(films.render("private-film", "other-user"), /Film not found/);
});

test("dialogue is synthesised with each character voice and aligned to the film timeline", async () => {
  let job, spoken;
  const film = structuredClone(DEMO_FILM);
  film.scenes[0].shots[0].events.push({ who: "leo", type: "say", at: 2, dur: 1.5, text: "Hello there." });
  const db = { query: async (sql) => sql.includes("select film") ? { rows: [{ film }] } : { rows: [] } };
  const films = createFilms({
    db,
    videos: { createJob: async (value) => (job = value, { id: "video-voice", status: "rendering" }) },
    rasterize: async () => Buffer.from("png"),
    narrate: async (args, ownerId) => (spoken = { ...args, ownerId }, { audioId: "voice-1" }),
    audio: async (id, ownerId) => ({ rate: 24000, pcm: Buffer.alloc(4800) })
  });
  await films.render("film-voice", "member-1");
  assert.equal(spoken.text, "Hello there.");
  assert.equal(spoken.voice, "Kore");
  assert.equal(spoken.ownerId, "member-1");
  assert.equal(job.meta.voices, 1);
  assert.equal(job.ownerId, "member-1");
});

test("updating a saved film validates it and cannot cross owner boundaries", async () => {
  const calls = [];
  const db = { query: async (sql, values = []) => {
    calls.push({ sql, values });
    if (sql.includes("update nova_films")) return { rowCount: values[1] === "member-1" ? 1 : 0, rows: [{ id: values[0] }] };
    return { rows: [] };
  } };
  const films = createFilms({ db, videos: {}, rasterize: async () => Buffer.from("png") });
  assert.deepEqual(await films.update("film-1", DEMO_FILM, "member-1"), { id: "film-1" });
  assert.ok(calls.some((x) => x.sql.includes("update nova_films") && x.values[1] === "member-1"));
  await assert.rejects(films.update("film-1", DEMO_FILM, "other-user"), /Film not found/);
  await assert.rejects(films.update("film-1", { version: 99 }, "member-1"), /Film version/);
});
