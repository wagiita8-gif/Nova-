import test from "node:test";
import assert from "node:assert/strict";
import { parseTags, fullLength, buildTargets } from "./composerLogic.js";

const file = (name, type = "image/png") => ({ name, type });
const read = async (f) => `b64:${f.name}`;
const plans = { facebook: { scheduleMode: "slot", localAt: "", approve: true }, instagram: { scheduleMode: "at", localAt: "2026-12-20T18:30", approve: false } };

test("hashtag parsing strips #, splits on spaces and commas, dedupes", () => {
  assert.deepEqual(parseTags("#a, b  #a c"), ["a", "b", "c"]);
  assert.deepEqual(parseTags(""), []);
});
test("length counts caption plus the hashtag line, like the server does", () => {
  assert.equal(fullLength({ caption: " Hi ", hashtags: "a b" }), "Hi\n\n#a #b".length);
  assert.equal(fullLength({ caption: "Hi", hashtags: "" }), 2);
});
test("shared mode uploads the image once and points the other platforms at it", async () => {
  const shared = { caption: "Same", hashtags: "x", file: file("pic.png"), altText: "A pic" };
  const t = await buildTargets({ chosen: ["facebook", "instagram"], sharedMode: true, shared, custom: {}, plans, readBase64: read });
  assert.deepEqual(t[0].media, { upload: { mimeType: "image/png", data: "b64:pic.png", altText: "A pic" } });
  assert.deepEqual(t[1].media, { sameAs: 0 });
  assert.deepEqual(t.map((x) => x.caption), ["Same", "Same"]);
});

test("shared video upload is uploaded once and shared with the other platform", async () => {
  const shared = { caption: "A Reel", hashtags: "story", file: file("episode.mp4", "video/mp4"), altText: "" };
  const uploads = [];
  const uploadVideo = async (f) => { uploads.push(f.name); return { uploadId: "video-upload-1" }; };
  const t = await buildTargets({ chosen: ["facebook", "instagram"], sharedMode: true, shared, custom: {}, plans, readBase64: read, uploadVideo });
  assert.deepEqual(uploads, ["episode.mp4"]);
  assert.deepEqual(t[0].media, { videoUploadId: "video-upload-1" });
  assert.deepEqual(t[1].media, { sameAs: 0 });
});

test("custom mode: different text and a different image per platform, each uploaded separately", async () => {
  const custom = { facebook: { caption: "B", hashtags: "", file: file("fb.png"), altText: "" }, instagram: { caption: "A", hashtags: "reel", file: file("ig.jpg", "image/jpeg"), altText: "" } };
  const t = await buildTargets({ chosen: ["instagram", "facebook"], sharedMode: false, shared: {}, custom, plans, readBase64: read });
  assert.equal(t[0].platform, "instagram"); assert.equal(t[0].caption, "A"); assert.equal(t[0].media.upload.data, "b64:ig.jpg"); assert.equal(t[0].media.upload.mimeType, "image/jpeg");
  assert.equal(t[1].platform, "facebook"); assert.equal(t[1].caption, "B"); assert.equal(t[1].media.upload.data, "b64:fb.png");
});
test("each platform keeps its own schedule and approval choice", async () => {
  const shared = { caption: "x", hashtags: "", file: null, altText: "" };
  const t = await buildTargets({ chosen: ["facebook", "instagram"], sharedMode: true, shared, custom: {}, plans, readBase64: read });
  assert.deepEqual(t[0].schedule, { mode: "slot" }); assert.equal(t[0].approve, true);
  assert.deepEqual(t[1].schedule, { mode: "at", localAt: "2026-12-20T18:30" }); assert.equal(t[1].approve, false);
  assert.equal(t[0].media, undefined);
});
test("a missing custom panel falls back to empty content instead of crashing", async () => {
  const t = await buildTargets({ chosen: ["facebook"], sharedMode: false, shared: {}, custom: {}, plans: {}, readBase64: read });
  assert.equal(t[0].caption, ""); assert.deepEqual(t[0].schedule, { mode: "slot" }); assert.equal(t[0].approve, true);
});

test("a library image is sent by id (no upload) and works with different content per platform", async () => {
  const shared = { caption: "Same", hashtags: "", file: file("ignored.png"), assetId: "asset-1", altText: "" };
  const t = await buildTargets({ chosen: ["facebook", "instagram"], sharedMode: true, shared, custom: {}, plans, readBase64: read });
  assert.deepEqual(t.map((x) => x.media), [{ assetId: "asset-1" }, { assetId: "asset-1" }]);
  const custom = { facebook: { caption: "B", hashtags: "", file: null, assetId: "poster-9" }, instagram: { caption: "A", hashtags: "", file: file("reel.png"), assetId: "" } };
  const c = await buildTargets({ chosen: ["facebook", "instagram"], sharedMode: false, shared: {}, custom, plans, readBase64: read });
  assert.deepEqual(c[0].media, { assetId: "poster-9" });
  assert.equal(c[1].media.upload.data, "b64:reel.png");
});
