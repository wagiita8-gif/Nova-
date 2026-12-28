import { randomBytes } from "node:crypto";

const GRAPH = "https://graph.facebook.com";
const GOOGLE = "https://oauth2.googleapis.com";
const YOUTUBE = "https://www.googleapis.com/youtube/v3";

function required(env, name) {
  const value = env[name];
  if (!value) throw Object.assign(new Error(name + " is not configured on the NOVA backend."), { statusCode: 503 });
  return value;
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const message = data.error?.message || data.error_description || "Social platform authorization failed (" + response.status + ").";
    throw Object.assign(new Error(message), { statusCode: 502 });
  }
  return data;
}

export function createMemberSocial({ connections, env = process.env }) {
  const graphVersion = env.FB_API_VERSION || "v27.0";
  const metaRedirect = () => required(env, "META_MEMBER_REDIRECT_URI");
  const googleRedirect = () => required(env, "YOUTUBE_MEMBER_REDIRECT_URI");

  async function beginMeta(userId, platform, browserVerifier) {
    if (!["facebook", "instagram"].includes(platform)) throw Object.assign(new Error("Unsupported Meta platform."), { statusCode: 400 });
    const state = platform + "." + cryptoState();
    await connections.beginState(userId, platform, state, browserVerifier);
    const scopes = platform === "facebook"
      ? ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]
      : ["pages_show_list", "pages_read_engagement", "instagram_basic", "instagram_content_publish"];
    const url = new URL("https://www.facebook.com/" + graphVersion + "/dialog/oauth");
    url.search = new URLSearchParams({
      client_id: required(env, "META_APP_ID"),
      redirect_uri: metaRedirect(),
      response_type: "code",
      state,
      scope: scopes.join(","),
    }).toString();
    return { url: url.toString() };
  }

  async function completeMeta({ code, state, browserVerifier }, platform, userId) {
    const confirmedUserId = await connections.consumeState(platform, state, userId, browserVerifier);
    if (!confirmedUserId) return null;
    if (!code) throw Object.assign(new Error("Meta did not return an authorization code."), { statusCode: 400 });
    const tokenUrl = new URL(GRAPH + "/" + graphVersion + "/oauth/access_token");
    tokenUrl.search = new URLSearchParams({
      client_id: required(env, "META_APP_ID"),
      client_secret: required(env, "META_APP_SECRET"),
      redirect_uri: metaRedirect(),
      code,
    }).toString();
    const shortToken = await jsonRequest(tokenUrl);
    let accessToken = shortToken.access_token;
    let expiresIn = Number(shortToken.expires_in || 0);
    try {
      const exchangeUrl = new URL(GRAPH + "/" + graphVersion + "/oauth/access_token");
      exchangeUrl.search = new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: required(env, "META_APP_ID"),
        client_secret: required(env, "META_APP_SECRET"),
        fb_exchange_token: accessToken,
      }).toString();
      const longToken = await jsonRequest(exchangeUrl);
      if (longToken.access_token) accessToken = longToken.access_token;
      if (longToken.expires_in) expiresIn = Number(longToken.expires_in);
    } catch { /* short-lived token remains usable; the dashboard shows its expiry */ }

    const accountsUrl = new URL(GRAPH + "/" + graphVersion + "/me/accounts");
    accountsUrl.search = new URLSearchParams({
      fields: "id,name,access_token,tasks,instagram_business_account{id,username}",
      limit: "100",
      access_token: accessToken,
    }).toString();
    const pages = await jsonRequest(accountsUrl);
    const candidates = (pages.data || []).filter((page) => page.id && page.access_token && (!Array.isArray(page.tasks) || page.tasks.some((task) => ["CREATE_CONTENT", "MANAGE"].includes(task))));
    const selected = platform === "facebook"
      ? candidates[0]
      : candidates.find((page) => page.instagram_business_account?.id);
    if (!selected) {
      const note = platform === "instagram"
        ? "No linked Instagram professional account was found. Link an Instagram Business or Creator account to a Facebook Page, then connect again."
        : "No Facebook Page you can manage was returned by Meta. Check the Page role and grant Page access.";
      throw Object.assign(new Error(note), { statusCode: 409 });
    }
    const metadata = platform === "facebook"
      ? { pageId: selected.id, pageName: selected.name || "Facebook Page", tokenExpiresAt: expiresIn ? Date.now() + expiresIn * 1000 : null }
      : { pageId: selected.id, pageName: selected.name || "Facebook Page", instagramAccountId: selected.instagram_business_account.id, username: selected.instagram_business_account.username || null, tokenExpiresAt: expiresIn ? Date.now() + expiresIn * 1000 : null };
    await connections.saveTokens(userId, platform, {
      accessToken: selected.access_token,
      userAccessToken: accessToken,
      pageId: selected.id,
      ...(platform === "instagram" ? { instagramAccountId: selected.instagram_business_account.id } : {}),
      tokenExpiresAt: expiresIn ? Date.now() + expiresIn * 1000 : null,
    }, metadata);
    return { userId, platform, connected: true, metadata };
  }

  async function beginYouTube(userId, browserVerifier) {
    const state = "youtube." + cryptoState();
    await connections.beginState(userId, "youtube", state, browserVerifier);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: required(env, "YOUTUBE_CLIENT_ID"),
      redirect_uri: googleRedirect(),
      response_type: "code",
      scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    }).toString();
    return { url: url.toString() };
  }

  async function completeYouTube({ code, state, browserVerifier }, userId) {
    const confirmedUserId = await connections.consumeState("youtube", state, userId, browserVerifier);
    if (!confirmedUserId) return null;
    if (!code) throw Object.assign(new Error("Google did not return an authorization code."), { statusCode: 400 });
    const form = new URLSearchParams({
      code,
      client_id: required(env, "YOUTUBE_CLIENT_ID"),
      client_secret: required(env, "YOUTUBE_CLIENT_SECRET"),
      redirect_uri: googleRedirect(),
      grant_type: "authorization_code",
    });
    const tokens = await jsonRequest(GOOGLE + "/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
    if (!tokens.access_token) throw new Error("Google returned an incomplete YouTube token response.");
    const channelData = await jsonRequest(YOUTUBE + "/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + tokens.access_token } });
    const channel = channelData.items?.[0];
    if (!channel?.id) throw Object.assign(new Error("No YouTube channel was found for this Google account."), { statusCode: 409 });
    const metadata = { channelId: channel.id, channelTitle: channel.snippet?.title || "YouTube channel", thumbnail: channel.snippet?.thumbnails?.default?.url || null, scopes: tokens.scope || "" };
    await connections.saveTokens(userId, "youtube", {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || (await connections.getTokens(userId, "youtube"))?.refreshToken || null,
      expiresAt: Date.now() + Number(tokens.expires_in || 0) * 1000,
      scope: tokens.scope || "",
    }, metadata);
    return { userId, platform: "youtube", connected: true, metadata };
  }

  return { beginMeta, completeMeta, beginYouTube, completeYouTube };
}

function cryptoState() {
  return randomBytes(32).toString("hex");
}
