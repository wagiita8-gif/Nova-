import { queue } from "./queue.js";
import { platforms } from "./platforms/index.js";
import { whatsappEnabled } from "./connectors/whatsapp-utils.js";
import { capabilityFacts } from "./ideas-quality.js";

const LABELS = { facebook: "Facebook Page publishing (text and images)", instagram: "Instagram publishing", tiktok: "TikTok publishing", youtube: "YouTube publishing" };
const TREND_TTL_MS = 20 * 60 * 1000;
let trendCache = { at: 0, items: [] };

function decodeXml(value = "") {
  return String(value).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function parseTrendRss(xml, source, limit = 8) {
  const items = [];
  for (const match of String(xml || "").matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const block = match[2];
    const read = (tag) => decodeXml(block.match(new RegExp(`<(?:[\\w.-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${tag}\\s*>`, "i"))?.[1] || "");
    const title = read("title");
    const description = read("description") || read("content") || read("summary");
    const traffic = read("approx_traffic");
    if (title) items.push({ title: title.slice(0, 180), description: description.slice(0, 260), traffic: traffic.slice(0, 40), source });
    if (items.length >= limit) break;
  }
  return items;
}

async function fetchTrendFeed(url, source) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "NOVA-Media/1.0 (public trend feed reader)", Accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return [];
    return parseTrendRss(await response.text(), source);
  } catch {
    return [];
  }
}

/** Public attention signals; Google Trends is search interest, not verified video watch counts. */
export async function getTrendSignals() {
  if (Date.now() - trendCache.at < TREND_TTL_MS) return trendCache.items;
  const feeds = await Promise.all([
    fetchTrendFeed("https://trends.google.com/trending/rss?geo=KE", "Google Trends · Kenya"),
    fetchTrendFeed("https://trends.google.com/trending/rss?geo=US", "Google Trends · Global English signal"),
    fetchTrendFeed("https://www.reddit.com/r/popular/.rss?limit=10", "Reddit Popular · discussion signal"),
  ]);
  const seen = new Set();
  const items = feeds.flat().filter((item) => {
    const key = item.title.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 16);
  trendCache = { at: Date.now(), items };
  return items;
}

/** Recent posts, live public attention signals and verified capability facts. */
export async function buildIdeaContext() {
  const items = (await queue.all()).slice(0, 30);
  const recent = items.filter((i) => i.title || i.caption).map((i) => ({ title: i.title, caption: i.caption, contentType: i.contentType || "unspecified", platforms: i.platforms || [] }));
  const connected = [];
  const unavailable = [];
  for (const [name, adapter] of Object.entries(platforms)) (adapter.enabled() ? connected : unavailable).push(LABELS[name] || name);
  (whatsappEnabled() ? connected : unavailable).push("WhatsApp Business messaging");
  return { recent, trends: await getTrendSignals(), facts: capabilityFacts({ connected, unavailable }) };
}
