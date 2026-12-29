import test from "node:test";
import assert from "node:assert/strict";
import { shouldUseSlideshowFallback } from "../src/scheduler.js";

test("Instagram autonomous Reels never fall back to still-image slideshow assembly", () => {
  assert.equal(shouldUseSlideshowFallback("instagram"), false);
});

test("platforms that accept image-sequence videos may use the slideshow fallback", () => {
  assert.equal(shouldUseSlideshowFallback("facebook"), true);
  assert.equal(shouldUseSlideshowFallback("tiktok"), true);
});
