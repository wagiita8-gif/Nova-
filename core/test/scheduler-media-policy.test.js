import test from "node:test";
import assert from "node:assert/strict";
import { shouldUseSlideshowFallback } from "../src/scheduler.js";

test("Instagram Reels and TikTok posts never fall back to still-image slideshow assembly", () => {
  assert.equal(shouldUseSlideshowFallback("instagram"), false);
  assert.equal(shouldUseSlideshowFallback("tiktok"), false);
});

test("Facebook may use the image-sequence video fallback", () => {
  assert.equal(shouldUseSlideshowFallback("facebook"), true);
});
