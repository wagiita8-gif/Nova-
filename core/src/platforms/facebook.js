// Facebook Page publishing adapter. Ordinary personal-profile publishing is not supported here.
import { getMedia } from "../media.js";

const VERSION = process.env.FB_API_VERSION || "v27.0";
const pageDestinationEnabled = () => process.env.FB_DESTINATION === "page";
export default {
  name: "facebook",
  mode: "api",
  unavailableReason: "Facebook Page publishing requires FB_DESTINATION=page, FB_PAGE_ID and FB_PAGE_TOKEN; personal-profile publishing is not supported by this adapter",
  enabled: () => pageDestinationEnabled() && !!(process.env.FB_PAGE_ID && process.env.FB_PAGE_TOKEN),
  async post(item) {
    if (!this.enabled()) return { ok: false, note: this.unavailableReason };
    const message = [item.caption, (item.hashtags || []).map((tag) => tag.startsWith("#") ? tag : `#${tag}`).join(" ")].filter(Boolean).join("\n\n");
    const media = await getMedia(item.id);
    let res;
    if (media) {
      const form = new FormData();
      form.append("access_token", process.env.FB_PAGE_TOKEN);
      form.append("caption", message);
      form.append("published", "true");
      form.append("source", new Blob([media.data], { type: media.mimeType }), `nova-${item.id}.${media.mimeType === "image/jpeg" ? "jpg" : media.mimeType === "image/webp" ? "webp" : "png"}`);
      res = await fetch(`https://graph.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/photos`, { method: "POST", body: form, signal: AbortSignal.timeout(120000) });
    } else {
      res = await fetch(`https://graph.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/feed`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, access_token: process.env.FB_PAGE_TOKEN }),
        signal: AbortSignal.timeout(60000)
      });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, note: data?.error?.message || "Facebook request failed" };
    return { ok: true, note: media ? "image post published to configured Facebook Page" : "text post published to configured Facebook Page", id: data.id, media: !!media };
  },
  async replyToComments() { return { ok: false, note: "Comment replies are not implemented" }; }
};
