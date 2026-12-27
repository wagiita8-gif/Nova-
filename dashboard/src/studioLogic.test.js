import test from "node:test";
import assert from "node:assert/strict";
import { TEMPLATE_FIELDS, buildGraphicSpec, sceneIndex } from "./studioLogic.js";

const form = (over = {}) => ({ title: "", subtitle: "", quote: "", author: "", logline: "", episodeNumber: "", lines: "", characterIds: [], expression: "happy", ...over });

test("every template has a field list and unknown templates yield an empty spec", () => {
  for (const t of ["quote_card", "poster", "thumbnail", "infographic", "carousel", "episode_card", "character_card"]) assert.ok(TEMPLATE_FIELDS[t].length, t);
  assert.deepEqual(buildGraphicSpec("nope", form()), {});
});
test("quote card and poster use only their own fields", () => {
  assert.deepEqual(buildGraphicSpec("quote_card", form({ quote: "Hi", author: "Mia", title: "ignored" })), { quote: "Hi", author: "Mia" });
  const p = buildGraphicSpec("poster", form({ title: "T", subtitle: "S", characterIds: ["c1", "c2"], expression: "sad" }));
  assert.deepEqual(p, { title: "T", subtitle: "S", characters: [{ characterId: "c1", expression: "sad" }, { characterId: "c2", expression: "sad" }] });
});
test("infographic stats and carousel slides are parsed from 'a | b' lines, skipping blank lines", () => {
  assert.deepEqual(buildGraphicSpec("infographic", form({ title: "Facts", lines: "3 | hearts\n\n9|brains\n12" })).stats, [{ value: "3", label: "hearts" }, { value: "9", label: "brains" }, { value: "12", label: "" }]);
  assert.deepEqual(buildGraphicSpec("carousel", form({ lines: "Cover | sub\nOne| body text\n  \nEnd" })).slides, [{ title: "Cover", body: "sub" }, { title: "One", body: "body text" }, { title: "End", body: "" }]);
});
test("episode card takes the series title and a numeric episode number; character card uses a single character", () => {
  const e = buildGraphicSpec("episode_card", form({ title: "The Breakup", logline: "Mango cries", episodeNumber: "3", characterIds: ["c1"] }), { title: "Fruit Drama" });
  assert.deepEqual([e.seriesTitle, e.episodeNumber, e.title, e.characters.length], ["Fruit Drama", 3, "The Breakup", 1]);
  assert.equal(buildGraphicSpec("episode_card", form({ title: "x", episodeNumber: "abc" })).episodeNumber, undefined);
  assert.deepEqual(buildGraphicSpec("character_card", form({ characterIds: ["c9"], expression: "love" })), { characterId: "c9", expression: "love" });
});

test("late AI results follow their scene, or are dropped if it changed", () => {
  const a = { narration: "a", audioId: "" }, b = { narration: "b", audioId: "" };
  assert.equal(sceneIndex([a, b], 0, a, ["narration", "audioId"]), 0);
  assert.equal(sceneIndex([b, a], 0, a, ["narration", "audioId"]), 1);
  assert.equal(sceneIndex([b], 0, a, ["narration", "audioId"]), -1);
});
