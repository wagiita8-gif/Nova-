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

test("a directed film is regenerated rather than accepted without dialogue in every scene", async () => {
  const silent = structuredClone(DEMO_FILM);
  for (const scene of silent.scenes) for (const shot of scene.shots) shot.events = shot.events.filter((event) => event.type !== "say");
  let calls = 0;
  await assert.rejects(
    directFilm("A story", async () => { calls++; return JSON.stringify(silent); }),
    /spoken dialogue/i,
  );
  assert.equal(calls, 2);
});


test("unsupported AI character labels are normalized without discarding the film", async () => {
  const film = structuredClone(DEMO_FILM);
  film.cast[0].appearance = { kind: "fruit", fruit: "dragonfruit", accessory: "crown" };
  film.cast[1].appearance = { kind: "person", hair: "spiky" };
  for (const scene of film.scenes) {
    for (const start of Object.values(scene.start)) start.expression = "curious";
    for (const shot of scene.shots) for (const event of shot.events) {
      if (event.type === "expression") event.value = "curious";
    }
  }
  const made = await directFilm("A short story", async () => JSON.stringify(film));
  assert.equal(made.cast[0].appearance.fruit, "apple");
  assert.equal(made.cast[0].appearance.accessory, "none");
  assert.equal(made.cast[1].appearance.hair, "short");
  for (const scene of made.scenes) {
    for (const start of Object.values(scene.start)) assert.equal(start.expression, "neutral");
    for (const shot of scene.shots) for (const event of shot.events) {
      if (event.type === "expression") assert.equal(event.value, "neutral");
    }
  }
});
