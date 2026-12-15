// instagram adapter. Free version = visible mouse + screen vision (runs in the APK).
// Medium version = official API. Both must return { ok, note }.
export default {
  name: "instagram",
  mode: "mouse",
  enabled: () => false,
  async post(item) {
    return { ok: false, note: "instagram posting not implemented yet" };
  },
  async replyToComments() {
    return { ok: false, note: "not implemented yet" };
  },
};
