export default {
  name: "instagram",
  mode: "not-implemented",
  unavailableReason: "Instagram publishing and messaging are not integrated in this build; eligible professional-account permissions are required.",
  enabled: () => false,
  async post() { return { ok: false, note: this.unavailableReason }; },
  async replyToComments() { return { ok: false, note: "Instagram messaging/comment management is not implemented" }; },
};
