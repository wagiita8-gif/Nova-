import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frame, stateAt, validateFilm, filmDuration, ensureDistinctVoices } from "../../src/studio/film.js";
import { legDrop } from "../../src/studio/rig.js";
import { characterGroup } from "../../src/studio/characterArt.js";
import { cleanDoc, frameSvg } from "../../src/studio/scene.js";
import { DEMO_FILM } from "../../src/studio/demo-film.js";

const scene = DEMO_FILM.scenes[0];
const CAST = [["mango", "bow", "#ec4899"], ["banana", "none", null], ["apple", "glasses", 'r="26"'], ["lemon", "cap", "#1d4ed8"]];

test("scene videos keep each character's accessory and custom colours", () => {
  for (const [fruit, accessory, mark] of CAST) {
    const doc = cleanDoc({ scenes: [{ layers: [{ type: "character", fruit, accessory, body: "#123456", accent: "#654321" }] }] });
    const svg = frameSvg(doc, 0);
    if (mark) assert.ok(svg.includes(mark), `${fruit} lost its ${accessory}`);
    assert.ok(svg.includes("#123456"), `${fruit} lost its body colour`);
    assert.ok(svg.includes("#654321"), `${fruit} lost its accent colour`);
  }
});
test("a blink closes both eyes", () => {
  for (const expression of ["neutral", "happy", "love", "wink"]) {
    const svg = characterGroup({ kind: "fruit" }, { expression, blink: true });
    assert.equal(svg.match(/class="blink"/g).length, 2);
  }
});
test("the demo is a valid 30-second film", () => {
  assert.equal(validateFilm(DEMO_FILM), DEMO_FILM);
  assert.equal(filmDuration(DEMO_FILM), 30);
});
test("voice choices are limited to supported Gemini prebuilt voices", () => {
  const voiced = structuredClone(DEMO_FILM);
  voiced.cast[0].voice = "Kore";
  assert.equal(validateFilm(voiced), voiced);
  voiced.cast[0].voice = "unknown";
  assert.throws(() => validateFilm(voiced), /Voice must be one of/);
});

test("person characters use the jointed rig and render without broken SVG values", () => {
  const humanFilm = structuredClone(DEMO_FILM);
  humanFilm.cast[0].name = "Maya";
  humanFilm.cast[0].appearance = { kind: "person", skin: "#8d5524", hair: "curly", hairColor: "#24150f", outfit: "#2563eb", accessory: "glasses" };
  assert.equal(validateFilm(humanFilm), humanFilm);
  const svg = frame(humanFilm, 2);
  assert.match(svg, /#8d5524/);
  assert.match(svg, /#2563eb/);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
});

test("the same input gives the same frame, with no broken numbers", () => {
  for (let t = 0; t <= 30; t += 0.25) {
    const a = frame(DEMO_FILM, t);
    assert.equal(a, frame(structuredClone(DEMO_FILM), t));
    assert.doesNotMatch(a, /NaN|undefined|Infinity/);
  }
});
test("legs move while walking and rest when standing", () => {
  assert.notDeepEqual(stateAt(scene, "leo", 1.5).legs, stateAt(scene, "leo", 2).legs);
  assert.ok(stateAt(scene, "leo", 4.5).legs.flat().every((n) => Math.abs(n) === 0));
});
test("the lowest foot stays on the ground through a walk", () => {
  for (let t = 0.5; t < 4; t += 0.05) {
    const { legs } = stateAt(scene, "leo", t);
    assert.ok(legDrop(legs) >= -0.001 && legDrop(legs) < 20);
  }
});
test("characters do not jump between frames", () => {
  for (const id of ["leo", "ava"]) for (let t = 0; t < 29.9; t += 1 / 24) assert.ok(Math.abs(stateAt(scene, id, t + 1 / 24).x - stateAt(scene, id, t).x) < 30);
});
test("unsupported actions are rejected, not ignored", () => {
  const film = structuredClone(DEMO_FILM);
  film.scenes[0].shots[0].events.push({ who: "leo", type: "fly", at: 1 });
  assert.throws(() => validateFilm(film), /Unknown action: fly/);
});
test("the dashboard engine matches core (run npm run sync-engine)", () => {
  for (const f of ["brand.js", "characterArt.js", "rig.js", "film.js", "demo-film.js"]) {
    const read = (p) => readFileSync(new URL(p + f, import.meta.url), "utf8");
    assert.equal(read("../../../dashboard/src/engine/"), read("../../src/studio/"), f);
  }
});


test("dialogue mouth opens from the supplied voice waveform instead of expression toggles", () => {
  const film = structuredClone(DEMO_FILM);
  film.scenes[0].shots[0].events.push({ who: "leo", type: "say", at: 1, dur: 2, text: "Hello there" });
  const closed = frame(film, 1.05, { audioClips: [{ who: "leo", at: 1, envelope: [0, 0, 0] }] });
  const open = frame(film, 1.05, { audioClips: [{ who: "leo", at: 1, envelope: [1, 1, 1] }] });
  assert.notEqual(closed, open);
  assert.match(open, /fill="#7a1f2b"/);
  assert.match(open, /Leo Lemon: Hello there/);
  assert.match(closed, /Leo Lemon: Hello there/); // captions remain visible even during a quiet phoneme
});

test("speaking state exposes a bounded mouth aperture", () => {
  const talking = structuredClone(DEMO_FILM.scenes[0]);
  talking.shots[0].events.push({ who: "leo", type: "say", at: 1, dur: 2, text: "Hello" });
  assert.equal(stateAt(talking, "leo", 1.2, 0).mouthOpen, 0);
  assert.equal(stateAt(talking, "leo", 1.2, 1).mouthOpen, 1);
  assert.ok(stateAt(talking, "leo", 1.2, 0.4).mouthOpen > 0);
  assert.equal(stateAt(talking, "leo", 3.1, 1).mouthOpen, 0);
});


test("a finished voice clip does not fall back to fake preview mouth movement", () => {
  const film = structuredClone(DEMO_FILM);
  film.scenes[0].shots[0].events.push({ who: "leo", type: "say", at: 1, dur: 2, text: "A long line" });
  const shortTrack = [{ who: "leo", at: 1, envelope: [1, 1, 1] }];
  const afterVoice = frame(film, 1.2, { audioClips: shortTrack });
  const silentTrack = frame(film, 1.2, { audioClips: [{ who: "leo", at: 1, envelope: [0, 0, 0] }] });
  assert.equal(afterVoice, silentTrack);
});


test("every character can keep a distinct, supported voice assignment", () => {
  const film = structuredClone(DEMO_FILM);
  ensureDistinctVoices(film);
  assert.equal(film.cast[0].voice, "Kore");
  assert.equal(film.cast[1].voice, "Puck");
  assert.equal(new Set(film.cast.map((c) => c.voice)).size, film.cast.length);
  assert.equal(validateFilm(film), film);
});

test("duplicate explicit character voices are rejected until reassigned", () => {
  const film = structuredClone(DEMO_FILM);
  film.cast[0].voice = "Kore";
  film.cast[1].voice = "Kore";
  assert.throws(() => validateFilm(film), /Each character needs a different voice/);
  ensureDistinctVoices(film);
  assert.notEqual(film.cast[0].voice, film.cast[1].voice);
  assert.equal(validateFilm(film), film);
});
