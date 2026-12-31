import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { load, save } from "../store.js";
import { getTikTokVideoUrl } from "../media.js";

const API = "https://open.tiktokapis.com";
const environment = () => process.env.TIKTOK_ENVIRONMENT === "sandbox" ? "sandbox" : "production";
const stateKey = () => environment() === "sandbox" ? "tiktok_sandbox_oauth_state" : "tiktok_oauth_state";
const connectionKey = () => environment() === "sandbox" ? "tiktok_sandbox_connection" : "tiktok_connection";
let connectedCache = false;

export function isTikTokConnected() { return connectedCache; }
export async function initializeTikTokConnection() { return getTikTokConnection(); }

function required(name) {
  const envName = environment() === "sandbox" && name.startsWith("TIKTOK_CLIENT_")
    ? name.replace("TIKTOK_CLIENT_", "TIKTOK_SANDBOX_CLIENT_")
    : name;
  const value = process.env[envName];
  if (!value) throw new Error(`${envName} is not configured on the NOVA backend.`);
  return value;
}

function encryptionKey() {
  const raw = required("TIKTOK_TOKEN_ENCRYPTION_KEY");
  let key;
  try { key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64"); }
  catch { throw new Error("TIKTOK_TOKEN_ENCRYPTION_KEY must be a 32-byte base64 or 64-character hex key."); }
  if (key.length !== 32) throw new Error("TIKTOK_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

function seal(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), data: encrypted.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

function unseal(value) {
  if (!value?.iv || !value?.data || !value?.tag) throw new Error("TikTok connection data is invalid. Reconnect TikTok.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(value.iv, "base64"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]).toString("utf8"));
}

function redirectUri() {
  const value = environment() === "sandbox"
    ? (process.env.TIKTOK_SANDBOX_REDIRECT_URI || required("TIKTOK_REDIRECT_URI"))
    : required("TIKTOK_REDIRECT_URI");
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") throw new Error("TIKTOK_REDIRECT_URI must be an HTTPS URL.");
  return parsed.toString();
}

async function apiJson(path, accessToken, body) {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(45000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || (data.error?.code && data.error.code !== "ok")) {
    const code = data.error?.code || null;
    const message = data.error?.message || data.error_description || `TikTok API request failed (${response.status})`;
    const error = new Error(code && code !== "ok" ? `TikTok API error [${code}]: ${message}` : message);
    error.statusCode = response.status >= 400 && response.status < 500 ? 400 : 502;
    error.tiktokCode = code || data.error || null;
    throw error;
  }
  return data.data || {};
}

async function oauthToken(fields) {
  const response = await fetch(`${API}/v2/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({
      client_key: required("TIKTOK_CLIENT_KEY"),
      client_secret: required("TIKTOK_CLIENT_SECRET"),
      ...fields
    }),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error_description || data.error || `TikTok OAuth failed (${response.status})`);
  return data;
}

async function saveTokens(tokens, profile = {}) {
  const now = Date.now();
  const payload = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    openId: tokens.open_id,
    scope: tokens.scope || "",
    accessExpiresAt: now + Number(tokens.expires_in || 0) * 1000,
    refreshExpiresAt: now + Number(tokens.refresh_expires_in || 0) * 1000,
    displayName: profile.display_name || profile.displayName || null,
    avatarUrl: profile.avatar_url || profile.avatarUrl || null
  };
  await save(connectionKey(), { encrypted: seal(payload), connectedAt: now });
  connectedCache = true;
  return publicConnection(payload);
}

function publicConnection(payload) {
  return {
    connected: true,
    openId: payload.openId,
    displayName: payload.displayName,
    avatarUrl: payload.avatarUrl,
    scopes: String(payload.scope || "").split(",").filter(Boolean),
    environment: environment(),
    accessExpiresAt: payload.accessExpiresAt,
    refreshExpiresAt: payload.refreshExpiresAt
  };
}

async function readConnection() {
  const stored = await load(connectionKey(), null);
  if (!stored?.encrypted) return null;
  return { stored, tokens: unseal(stored.encrypted) };
}

export async function beginTikTokOAuth() {
  const clientKey = required("TIKTOK_CLIENT_KEY");
  const redirect = redirectUri();
  const state = randomBytes(32).toString("hex");
  await save(stateKey(), { state, expiresAt: Date.now() + 10 * 60 * 1000 });
  const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
  url.search = new URLSearchParams({
    client_key: clientKey,
    response_type: "code",
    scope: "user.info.basic,video.publish,video.upload",
    redirect_uri: redirect,
    state
  }).toString();
  return { url: url.toString() };
}

export async function completeTikTokOAuth({ code, state }) {
  const saved = await load(stateKey(), null);
  await save(stateKey(), null);
  if (!saved?.state || !state || saved.expiresAt < Date.now() || saved.state !== state) {
    throw new Error("TikTok authorization state is invalid or expired. Start the connection again.");
  }
  if (!code) throw new Error("TikTok did not return an authorization code.");
  const tokens = await oauthToken({
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri()
  });
  if (!tokens.access_token || !tokens.refresh_token || !tokens.open_id) throw new Error("TikTok returned an incomplete token response.");
  const profileResponse = await fetch(`${API}/v2/user/info/?fields=open_id,display_name,avatar_url`, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(15000)
  });
  const profileJson = await profileResponse.json().catch(() => ({}));
  if (!profileResponse.ok || profileJson.error?.code !== "ok") throw new Error(profileJson.error?.message || "Could not read the authorized TikTok profile.");
  const profile = profileJson.data?.user || {};
  return saveTokens(tokens, profile);
}

export async function getTikTokConnection() {
  const connection = await readConnection();
  connectedCache = !!connection;
  return connection ? publicConnection(connection.tokens) : { connected: false };
}

export async function getTikTokAccessToken() {
  const connection = await readConnection();
  if (!connection) throw Object.assign(new Error("Connect a TikTok account to NOVA first."), { statusCode: 409 });
  let tokens = connection.tokens;
  if (tokens.accessExpiresAt > Date.now() + 5 * 60 * 1000) return tokens.accessToken;
  if (tokens.refreshExpiresAt <= Date.now()) throw Object.assign(new Error("TikTok authorization expired. Reconnect the account."), { statusCode: 401 });
  const refreshed = await oauthToken({ grant_type: "refresh_token", refresh_token: tokens.refreshToken });
  if (!refreshed.access_token || !refreshed.refresh_token) throw new Error("TikTok did not return replacement access and refresh tokens.");
  const updated = {
    ...tokens,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token,
    accessExpiresAt: Date.now() + Number(refreshed.expires_in || 0) * 1000,
    refreshExpiresAt: Date.now() + Number(refreshed.refresh_expires_in || 0) * 1000
  };
  await save(connectionKey(), { ...connection.stored, encrypted: seal(updated) });
  return updated.accessToken;
}

export async function queryTikTokCreatorInfo() {
  const token = await getTikTokAccessToken();
  return apiJson("/v2/post/publish/creator_info/query/", token, {});
}

export async function publishTikTokVideo(item, options = {}) {
  if (options.consent !== true) throw Object.assign(new Error("Explicit confirmation is required before sending this video to TikTok."), { statusCode: 400 });
  if (!item?.id) throw Object.assign(new Error("A valid NOVA queue item is required."), { statusCode: 400 });
  const connection = await readConnection();
  if (!connection) throw Object.assign(new Error("Connect a TikTok account to NOVA first."), { statusCode: 409 });
  const scopes = String(connection.tokens.scope || "").split(",").filter(Boolean);
  if (!scopes.includes("video.publish")) {
    throw Object.assign(new Error("The connected TikTok account has not granted video.publish. Reconnect TikTok and approve Direct Post permission before publishing."), { statusCode: 403, tiktokCode: "scope_not_authorized" });
  }
  const videoUrl = await getTikTokVideoUrl(item.id);
  if (!videoUrl) throw Object.assign(new Error("This queue item has no attached video."), { statusCode: 400 });
  const token = await getTikTokAccessToken();
  const creator = await apiJson("/v2/post/publish/creator_info/query/", token, {});
  const privacy = String(options.privacyLevel || "");
  if (environment() === "sandbox" && privacy !== "SELF_ONLY") {
    throw Object.assign(new Error("TikTok Sandbox only supports private test posts. Choose SELF_ONLY; public posting is unavailable in Sandbox."), { statusCode: 400 });
  }
  if (!Array.isArray(creator.privacy_level_options) || !creator.privacy_level_options.includes(privacy)) {
    throw Object.assign(new Error("Choose a privacy level currently allowed by the connected TikTok account."), { statusCode: 400 });
  }
  const title = String(options.title || item.caption || item.title || "").slice(0, 2200);
  const init = await apiJson("/v2/post/publish/video/init/", token, {
    post_info: {
      title,
      privacy_level: privacy,
      disable_comment: options.disableComment === true,
      disable_duet: options.disableDuet === true,
      disable_stitch: options.disableStitch === true,
      brand_content_toggle: options.brandContentToggle === true,
      brand_organic_toggle: options.brandOrganicToggle === true
    },
    source_info: {
      source: "PULL_FROM_URL",
      video_url: videoUrl
    }
  });
  if (!init.publish_id) throw new Error("TikTok did not return a publish ID after accepting the video URL.");
  // Persist the accepted publish ID before polling status so a transient status API
  // failure can never cause NOVA to submit the same public post a second time.
  if (typeof options.onAccepted === "function") await options.onAccepted(init.publish_id);
  try {
    const status = await apiJson("/v2/post/publish/status/fetch/", token, { publish_id: init.publish_id });
    return {
      ok: ["PUBLISH_COMPLETE", "PROCESSING_UPLOAD", "PROCESSING_DOWNLOAD"].includes(status.status),
      publishId: init.publish_id,
      status: status.status || "PROCESSING",
      note: status.status === "PUBLISH_COMPLETE" ? "TikTok confirmed the video was published." : "TikTok accepted the video URL. Processing may continue; check the TikTok publish status before retrying.",
      uncertain: status.status !== "PUBLISH_COMPLETE"
    };
  } catch {
    return {
      ok: true,
      publishId: init.publish_id,
      status: "UNKNOWN",
      note: "TikTok accepted the public-post request, but its status could not be checked. NOVA saved the publish ID and will not submit a duplicate.",
      uncertain: true
    };
  }
}
export async function uploadTikTokDraft(item, options = {}) {
  if (options.consent !== true) throw Object.assign(new Error("Explicit confirmation is required before sending this video to the TikTok inbox."), { statusCode: 400 });
  if (!item?.id) throw Object.assign(new Error("A valid NOVA queue item is required."), { statusCode: 400 });
  const connection = await readConnection();
  if (!connection) throw Object.assign(new Error("Connect a TikTok account to NOVA first."), { statusCode: 409 });
  const scopes = String(connection.tokens.scope || "").split(",").filter(Boolean);
  if (!scopes.includes("video.upload")) {
    throw Object.assign(new Error("The connected TikTok account has not granted video.upload. Reconnect TikTok and approve the video upload permission before sending inbox drafts."), { statusCode: 403, tiktokCode: "scope_not_authorized" });
  }
  const videoUrl = await getTikTokVideoUrl(item.id);
  if (!videoUrl) throw Object.assign(new Error("This queue item has no attached video."), { statusCode: 400 });
  const token = await getTikTokAccessToken();
  const init = await apiJson("/v2/post/publish/inbox/video/init/", token, {
    source_info: { source: "PULL_FROM_URL", video_url: videoUrl }
  });
  if (!init.publish_id) throw new Error("TikTok did not return a publish ID for the inbox draft.");
  try {
    const status = await apiJson("/v2/post/publish/status/fetch/", token, { publish_id: init.publish_id });
    return {
      ok: ["SEND_TO_USER_INBOX", "PROCESSING_UPLOAD", "PROCESSING_DOWNLOAD"].includes(status.status),
      publishId: init.publish_id,
      status: status.status || "PROCESSING",
      note: status.status === "SEND_TO_USER_INBOX"
        ? "TikTok sent the draft to your inbox. Open TikTok to add or adjust its caption and finish publishing."
        : "TikTok accepted the draft upload. NOVA will not send it again; check the status before retrying.",
      uncertain: status.status !== "SEND_TO_USER_INBOX"
    };
  } catch (error) {
    return {
      ok: true,
      publishId: init.publish_id,
      status: "UNKNOWN",
      note: "TikTok accepted the draft request, but its status could not be checked. NOVA saved the publish ID and will not send a duplicate.",
      uncertain: true
    };
  }
}

export async function queryTikTokPublishStatus(publishId) {
  if (!publishId || typeof publishId !== "string" || publishId.length > 200) throw Object.assign(new Error("A valid TikTok publish ID is required."), { statusCode: 400 });
  const token = await getTikTokAccessToken();
  return apiJson("/v2/post/publish/status/fetch/", token, { publish_id: publishId });
}
