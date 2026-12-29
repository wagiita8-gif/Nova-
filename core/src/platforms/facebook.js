// Facebook Page publishing adapter. Ordinary personal-profile publishing is not supported here.
import { getMedia, getVideoMedia } from "../media.js";
import { classifyFacebookError } from "./facebook-errors.js";
import { addMetaAppSecretProof } from "./meta-auth.js";

const VERSION = process.env.FB_API_VERSION || "v27.0";
const pageDestinationEnabled = () => process.env.FB_DESTINATION === "page";

async function resolvePageAccessToken() {
  const configuredToken = process.env.FB_PAGE_TOKEN;
  const pageId = process.env.FB_PAGE_ID;
  const headers = { Authorization: `Bearer ${configuredToken}` };
  const timeout = { signal: AbortSignal.timeout(20000) };

  // A Page token identifies the Page at /me. A user token identifies a person;
  // using that token directly on /feed triggers Meta's retired publish_actions error.
  const identityUrl = addMetaAppSecretProof(new URL(`https://graph.facebook.com/${VERSION}/me?fields=id,name`), configuredToken);
  const identityResponse = await fetch(identityUrl, { headers, ...timeout });
  const identity = await identityResponse.json().catch(() => ({}));
  if (!identityResponse.ok) {
    return {
      ok: false,
      note: identity?.error?.message || "Could not validate the configured Facebook token."
    };
  }
  if (String(identity.id) === String(pageId)) {
    return { ok: true, token: configuredToken };
  }

  // If the configured value is a valid user token, exchange it for the
  // specific Page token before publishing. Never send a user token to /feed or /photos.
  const pageUrl = addMetaAppSecretProof(new URL(`https://graph.facebook.com/${VERSION}/${encodeURIComponent(pageId)}?fields=id,name,access_token`), configuredToken);
  const pageResponse = await fetch(pageUrl, { headers, ...timeout });
  const page = await pageResponse.json().catch(() => ({}));
  if (!pageResponse.ok || String(page.id) !== String(pageId) || !page.access_token) {
    return {
      ok: false,
      note: page?.error?.message || "The configured token is not a Page token and could not be exchanged. Set FB_PAGE_TOKEN to the NOVA Media Page access token, issued for this exact FB_PAGE_ID, with pages_manage_posts, pages_read_engagement, pages_read_user_content and pages_manage_engagement."
    };
  }
  return { ok: true, token: page.access_token };
}

export async function getPageAccessToken() {
  const resolved = await resolvePageAccessToken();
  if (!resolved.ok) throw new Error(resolved.note);
  return resolved.token;
}

export default {
  name: "facebook",
  mode: "api",
  unavailableReason: "Facebook Page publishing requires FB_DESTINATION=page, FB_PAGE_ID and FB_PAGE_TOKEN; personal-profile publishing is not supported by this adapter",
  enabled: () => pageDestinationEnabled() && !!(process.env.FB_PAGE_ID && process.env.FB_PAGE_TOKEN),
  async post(item) {
    if (!this.enabled()) return { ok: false, note: this.unavailableReason };

    let resolved;
    try { resolved = await resolvePageAccessToken(); }
    catch (error) { return { ok: false, note: `Could not reach Facebook to validate the token: ${error.message}` }; } // nothing was posted yet, so this is safe to retry
    if (!resolved.ok) return { ok: false, note: resolved.note };

    const message = [item.caption, (item.hashtags || []).map((tag) => tag.startsWith("#") ? tag : `#${tag}`).join(" ")].filter(Boolean).join("\n\n");
    const media = item.media?.type === "video" ? null : await getMedia(item.id);
    const video = item.media?.type === "video" ? await getVideoMedia(item.id) : null;
    if (item.media?.type === "video" && !video) return { ok: false, permanent: true, note: "The queued video file is missing from NOVA storage. Reattach the video before publishing." };
    let res;
    const headers = { Authorization: `Bearer ${resolved.token}` };

    if (video) {
      const form = new FormData();
      form.append("description", message);
      form.append("published", "true");
      form.append("source", new Blob([video.data], { type: video.mimeType }), video.filename || `nova-${item.id}.mp4`);
      const url = addMetaAppSecretProof(new URL(`https://graph-video.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/videos`), resolved.token);
      res = await fetch(url, {
        method: "POST", headers, body: form, signal: AbortSignal.timeout(180000)
      });
    } else if (media) {
      const form = new FormData();
      form.append("caption", message);
      form.append("published", "true");
      form.append("source", new Blob([media.data], { type: media.mimeType }), `nova-${item.id}.${media.mimeType === "image/jpeg" ? "jpg" : media.mimeType === "image/webp" ? "webp" : "png"}`);
      const url = addMetaAppSecretProof(new URL(`https://graph.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/photos`), resolved.token);
      res = await fetch(url, {
        method: "POST", headers, body: form, signal: AbortSignal.timeout(120000)
      });
    } else {
      const url = addMetaAppSecretProof(new URL(`https://graph.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/feed`), resolved.token);
      res = await fetch(url, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(60000)
      });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) return classifyFacebookError(res.status, data);
    return { ok: true, note: video ? "video post submitted to configured Facebook Page" : media ? "image post published to configured Facebook Page" : "text post published to configured Facebook Page", id: data.id, media: !!(media || video), mediaType: video ? "video" : media ? "image" : "text" };
  },
  /** Token / Page sanity check for the dashboard. Reads only; posts nothing. */
  async check() {
    if (!this.enabled()) return { ok: false, note: this.unavailableReason };
    try {
      const resolved = await resolvePageAccessToken();
      if (!resolved.ok) return { ok: false, note: resolved.note };
      const url = addMetaAppSecretProof(new URL(`https://graph.facebook.com/${VERSION}/${encodeURIComponent(process.env.FB_PAGE_ID)}?fields=id,name`), resolved.token);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${resolved.token}` }, signal: AbortSignal.timeout(20000) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, note: data?.error?.message || "Facebook rejected the Page check" };
      return { ok: true, page: { id: data.id, name: data.name } };
    } catch (error) { return { ok: false, note: error.message }; }
  },
  async replyToComments(commentId, message) {
    const token = await getPageAccessToken();
    const url = addMetaAppSecretProof(new URL(`https://graph.facebook.com/${VERSION}/${encodeURIComponent(commentId)}/comments`), token);
    const response = await fetch(url, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message }), signal: AbortSignal.timeout(30000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.id) return { ok: false, note: data?.error?.message || "Facebook did not confirm the comment reply." };
    return { ok: true, id: data.id };
  }
};
