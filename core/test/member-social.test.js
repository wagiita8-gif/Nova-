import test from "node:test";
import assert from "node:assert/strict";
import { createMemberSocial } from "../src/member-social.js";

function connections() {
  const states = [];
  return {
    states,
    async beginState(userId, platform, state, browserVerifier) { states.push({ userId, platform, state, browserVerifier }); },
    async consumeState(platform, state, userId, browserVerifier) {
      const row = states.find((item) => item.platform === platform && item.state === state && item.userId === userId && item.browserVerifier === browserVerifier && !item.used);
      if (!row) return null;
      row.used = true;
      return row.userId;
    },
    async saveTokens() {},
    async getTokens() { return null; },
  };
}

const env = {
  META_APP_ID: "meta-app-id",
  META_APP_SECRET: "meta-app-secret",
  META_MEMBER_REDIRECT_URI: "https://nova.example/api/member/platforms/meta/callback",
  YOUTUBE_CLIENT_ID: "google-client-id",
  YOUTUBE_CLIENT_SECRET: "google-client-secret",
  YOUTUBE_MEMBER_REDIRECT_URI: "https://nova.example/api/member/platforms/youtube/callback",
};

test("Meta OAuth states are member-bound and request platform-specific scopes", async () => {
  const store = connections();
  const social = createMemberSocial({ connections: store, env });
  const verifierA = "member-a-browser-verifier-longer-than-32-characters";
  const verifierB = "member-b-browser-verifier-longer-than-32-characters";
  const fb = new URL((await social.beginMeta("member-a", "facebook", verifierA)).url);
  assert.equal(fb.searchParams.get("client_id"), env.META_APP_ID);
  assert.ok(fb.searchParams.get("scope").includes("pages_manage_posts"));
  assert.equal(store.states[0].userId, "member-a");
  assert.ok(store.states[0].state.startsWith("facebook."));

  const ig = new URL((await social.beginMeta("member-b", "instagram", verifierB)).url);
  assert.ok(ig.searchParams.get("scope").includes("instagram_content_publish"));
  assert.equal(store.states[1].userId, "member-b");
  assert.ok(store.states[1].state.startsWith("instagram."));
});

test("YouTube OAuth requests upload access and a refresh token", async () => {
  const store = connections();
  const social = createMemberSocial({ connections: store, env });
  const url = new URL((await social.beginYouTube("member-y", "member-y-browser-verifier-longer-than-32-characters")).url);
  assert.equal(url.searchParams.get("client_id"), env.YOUTUBE_CLIENT_ID);
  assert.ok(url.searchParams.get("scope").includes("youtube.upload"));
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(store.states[0].platform, "youtube");
  assert.equal(store.states[0].userId, "member-y");
  assert.ok(store.states[0].state.startsWith("youtube."));
});

test("Meta OAuth state is one-time and cannot be consumed for a different platform", async () => {
  const store = connections();
  const social = createMemberSocial({ connections: store, env });
  const verifier = "member-a-browser-verifier-longer-than-32-characters";
  await social.beginMeta("member-a", "facebook", verifier);
  const state = store.states[0].state;
  assert.equal(await store.consumeState("instagram", state, "member-a", verifier), null);
  assert.equal(await store.consumeState("facebook", state, "member-b", verifier), null);
  assert.equal(await store.consumeState("facebook", state, "member-a", "wrong-browser-verifier-longer-than-32-characters"), null);
  assert.equal(await store.consumeState("facebook", state, "member-a", verifier), "member-a");
  assert.equal(await store.consumeState("facebook", state, "member-a", verifier), null);
});
