import test from "node:test";
import assert from "node:assert/strict";
import { METHODS, checkCaptionClaims, assertMethodAvailable, methodLabel, isKnownMethod } from "../../src/studio/methods.js";
import { featureStatus, allFeatureStatuses, TIERS, WORKSPACES } from "../../src/studio/flags.js";
import { assessContent, mayAutoPublish } from "../../src/studio/policy.js";
import { createCloudflareImageProvider, buildImagePrompt } from "../../src/studio/cloudflare.js";
import { createProviderRegistry } from "../../src/studio/providers.js";

test("a slideshow or designed image can never be described as AI-generated footage", () => {
  assert.equal(checkCaptionClaims("Watch this AI-generated video!", "assembled_video").length, 1);
  assert.equal(checkCaptionClaims("An AI generated clip of a fruit fight", "template_graphic").length, 1);
  assert.equal(checkCaptionClaims("Footage generated with AI", "assembled_video").length, 1);
  assert.equal(checkCaptionClaims("AI-generated video", "ai_video").length, 0);
});
test("AI-image and animation claims are checked too", () => {
  assert.equal(checkCaptionClaims("Our AI-generated image of Mars", "template_graphic").length, 1);
  assert.equal(checkCaptionClaims("Our AI-generated image of Mars", "ai_image").length, 0);
  assert.equal(checkCaptionClaims("A fully animated episode", "assembled_video").length, 1);
  assert.equal(checkCaptionClaims("A fully animated episode", "puppet_animation").length, 0);
  assert.equal(checkCaptionClaims("Plain caption with no claims", "template_graphic").length, 0);
});
test("methods that are not built yet cannot be selected", () => {
  assert.doesNotThrow(() => assertMethodAvailable("template_graphic"));
  assert.doesNotThrow(() => assertMethodAvailable("ai_image"));
  assert.doesNotThrow(() => assertMethodAvailable("puppet_animation"));
  for (const m of ["ai_video", "stock"]) assert.throws(() => assertMethodAvailable(m), /not available/);
  assert.throws(() => assertMethodAvailable("magic"), /Unknown/);
  assert.equal(isKnownMethod("ai_video"), true);
  assert.equal(methodLabel("ai_video"), "AI-generated video footage");
  assert.equal(METHODS.ai_video.available, false);
});

test("tiers: Free is on; Medium and Premium are defined but permanently off", () => {
  assert.equal(TIERS.FREE.enabled, true);
  assert.equal(TIERS.MEDIUM_AD_SUPPORTED.enabled, false);
  assert.equal(TIERS.PREMIUM.enabled, false);
  assert.equal(featureStatus("rewarded_ads").enabled, false);
  assert.match(featureStatus("rewarded_ads").reason, /ad network/);
  assert.equal(featureStatus("priority_processing").enabled, false);
});
test("features report precise reasons for being unavailable", () => {
  assert.equal(featureStatus("studio_graphics").enabled, true);
  assert.equal(featureStatus("studio_stories").enabled, true);
  assert.match(featureStatus("studio_ai_images", { imageAvailable: false }).reason, /Cloudflare/);
  assert.equal(featureStatus("studio_ai_images", { imageAvailable: true }).enabled, true);
  assert.match(featureStatus("studio_video_render", { ffmpegVerified: false }).reason, /self-test/);
  assert.equal(featureStatus("studio_video_render", { ffmpegVerified: true }).enabled, true);
  assert.match(featureStatus("ai_video_generation", {}).reason, /Premium|paid|payment|No AI video/i);
  assert.equal(featureStatus("nope").enabled, false);
  assert.ok(allFeatureStatuses({}).length >= 7);
});
test("NOVA Media and the NOVA platform product never share features", () => {
  assert.equal(featureStatus("studio_graphics", { workspace: WORKSPACES.PLATFORM }).enabled, false);
  assert.match(featureStatus("studio_graphics", { workspace: WORKSPACES.PLATFORM }).reason, /not launched/);
  assert.equal(featureStatus("studio_graphics", { workspace: WORKSPACES.NOVA_MEDIA }).enabled, true);
});

