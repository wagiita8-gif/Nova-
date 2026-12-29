import { queue } from "./queue.js";
import { platforms } from "./platforms/index.js";
import { whatsappEnabled } from "./connectors/whatsapp-utils.js";
import { capabilityFacts } from "./ideas-quality.js";

const LABELS = { facebook: "Facebook Page publishing (text and images)", instagram: "Instagram publishing", tiktok: "TikTok publishing", youtube: "YouTube publishing" };

/** Recent posts (to avoid repeating) and verified capability facts (to avoid false claims). */
export async function buildIdeaContext() {
  const items = (await queue.all()).slice(0, 30);
  const recent = items.filter((i) => i.title || i.caption).map((i) => ({ title: i.title, caption: i.caption, contentType: i.contentType || "unspecified" }));
  const connected = [];
  const unavailable = [];
  for (const [name, adapter] of Object.entries(platforms)) (adapter.enabled() ? connected : unavailable).push(LABELS[name] || name);
  (whatsappEnabled() ? connected : unavailable).push("WhatsApp Business messaging");
  return { recent, facts: capabilityFacts({ connected, unavailable }) };
}
