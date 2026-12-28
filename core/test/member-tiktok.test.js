import test from "node:test";
import assert from "node:assert/strict";
import { createMemberTikTok } from "../src/member-tiktok.js";

test("a successful TikTok video upload stays uncertain when status lookup fails", async () => {
  const calls = [];
  const now = Date.now();
  const connections = {
    async getTokens(userId, platform) {
      assert.equal(userId, "member-a");
      assert.equal(platform, "tiktok");
      return { accessToken: "valid-access-token", refreshToken: "refresh-token", accessExpiresAt: now + 60 * 60_000, refreshExpiresAt: now + 24 * 60 * 60_000 };
    },
    async list() { return [{ platform: "tiktok", connected: true, metadata: {} }]; },
    async saveTokens() { throw new Error("A valid token should not need refreshing."); },
  };
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET" });
    if (String(url).includes("/video/init/")) {
      return { ok: true, async json() { return { error: { code: "ok" }, data: { publish_id: "publish-123", upload_url: "https://upload.example/video" } }; } };
    }
    if (String(url) === "https://upload.example/video") return { ok: true };
    if (String(url).includes("/status/fetch/")) {
      return { ok: false, async json() { return { error: { code: "internal_error", message: "Temporary status outage" } }; } };
    }
    throw new Error("Unexpected TikTok request: " + url);
  };
  const service = createMemberTikTok({
    connections,
    fetchImpl,
    getVideoMediaFn: async (itemId) => {
      assert.equal(itemId, "draft-123");
      return { data: Buffer.from("video"), mimeType: "video/mp4" };
    },
  });
  const result = await service.publishVideo("member-a", {
    id: "draft-123",
    approved: true,
    payload: { platforms: ["tiktok"] },
  }, { consent: true });

  assert.equal(result.uncertain, true);
  assert.equal(result.publishId, "publish-123");
  assert.equal(result.status, "UNKNOWN");
  assert.match(result.note, /Check the TikTok inbox/);
  assert.equal(calls.length, 3);
});
