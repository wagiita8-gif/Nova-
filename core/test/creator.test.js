import test from "node:test";
import assert from "node:assert/strict";
import { parsePlan, toPcm, createCreator } from "../src/studio/creator.js";
import { MEMBER_ROUTES } from "../src/accounts.js";

test("AI plan is parsed and limited; junk is refused", () => {
  const p = parsePlan('```json\n{"title":"T","scenes":[{"narration":"hi","seconds":99}]}\n```');
  assert.equal(p.scenes[0].seconds, 15);
  assert.throws(() => parsePlan("sorry"), /usable plan/);
});
test("narration request, WAV handling and missing key (fake HTTP, no real API)", async () => {
  const wav = Buffer.alloc(48);
  wav.write("RIFF"); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(4, 40);
  assert.equal(toPcm(wav).pcm.length, 4);
  let url;
  const c = createCreator({ db: { query: async () => ({ rows: [] }) }, env: { GEMINI_API_KEY: "x" }, fetchImpl: async (u) => { url = u; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: wav.toString("base64") } }] } }] }) }; } });
  assert.ok((await c.narrate({ text: "hello" })).audioId);
  assert.match(url, /gemini-3\.8-flash-tts:generateContent/);
  await assert.rejects(createCreator({ env: {} }).narrate({ text: "a" }), /GEMINI_API_KEY/);
  assert.ok(!MEMBER_ROUTES.some(([, re]) => re.test("/api/studio/creator/plan")));
});
