// All HTTP here is FAKE. These tests prove request shape and audio handling, not that Google accepts them.
import test from "node:test";
import assert from "node:assert/strict";
import { parsePlan, toPcm, createCreator } from "../src/studio/creator.js";
import { MEMBER_ROUTES } from "../src/accounts.js";
import { toneWav } from "./tone.js";

const reply = (data, mimeType = "audio/wav") => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data: data.toString("base64") } }] } }] }) });

test("AI plan is parsed and limited; junk is refused", () => {
  const p = parsePlan('```json\n{"title":"T","scenes":[{"narration":"hi","seconds":99}]}\n```');
  assert.equal(p.scenes[0].seconds, 15);
  assert.throws(() => parsePlan("sorry"), /usable plan/);
});

test("narration sends the voice correctly and stores exactly the samples that came back (fake HTTP)", async () => {
  const wav = toneWav(440, 1.5);
  let url, body, stored;
  const c = createCreator({
    db: { query: async (sql, a) => { if (sql.startsWith("insert into nova_narrations(")) stored = a; return { rows: [] }; } },
    env: { GEMINI_API_KEY: "x" },
    fetchImpl: async (u, o) => { url = u; body = JSON.parse(o.body); return reply(wav); },
  });
  const out = await c.narrate({ text: "hello", voice: "Puck" });
  assert.match(url, /gemini-3\.8-flash-tts:generateContent$/);
  assert.deepEqual(body.generationConfig, { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } } });
  assert.equal(body.contents[0].parts[0].text, "hello");
  assert.equal(out.seconds, 1.5);
  assert.equal(stored[2], 24000);
  assert.deepEqual(stored[3], wav.subarray(44)); // header stripped, every sample kept
});

test("raw PCM is accepted; wrong, empty or cut-off audio is refused", () => {
  const wav = toneWav(440, 0.1);
  assert.equal(toPcm(wav.subarray(44), "audio/L16;codec=pcm;rate=16000").rate, 16000);
  const stereo = Buffer.from(wav); stereo.writeUInt16LE(2, 22);
  const float = Buffer.from(wav); float.writeUInt16LE(3, 20);
  for (const b of [stereo, float, wav.subarray(0, 44), wav.subarray(0, 1000)]) assert.throws(() => toPcm(b), /audio/i);
  assert.throws(() => toPcm(Buffer.from("ID3 not pcm"), "audio/mpeg"), /Unsupported/);
});

test("status follows configuration; a missing key is refused; members have no access", async () => {
  const status = (env) => createCreator({ env }).status();
  assert.deepEqual(status({}), { planning: false, narration: false, visuals: false });
  assert.equal(status({ GEMINI_API_KEY: "   " }).narration, false);
  assert.deepEqual(status({ GEMINI_API_KEY: "x" }), { planning: false, narration: true, visuals: false });
  assert.equal(status({ GEMINI_API_KEY: "x", GEMINI_MODEL: "m" }).planning, true);
  await assert.rejects(createCreator({ env: {} }).narrate({ text: "a" }), /GEMINI_API_KEY/);
  assert.ok(!MEMBER_ROUTES.some(([, re]) => re.test("/api/studio/creator/plan")));
});
