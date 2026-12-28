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


test("member TikTok OAuth exchanges the code and reads the profile using injected fetch and environment", async () => {
  const saved = [];
  const state = "tiktok." + "a".repeat(64);
  const verifier = "browser-verifier-value-that-is-at-least-32-characters";
  const connections = {
    async beginState(userId, platform, actualState, actualVerifier) {
      assert.equal(userId, "member-oauth");
      assert.equal(platform, "tiktok");
      assert.equal(actualState, state);
      assert.equal(actualVerifier, verifier);
    },
    async consumeState(platform, actualState, userId, actualVerifier) {
      return platform === "tiktok" && actualState === state && userId === "member-oauth" && actualVerifier === verifier ? userId : null;
    },
    async saveTokens(userId, platform, tokens, metadata) { saved.push({ userId, platform, tokens, metadata }); },
  };
  const env = {
    TIKTOK_CLIENT_KEY: "test-client-key",
    TIKTOK_CLIENT_SECRET: "test-client-secret",
    TIKTOK_REDIRECT_URI: "https://nova.example/api/platforms/tiktok/callback",
  };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/v2/oauth/token/")) {
      assert.equal(options.body.get("client_key"), env.TIKTOK_CLIENT_KEY);
      assert.equal(options.body.get("client_secret"), env.TIKTOK_CLIENT_SECRET);
      assert.equal(options.body.get("code"), "provider-code");
      return { ok: true, async json() { return { access_token: "access", refresh_token: "refresh", open_id: "open-1", expires_in: 3600, refresh_expires_in: 86400, scope: "user.info.basic,video.upload" }; } };
    }
    if (String(url).includes("/v2/user/info/")) {
      assert.equal(options.headers.Authorization, "Bearer access");
      return { ok: true, async json() { return { error: { code: "ok" }, data: { user: { display_name: "Creator" } } }; } };
    }
    throw new Error("Unexpected TikTok request: " + url);
  };
  const service = createMemberTikTok({ connections, fetchImpl, env });
  const result = await service.complete({ code: "provider-code", state, browserVerifier: verifier }, "member-oauth");

  assert.equal(result.connected, true);
  assert.equal(result.metadata.displayName, "Creator");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].userId, "member-oauth");
  assert.equal(saved[0].tokens.accessToken, "access");
  assert.equal(saved[0].tokens.refreshToken, "refresh");
  assert.equal(calls.length, 2);
});
