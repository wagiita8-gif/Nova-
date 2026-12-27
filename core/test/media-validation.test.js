import test from "node:test";
import assert from "node:assert/strict";
import { checkImage, instagramTargetSize, MAX_MEDIA_BYTES } from "../src/media-validation.js";

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(20)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20)]);

test("accepts real PNG/JPEG signatures, rejects mismatches, bad types and oversize files", () => {
  assert.equal(checkImage("image/png", PNG), null);
  assert.equal(checkImage("image/jpeg", JPG), null);
  assert.match(checkImage("image/png", JPG), /does not match/);
  assert.match(checkImage("image/gif", PNG), /Unsupported/);
  assert.match(checkImage("image/png", Buffer.alloc(0)), /required/);
  assert.match(checkImage("image/png", Buffer.concat([PNG, Buffer.alloc(MAX_MEDIA_BYTES)])), /8 MB/);
});
test("Instagram sizing keeps the original shape inside 4:5 to 1.91:1 (no needless white bars)", () => {
  assert.deepEqual(instagramTargetSize(1080, 1080), { width: 1080, height: 1080 });
  assert.deepEqual(instagramTargetSize(2000, 2500), { width: 1080, height: 1350 }); // 4:5 portrait
  assert.deepEqual(instagramTargetSize(1500, 1000), { width: 1080, height: 720 });
  assert.deepEqual(instagramTargetSize(800, 800), { width: 800, height: 800 }); // never upscales
});
test("Instagram sizing pads only as far as needed when the shape is outside the accepted range", () => {
  assert.deepEqual(instagramTargetSize(1000, 2000), { width: 1080, height: 1350 }); // too tall -> 4:5 canvas
  assert.deepEqual(instagramTargetSize(3000, 1000), { width: 1080, height: 565 }); // too wide -> 1.91:1 canvas
  assert.deepEqual(instagramTargetSize(0, 0), { width: 1080, height: 1080 });
});


import { checkVideo, MAX_VIDEO_BYTES } from "../src/video-validation.js";

test("video validation accepts MP4/MOV ftyp containers and rejects wrong type, signature and oversize files", () => {
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftyp"), Buffer.from("isom"), Buffer.alloc(16)]);
  assert.equal(checkVideo("video/mp4", mp4), null);
  assert.equal(checkVideo("video/quicktime", mp4), null);
  assert.match(checkVideo("video/webm", mp4), /MP4 or MOV/);
  assert.match(checkVideo("video/mp4", Buffer.from("not a video")), /does not appear/);
  assert.match(checkVideo("video/mp4", Buffer.alloc(MAX_VIDEO_BYTES + 1)), /50 MB/);
});
