// Facebook Page publishing adapter. Ordinary personal-profile publishing is not supported here.
const VERSION = process.env.FB_API_VERSION || "v27.0";
const pageDestinationEnabled = () => process.env.FB_DESTINATION === "page";
export default {
  name: "facebook",
  mode: "api",
  unavailableReason: "Facebook Page publishing requires FB_DESTINATION=page, FB_PAGE_ID and FB_PAGE_TOKEN; personal-profile publishing is not supported by this adapter",
  enabled: () => pageDestinationEnabled() && !!(process.env.FB_PAGE_ID && process.env.FB_PAGE_TOKEN),
  async post(item) {
    if (!this.enabled()) return { ok: false, note: this.unavailableReason };
    const message = [item.caption, (item.hashtags || []).join(" ")].filter(Boolean).join("\n\n");
    const res = await fetch(`https://graph.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/feed`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: process.env.FB_PAGE_TOKEN })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, note: data?.error?.message || "Facebook request failed" };
    return { ok: true, note: "posted to configured Facebook Page", id: data.id };
  },
  async replyToComments() { return { ok: false, note: "Comment replies are not implemented" }; }
};
