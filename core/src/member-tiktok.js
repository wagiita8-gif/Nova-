import { randomBytes } from "node:crypto";

const API = "https://open.tiktokapis.com";

function required(name) {
  const value = process.env[name];
  if (!value) throw Object.assign(new Error(name + " is not configured on the NOVA backend."), { statusCode: 503 });
  return value;
}

function redirectUri() {
  const value = required("TIKTOK_REDIRECT_URI");
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") throw new Error("TIKTOK_REDIRECT_URI must be an HTTPS URL.");
  return parsed.toString();
}

async function oauthToken(fields) {
  const response = await fetch(API + "/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({ client_key: required("TIKTOK_CLIENT_KEY"), client_secret: required("TIKTOK_CLIENT_SECRET"), ...fields }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw Object.assign(new Error(data.error_description || data.error || "TikTok OAuth failed (" + response.status + ")"), { statusCode: 502 });
  return data;
}

export function createMemberTikTok({ connections }) {
  async function begin(userId) {
    const state = randomBytes(32).toString("hex");
    await connections.beginState(userId, "tiktok", state);
    const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
    url.search = new URLSearchParams({
      client_key: required("TIKTOK_CLIENT_KEY"),
      response_type: "code",
      scope: "user.info.basic,video.publish,video.upload",
      redirect_uri: redirectUri(),
      state,
    }).toString();
    return { url: url.toString() };
  }

  async function complete({ code, state }) {
    const userId = await connections.consumeState("tiktok", state);
    if (!userId) return null;
    if (!code) throw Object.assign(new Error("TikTok did not return an authorization code."), { statusCode: 400 });
    const tokens = await oauthToken({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
    if (!tokens.access_token || !tokens.refresh_token || !tokens.open_id) throw new Error("TikTok returned an incomplete token response.");
    const response = await fetch(API + "/v2/user/info/?fields=open_id,display_name,avatar_url", {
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
    const refreshed = await oauthToken({ grant_type: "refresh_token", refresh_token: tokens.refreshToken });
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

  return { begin, complete, status, accessToken };
}
