import test from "node:test";
import assert from "node:assert/strict";
import { validateStudioInput } from "../src/studio-validation.js";

test("studio project accepts series, character bible and episode planner data", () => {
  const result = validateStudioInput({
    type: "series",
    title: "Fruit Drama",
    premise: "A continuing story about an unusual group of fruit characters.",
    characters: [{ id: "c1", name: "Mango", role: "Lead", appearance: "Yellow mango with a green leaf", voice: "Warm", personality: "Curious", relationships: "Friends with Lime" }],
    episodes: [{ id: "e1", title: "The Screenshot", synopsis: "A secret message changes everything.", status: "idea", platform: "Instagram" }]
  });
  assert.equal(result.title, "Fruit Drama");
  assert.equal(result.characters[0].appearance, "Yellow mango with a green leaf");
  assert.equal(result.episodes[0].synopsis, "A secret message changes everything.");
});

test("studio project rejects unknown types and oversized fields", () => {
  assert.throws(() => validateStudioInput({ title: "Test", type: "movie" }), /type must be/);
  assert.throws(() => validateStudioInput({ title: "x".repeat(161) }), /160 characters/);
});

test("studio project enforces bounded list sizes", () => {
  assert.throws(() => validateStudioInput({ title: "Test", characters: Array.from({ length: 41 }, () => ({ name: "x" })) }), /at most 40/);
});
