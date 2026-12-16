export default {
  name: "tiktok",
  mode: "not-implemented",
  unavailableReason: "TikTok publishing and messaging are not integrated in this build; official API access and approved permissions must be evaluated.",
  enabled: () => false,
  async post() { return { ok: false, note: this.unavailableReason }; },
  async replyToComments() { return { ok: false, note: "TikTok messaging/comment management is not implemented" }; },
};
