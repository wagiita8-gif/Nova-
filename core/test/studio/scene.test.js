import test from "node:test";
import assert from "node:assert/strict";
import { cleanDoc, frameSvg } from "../../src/studio/scene.js";

const doc = cleanDoc({ scenes: [{ seconds: 2, layers: [{ type: "character", pose: "walking", from: { x: 0, y: 300 }, to: { x: 200, y: 300 } }] }] });
test("characters move between frames", () => assert.notEqual(frameSvg(doc, 0), frameSvg(doc, 1)));
test("limits are enforced", () => assert.throws(() => cleanDoc({ scenes: Array(10).fill({ seconds: 10 }) }), /90 seconds/));
test("text is escaped", () => assert.ok(!frameSvg(cleanDoc({ scenes: [{ layers: [{ type: "text", text: "<script>" }] }] }), 0).includes("<script>")));
