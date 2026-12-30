import { getTikTokConnection, isTikTokConnected, publishTikTokVideo } from "../connectors/tiktok.js";

export default {
  name: "tiktok",
  mode: "official-api",
  scheduleSupported: false,
  preparationSupported: true,
  unavailableReason: "Connect TikTok through NOVA using the official Login Kit authorization flow.",
  enabled: isTikTokConnected,
  async check() {
    const connection = await getTikTokConnection();
    return connection.connected ? { ok: true, ...connection } : { ok: false, note: this.unavailableReason };
  },
  async post(item) {
    if (item?.tiktok?.consent !== true) {
      return { ok: false, permanent: true, note: "TikTok requires the account owner to confirm the video, caption and privacy settings before each direct post." };
    }
    return publishTikTokVideo(item, item.tiktok);
  },
  async replyToComments() {
    return { ok: false, note: "TikTok comment management is not part of the Content Posting API integration." };
  },
};
