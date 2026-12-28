import { randomBytes } from "node:crypto";
import { getVideoMedia } from "./media.js";

const API = "https://open.tiktokapis.com";

function required(env, name) {
  const value = env[name];
  if (!value) throw Object.assign(new Error(name + " is not configured on the NOVA backend."), { statusCode: 503 });
  return value;
}

function redirectUri(env) {
  const value = required(env, "TIKTOK_REDIRECT_URI");
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") throw new Error("TIKTOK_REDIRECT_URI must be an HTTPS URL.");
  return parsed.toString();
}

async function oauthToken(fields, fetchImpl, env) {
  const response = await fetchImpl(API + "/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({ client_key: required(env, "TIKTOK_CLIENT_KEY"), client_secret: required(env, "TIKTOK_CLIENT_SECRET"), ...fields }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw Object.assign(new Error(data.error_description || data.error || "TikTok OAuth failed (" + response.status + ")"), { statusCode: 502 });
  return data;
}

export function createMemberTikTok({ connections, fetchImpl = fetch, getVideoMediaFn = getVideoMedia, env = process.env }) {
  async function begin(userId, browserVerifier) {
    const state = "tiktok." + randomBytes(32).toString("hex");
    await connections.beginState(userId, "tiktok", state, browserVerifier);
    const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
    url.search = new URLSearchParams({
      client_key: required(env, "TIKTOK_CLIENT_KEY"),
      response_type: "code",
      scope: "user.info.basic,video.upload",
      redirect_uri: redirectUri(env),
      state,
    }).toString();
    return { url: url.toString() };
  }

  async function complete({ code, state, browserVerifier }, userId) {
    const confirmedUserId = await connections.consumeState("tiktok", state, userId, browserVerifier);
    if (!confirmedUserId) return null;
    if (!code) throw Object.assign(new Error("TikTok did not return an authorization code."), { statusCode: 400 });
    const tokens = await oauthToken({ code, grant_type: "authorization_code", redirect_uri: redirectUri(env) }, fetchImpl, env);
    if (!tokens.access_token || !tokens.refresh_token || !tokens.open_id) throw new Error("TikTok returned an incomplete token response.");
    const response = await fetchImpl(API + "/v2/user/info/?fields=open_id,display_name,avatar_url", {
      headers: { Authorization: "Bearer " + tokens.access_token },
      signal: AbortSignal.timeout(15000),
    });
    const profile = await response.json().catch(() => ({}));
    if (!response.ok || profile.error?.code !== "ok") throw new Error(profile.error?.message || "Could not read the authorized TikTok profile.");
    const user = profile.data?.user || {};
    const now = Date.now();
    const tokenPayload = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      openId: tokens.open_id,
      scope: tokens.scope || "",
      accessExpiresAt: now + Number(tokens.expires_in || 0) * 1000,
      refreshExpiresAt: now + Number(tokens.refresh_expires_in || 0) * 1000,
    };
    const metadata = {
      displayName: user.display_name || null,
      avatarUrl: user.avatar_url || null,
      openId: tokens.open_id,
      scopes: String(tokens.scope || "").split(",").filter(Boolean),
      accessExpiresAt: tokenPayload.accessExpiresAt,
      refreshExpiresAt: tokenPayload.refreshExpiresAt,
    };
    await connections.saveTokens(userId, "tiktok", tokenPayload, metadata);
    return { userId, connected: true, metadata };
  }

  async function status(userId) {
    const tokens = await connections.getTokens(userId, "tiktok");
    if (!tokens) return { connected: false };
    const entries = await connections.list(userId);
    return entries.find((entry) => entry.platform === "tiktok") || { connected: true, platform: "tiktok" };
  }

  async function accessToken(userId) {
    const tokens = await connections.getTokens(userId, "tiktok");
    if (!tokens) throw Object.assign(new Error("Connect your TikTok account first."), { statusCode: 409 });
    if (tokens.accessExpiresAt > Date.now() + 5 * 60 * 1000) return tokens.accessToken;
    if (tokens.refreshExpiresAt <= Date.now()) throw Object.assign(new Error("TikTok authorization expired. Reconnect your account."), { statusCode: 401 });
    const refreshed = await oauthToken({ grant_type: "refresh_token", refresh_token: tokens.refreshToken }, fetchImpl, env);
    if (!refreshed.access_token || !refreshed.refresh_token) throw new Error("TikTok did not return replacement access and refresh tokens.");
    const next = {
      ...tokens,
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token,
      accessExpiresAt: Date.now() + Number(refreshed.expires_in || 0) * 1000,
      refreshExpiresAt: Date.now() + Number(refreshed.refresh_expires_in || 0) * 1000,
    };
    const old = await status(userId);
    await connections.saveTokens(userId, "tiktok", next, {
      ...(old.metadata || {}),
      accessExpiresAt: next.accessExpiresAt,
      refreshExpiresAt: next.refreshExpiresAt,
    });
    return next.accessToken;
  }

  async function publishVideo(userId, item, options = {}) {
    if (options.consent !== true) throw Object.assign(new Error("Confirm this exact video and caption before uploading it to TikTok."), { statusCode: 400 });
    if (!item?.id || !item.approved || !item.payload?.platforms?.includes("tiktok")) throw Object.assign(new Error("Approve a TikTok draft in your workspace before uploading."), { statusCode: 400 });
    const media = await getVideoMediaFn(item.id);
    if (!media?.data?.length) throw Object.assign(new Error("Attach an MP4 or MOV video to this draft first."), { statusCode: 400 });
    if (media.data.length > 64 * 1024 * 1024) throw Object.assign(new Error("This video exceeds TikTok's single-chunk upload limit of 64 MB."), { statusCode: 400 });
    const token = await accessToken(userId);
    const initResponse = await fetchImpl(API + "/v2/post/publish/inbox/video/init/", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ source_info: { source: "FILE_UPLOAD", video_size: media.data.length, chunk_size: media.data.length, total_chunk_count: 1 } }),
      signal: AbortSignal.timeout(30000),
    });
    const initData = await initResponse.json().catch(() => ({}));
    if (!initResponse.ok || initData.error?.code !== "ok" || !initData.data?.publish_id || !initData.data?.upload_url) {
      throw Object.assign(new Error(initData.error?.message || "TikTok did not initialize the draft upload."), { statusCode: 502 });
    }
    let upload;
    try {
      upload = await fetchImpl(initData.data.upload_url, {
        method: "PUT",
        headers: { "Content-Type": media.mimeType || "video/mp4", "Content-Length": String(media.data.length), "Content-Range": "bytes 0-" + (media.data.length - 1) + "/" + media.data.length },
        body: media.data, signal: AbortSignal.timeout(120000),
      });
    } catch {
      return { ok: false, uncertain: true, publishId: initData.data.publish_id, status: "UNKNOWN", note: "The TikTok upload connection was interrupted. Check your TikTok inbox before retrying." };
    }
    if (!upload.ok) return { ok: false, uncertain: true, publishId: initData.data.publish_id, status: "UNKNOWN", note: "TikTok returned an upload error. Check your TikTok inbox before retrying." };
    let result;
    try {
      result = await checkPublishStatus(userId, initData.data.publish_id);
    } catch {
      // The video PUT already succeeded. A status API/network failure must not mark
      // this as a failed upload or invite the member to send the same video twice.
      return { ok: false, uncertain: true, publishId: initData.data.publish_id, status: "UNKNOWN", note: "TikTok received the video upload, but NOVA could not confirm its status. Check the TikTok inbox or use Check TikTok status before trying again." };
    }
    if (result.status === "SEND_TO_USER_INBOX") {
      return { ok: true, publishId: initData.data.publish_id, status: result.status, note: "Video uploaded to your TikTok inbox as a draft. Open TikTok, review it, then finish and publish it there." };
    }
    return result;
  }

  async function checkPublishStatus(userId, publishId) {
    if (typeof publishId !== "string" || !publishId || publishId.length > 200) throw Object.assign(new Error("A valid TikTok publish ID is required."), { statusCode: 400 });
    const token = await accessToken(userId);
    const response = await fetchImpl(API + "/v2/post/publish/status/fetch/", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ publish_id: publishId }), signal: AbortSignal.timeout(20000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error?.code !== "ok") throw Object.assign(new Error(data.error?.message || "TikTok status check failed."), { statusCode: 502 });
    const status = data.data?.status || "PROCESSING";
    if (status === "SEND_TO_USER_INBOX") return { ok: true, publishId, status, note: "TikTok received your video draft. Open the TikTok inbox notification to review and publish it." };
    if (status === "PUBLISH_COMPLETE") return { ok: true, publishId, status, note: "The TikTok draft has now been published from TikTok." };
    if (status === "FAILED") return { ok: false, permanent: true, publishId, status, note: data.data?.fail_reason || "TikTok could not publish this video." };
    return { ok: false, uncertain: true, publishId, status, note: "TikTok is still processing this video. Do not upload it again yet." };
  }

  return { begin, complete, status, accessToken, publishVideo, checkPublishStatus };
}