test("policy: sensitive topics always need approval", () => {
  for (const [text, why] of [["The election results shock the parliament", "political topic"], ["Praying at church changed him", "religious topic"], ["This miracle remedy will cure cancer", "health claim"], ["Invest in bitcoin for guaranteed returns", "financial claim"], ["He was arrested after the scandal", "claim about a real person"], ["Sponsored by BrandX, use promo code NOVA", "sponsorship or partnership"], ["The disaster victims died", "tragedy or violence"]]) {
    const r = assessContent({ text });
    assert.equal(r.requiresApproval, true, text);
    assert.ok(r.reasons.includes(why), `${text} -> ${r.reasons}`);
  }
});
test("policy: sexual or violent-instruction content is blocked outright", () => {
  assert.equal(assessContent({ text: "an erotic story" }).blocked, true);
  assert.equal(assessContent({ text: "how to make a bomb" }).blocked, true);
});
test("policy: factual content needs sources; fiction about fruit does not", () => {
  assert.equal(assessContent({ text: "Octopuses have three hearts", kind: "discovery", sources: [] }).requiresApproval, true);
  assert.equal(assessContent({ text: "Octopuses have three hearts", kind: "discovery", sources: ["https://example.org"] }).requiresApproval, false);
  const fruit = assessContent({ text: "Mango storms out after Banana forgets her birthday!", kind: "fiction" });
  assert.deepEqual([fruit.blocked, fruit.requiresApproval], [false, false]);
});
test("policy: unknown licences, AI footage and mature themes for young series need approval", () => {
  assert.ok(assessContent({ text: "hi", assets: [{ license: "unknown" }] }).reasons.includes("an asset has no recorded licence"));
  assert.ok(assessContent({ text: "hi", assets: [{ license: "CC0", method: "ai_video" }] }).reasons.includes("AI-generated footage needs a manual check"));
  assert.equal(assessContent({ text: "They start dating and drinking alcohol", series: { audience: "young" } }).requiresApproval, true);
  assert.equal(assessContent({ text: "They study for the maths test", series: { audience: "young" } }).requiresApproval, false);
});
test("automatic publishing only happens for clean routine content with autonomy on and not paused", () => {
  const clean = assessContent({ text: "Banana slips on a peel" });
  assert.equal(mayAutoPublish(clean, { autonomyEnabled: true, paused: false }).ok, true);
  assert.equal(mayAutoPublish(clean, { autonomyEnabled: false, paused: false }).ok, false);
  assert.equal(mayAutoPublish(clean, { autonomyEnabled: true, paused: true }).ok, false);
  assert.equal(mayAutoPublish(assessContent({ text: "election news" }), { autonomyEnabled: true, paused: false }).ok, false);
  assert.equal(mayAutoPublish(assessContent({ text: "erotic" }), { autonomyEnabled: true, paused: false }).ok, false);
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2000, 5)]);
const okFetch = (capture) => async (url, opts) => { capture.url = url; capture.opts = opts; return { ok: true, status: 200, json: async () => ({ success: true, result: { image: JPEG.toString("base64") } }) }; };
test("Cloudflare provider: needs both keys, reports why, sends the token only as a header", async () => {
  const none = createCloudflareImageProvider({ env: {} });
  assert.equal(none.available(), false);
  assert.match(none.unavailableReason(), /ACCOUNT_ID/);
  await assert.rejects(() => none.generate({ prompt: "x" }), (e) => e.statusCode === 503);
  const cap = {};
  const p = createCloudflareImageProvider({ env: { CLOUDFLARE_ACCOUNT_ID: "acc1", CLOUDFLARE_API_TOKEN: "SECRET" }, fetchImpl: okFetch(cap) });
  const r = await p.generate({ prompt: "a red apple", steps: 99, seed: 7 });
  assert.equal(r.mimeType, "image/jpeg");
  assert.ok(!cap.url.includes("SECRET")); assert.equal(cap.opts.headers.Authorization, "Bearer SECRET");
  const sent = JSON.parse(cap.opts.body);
  assert.equal(sent.steps, 8); assert.equal(Object.hasOwn(sent, "seed"), false);
  assert.deepEqual(Object.keys(sent).sort(), ["prompt", "steps"]);
  assert.match(cap.url, /accounts\/acc1\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
});
test("Cloudflare provider: quota errors say so and never imply a paid fallback; bad data is rejected", async () => {
  const mk = (res) => createCloudflareImageProvider({ env: { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" }, fetchImpl: async () => res });
  await assert.rejects(() => mk({ ok: false, status: 429, json: async () => ({ success: false, errors: [{ message: "daily neurons exceeded" }] }) }).generate({ prompt: "x" }), (e) => e.statusCode === 429 && /not switch to a paid provider/.test(e.message));
  await assert.rejects(() => mk({ ok: true, status: 200, json: async () => ({ success: true, result: { image: Buffer.from("not an image").toString("base64") } }) }).generate({ prompt: "x" }), /not a JPEG/);
  await assert.rejects(() => mk({ ok: true, status: 200, json: async () => ({ success: true, result: {} }) }).generate({ prompt: "x" }), /no image/);
  await assert.rejects(() => mk({ ok: true, status: 200, json: async () => ({}) }).generate({ prompt: "  " }), /prompt is required/);
});
test("image prompts get style guidance and always exclude text", () => {
  const p = buildImagePrompt({ prompt: "A mango crying", genreMood: "colourful, playful", characterBible: "round orange mango" });
  assert.match(p, /A mango crying/); assert.match(p, /colourful, playful/); assert.match(p, /round orange mango/); assert.match(p, /No text/);
});
test("registry is honest: no key means unavailable with a reason, video generation is never available, nothing is paid", () => {
  const off = createProviderRegistry({ env: {} }).status();
  assert.equal(off.image[0].available, false); assert.match(off.image[0].reason, /CLOUDFLARE/);
  assert.equal(off.video_generation[0].available, false);
  assert.equal(off.designed_graphics[0].available, true);
  assert.equal(off.image.find((i) => i.id === "gemini-image").available, false);
  const on = createProviderRegistry({ env: { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", GEMINI_IMAGE_ENABLED: "true" } }).status();
  assert.equal(on.image[0].available, true);
  assert.match(on.image.find((i) => i.id === "gemini-image").reason, /NOT used by the studio/);
});
