import test from "node:test";
import assert from "node:assert/strict";
import { extractJson, validateIdea, similarity, findSimilar, capabilityFacts } from "../src/ideas-quality.js";
import { platformContentBrief } from "../src/brain.js";
import { classifyFacebookError } from "../src/platforms/facebook-errors.js";

test("extractJson handles fences and chatter, rejects truncated JSON", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Sure! {"a":1} done'), { a: 1 });
  assert.equal(extractJson('{"title": "cut off'), null);
});
test("validateIdea accepts a good idea and keeps the image prompt", () => {
  const idea = validateIdea({ title: " Hello ", caption: "A real caption here.", hashtags: ["NOVA", "#ai", 5], imagePrompt: " blue light " });
  assert.deepEqual(idea, { title: "Hello", caption: "A real caption here.", hashtags: ["NOVA", "#ai"], imagePrompt: "blue light" });
});
test("validateIdea preserves the editorial format and concrete video treatment", () => {
  const idea = validateIdea({
    title: "The missing basket",
    caption: "A tiny story about a very big misunderstanding.",
    hashtags: ["NOVA"],
    contentType: "story_episode",
    videoBrief: "Two recurring characters discover a clue and disagree about what it means."
  });
  assert.equal(idea.contentType, "story_episode");
  assert.match(idea.videoBrief, /recurring characters/);
  assert.equal(validateIdea({
    title: "Fresh idea", caption: "A useful caption for the audience.", hashtags: [],
    contentType: "unsupported_format"
  }).contentType, undefined);
});
test("validateIdea refuses anything that could embarrass a public Page", () => {
  assert.equal(validateIdea({ title: "t", caption: "short", hashtags: [] }), null);
  assert.equal(validateIdea({ title: "t", caption: '{"title":"x","caption":"y"', hashtags: [] }), null); // raw JSON leaked into the caption
  assert.equal(validateIdea({ title: "t", caption: "I couldn't generate a response.", hashtags: "nope" }), null);
  assert.equal(validateIdea(null), null);
});
test("similarity detects rewordings of the same post, not different topics", () => {
  const a = "Meet NOVA, the assistant that schedules your content and publishes to Facebook automatically.";
  const b = "NOVA is an assistant that schedules your content, then publishes it to Facebook automatically!";
  const c = "Three honest lessons from debugging a token expiry at midnight.";
  assert.ok(similarity(a, b) > 0.5);
  assert.ok(similarity(a, c) < 0.2);
});
test("findSimilar flags same titles and near-duplicates, passes fresh ideas", () => {
  const recent = [{ title: "Meet NOVA", caption: "Meet NOVA, the assistant that schedules content and publishes to Facebook." }];
  assert.ok(findSimilar({ title: "meet nova!", caption: "Totally different words about gardening and tomatoes." }, recent));
  assert.ok(findSimilar({ title: "Hi", caption: "Meet NOVA, the assistant that schedules content and publishes to Facebook daily." }, recent));
  assert.equal(findSimilar({ title: "Debugging diary", caption: "Today we traced a retry loop that never stopped and fixed it." }, recent), null);
});
test("capabilityFacts only claims what is connected and names what is not", () => {
  const f = capabilityFacts({ connected: ["Facebook Page publishing (text and images)"], unavailable: ["Instagram publishing", "TikTok publishing"] });
  assert.match(f, /Working now: Facebook/);
  assert.match(f, /never claim these work\): Instagram publishing, TikTok publishing/);
  assert.match(capabilityFacts(), /No publishing platform is connected/);
  assert.match(f, /built-in NOVA Studio capabilities/);
  assert.match(f, /portrait 9:16 MP4 videos/);
});
test("Facebook errors: server errors and Meta's generic codes are 'uncertain' (never auto-retried)", () => {
  assert.equal(classifyFacebookError(500, {}).uncertain, true);
  assert.equal(classifyFacebookError(400, { error: { code: 1, message: "unknown" } }).uncertain, true);
  assert.equal(classifyFacebookError(400, { error: { code: 2, message: "unavailable" } }).uncertain, true);
  const perm = classifyFacebookError(403, { error: { code: 200, message: "permission denied" } });
  assert.equal(perm.uncertain, false); assert.equal(perm.note, "permission denied");
  assert.equal(classifyFacebookError(400, {}).ok, false);
});


test("platform content briefs are audience-specific and GitHub rejects decorative image-only content", () => {
  assert.match(platformContentBrief("facebook"), /community-oriented/);
  assert.match(platformContentBrief("instagram"), /Every post must have a relevant image or Reel video/);
  assert.match(platformContentBrief("tiktok"), /short-form video-first/);
  assert.match(platformContentBrief("youtube"), /actual video asset/);
  assert.match(platformContentBrief("github"), /NEVER attach or publish a standalone decorative image/);
  assert.match(platformContentBrief("github"), /narrated video or a video with an appropriate music track/);
});
