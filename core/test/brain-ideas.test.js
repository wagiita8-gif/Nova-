import test from "node:test";
import assert from "node:assert/strict";
import { generateIdea } from "../src/brain.js";

const GOOD = { title: "Why queues beat panic", caption: "A calm queue turns scattered ideas into steady, reviewable posts.", hashtags: ["NOVA"], imagePrompt: "navy and blue light" };
function stubFetch(...texts) {
  const calls = []; let i = 0;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: texts[Math.min(i++, texts.length - 1)] }] } }] }) };
  };
  return calls;
}
const env = () => { process.env.AI_PROVIDER = "gemini"; process.env.GEMINI_API_KEY = "SECRET-KEY"; process.env.GEMINI_MODEL = "test-model"; };

test("garbage output is never turned into a post (regression: raw model text used to become the caption)", async () => {
  env(); const calls = stubFetch('{"title":"cut off', "I couldn't generate a response.");
  await assert.rejects(() => generateIdea("x"), /Nothing was queued/);
  assert.equal(calls.length, 2);
});
test("a valid idea is returned and the API key travels in a header, not the URL", async () => {
  env(); const calls = stubFetch(JSON.stringify({ ...GOOD, imagePrompt: undefined }));
  const idea = await generateIdea("x");
  assert.equal(idea.title, GOOD.title);
  assert.ok(idea.imagePrompt.length > 20);
  assert.ok(!calls[0].url.includes("SECRET-KEY"));
  assert.equal(calls[0].opts.headers["x-goog-api-key"], "SECRET-KEY");
});
test("retries once after invalid JSON", async () => {
  env(); const calls = stubFetch("nope", JSON.stringify(GOOD));
  assert.equal((await generateIdea("x")).title, GOOD.title);
  assert.equal(calls.length, 2);
  assert.match(calls[1].body.contents[0].parts[0].text, /not valid JSON/);
});
test("a near-duplicate of a recent post is rejected and regenerated", async () => {
  env();
  const dup = { ...GOOD, title: "Calm queues", caption: "A calm queue turns scattered ideas into steady, reviewable posts every day." };
  const fresh = { title: "Debug diary", caption: "Today a retry counter that never counted taught us to log every attempt.", hashtags: ["BuildInPublic"] };
  const calls = stubFetch(JSON.stringify(dup), JSON.stringify(fresh));
  const idea = await generateIdea("x", { recent: [{ title: GOOD.title, caption: GOOD.caption }] });
  assert.equal(idea.title, "Debug diary");
  assert.match(calls[1].body.contents[0].parts[0].text, /too similar/);
});
test("recent posts and verified capability facts reach the model", async () => {
  env(); const calls = stubFetch(JSON.stringify(GOOD));
  await generateIdea("x", { recent: [{ title: "Old title", caption: "old caption" }], facts: "Working now: Facebook. Not available yet (never claim these work): Instagram." });
  const system = calls[0].body.systemInstruction.parts[0].text;
  assert.match(system, /Old title/);
  assert.match(system, /never claim these work\): Instagram/);
});
