import test from "node:test";
import assert from "node:assert/strict";
import { createFilms } from "../../src/studio/films.js";
import { DEMO_FILM } from "../../src/studio/demo-film.js";

test("export queues an animation job; a broken film is not saved", async () => {
  let job;
  const db = { query: async () => ({ rows: [{ film: DEMO_FILM }] }) };
  const films = createFilms({ db, videos: { createJob: async (j) => (job = j) } });
  await films.render("a");
  assert.equal(job.meta.method, "puppet_animation");
  await assert.rejects(films.save({ version: 9 }));
});
