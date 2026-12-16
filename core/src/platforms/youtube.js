export default {
  name: "youtube",
  mode: "not-implemented",
  unavailableReason: "YouTube uploads are not integrated in this build; OAuth consent and YouTube Data API setup are required.",
  enabled: () => false,
  async post() { return { ok: false, note: this.unavailableReason }; },
  async replyToComments() { return { ok: false, note: "YouTube comment management is not implemented" }; },
};
