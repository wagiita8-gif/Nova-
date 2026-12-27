import test from "node:test";
import assert from "node:assert/strict";
import { directFilm } from "../../src/studio/director.js";
import { frame } from "../../src/studio/film.js";
import { DEMO_FILM } from "../../src/studio/demo-film.js";

test("a directed film shows dialogue", async () => {
  const film = structuredClone(DEMO_FILM);
  film.scenes[0].shots[0].events.push({ who: "leo", type: "say", at: 0, dur: 2, text: "Hi <Ava>" });
  const made = await directFilm("x", async () => JSON.stringify(film));
  assert.match(frame(made, 0.5), /Hi &lt;Ava&gt;/);
});


test("AI-directed characters receive separate default voices when the model omits them", async () => {
  const film = structuredClone(DEMO_FILM);
  film.cast.forEach((character) => delete character.voice);
  const made = await directFilm("x", async () => JSON.stringify(film));
  assert.deepEqual(made.cast.map((c) => c.voice), ["Kore", "Puck"]);
});
