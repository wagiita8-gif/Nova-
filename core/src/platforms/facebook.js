// Facebook Page adapter using Meta's Graph API.
// Needs FB_PAGE_ID and FB_PAGE_TOKEN (a Page access token that can post).
const VERSION = process.env.FB_API_VERSION || "v21.0";

export default {
  name: "facebook",
  mode: "api",
  enabled: () => !!(process.env.FB_PAGE_ID && process.env.FB_PAGE_TOKEN),

  async post(item) {
    if (!this.enabled()) {
      return { ok: false, note: "Facebook not configured (set FB_PAGE_ID and FB_PAGE_TOKEN)" };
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
