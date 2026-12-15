// Facebook Page adapter using Meta's Graph API.
// Page-only adapter. Explicit opt-in prevents accidentally posting to a Page when the intended destination is a personal profile.
// Needs FB_DESTINATION=page, FB_PAGE_ID and FB_PAGE_TOKEN.
const VERSION = process.env.FB_API_VERSION || "v21.0";

export default {
  name: "facebook",
  mode: "api",
  enabled: () => process.env.FB_DESTINATION === "page" && !!(process.env.FB_PAGE_ID && process.env.FB_PAGE_TOKEN),

  async post(item) {
    if (!this.enabled()) {
      return { ok: false, note: "Facebook Page publishing is disabled. Set FB_DESTINATION=page only if a Page is the intended destination, plus FB_PAGE_ID and FB_PAGE_TOKEN." };
    }
    const message = [item.caption, (item.hashtags || []).join(" ")].filter(Boolean).join("\n\n");
    const res = await fetch(`https://graph.facebook.com/${VERSION}/${process.env.FB_PAGE_ID}/feed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: process.env.FB_PAGE_TOKEN }),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, note: data?.error?.message || "Facebook request failed" };
    return { ok: true, note: "posted", id: data.id };
  },

  async replyToComments() {
    return { ok: false, note: "not implemented yet" };
  },
};
