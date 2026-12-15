// facebook adapter. Free version = visible mouse + screen vision (runs in the APK).
// Medium version = official API. Both must return { ok, note }.
export default {
  name: "facebook",
  mode: "mouse",
  async post(item) {
    return { ok: false, note: "facebook posting not implemented yet" };
  },
  async replyToComments() {
    return { ok: false, note: "not implemented yet" };
  },
};
