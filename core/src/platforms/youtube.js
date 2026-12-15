// youtube adapter. Free version = visible mouse + screen vision (runs in the APK).
// Medium version = official API. Both must return { ok, note }.
export default {
  name: "youtube",
  mode: "mouse",
  enabled: () => false,
  async post(item) {
    return { ok: false, note: "youtube posting not implemented yet" };
  },
  async replyToComments() {
    return { ok: false, note: "not implemented yet" };
  },
};
