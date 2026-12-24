// AI image creation with a hard daily cap. Never silently switches provider. A used slot stays used even when generation
// fails, so a broken provider can never loop into extra usage.
import { randomInt } from "node:crypto";
import { buildImagePrompt } from "./cloudflare.js";
import { genreStyle } from "./brand.js";

const httpError = (statusCode, message, extra) => Object.assign(new Error(message), { statusCode, ...(extra || {}) });

export function createImageService({ provider, library, reserveDaily, logEvent = async () => {}, dailyLimit = () => Number.parseInt(process.env.STUDIO_AI_IMAGE_DAILY_LIMIT || "10", 10), today = () => new Date().toISOString().slice(0, 10) }) {
  return {
    async generate({ prompt, variations = 1, genre = "entertainment", characterBible = "", seriesId = null, characterId = null, title = null }) {
      if (!provider.available()) {
        throw httpError(503, `AI images are not available: ${provider.unavailableReason()}.`, { fallbacks: ["Designed graphics (Studio > Create)", "Upload your own image with its licence"] });
      }
      const text = String(prompt || "").trim();
      if (text.length < 5) throw httpError(400, "Describe the image you want (at least a few words).");
      const count = Math.min(Math.max(Number.parseInt(variations, 10) || 1, 1), 4);
      const limit = Math.max(0, Number.isFinite(dailyLimit()) ? dailyLimit() : 10);
      const full = buildImagePrompt({ prompt: text, genreMood: genreStyle(genre).mood, characterBible });
      const assets = [];
      let stopped = null;
      for (let i = 0; i < count; i++) {
        if (!(await reserveDaily(limit, `studio:${today()}`))) { stopped = `Daily AI image limit reached (${limit}). It resets at 00:00 UTC. Use designed graphics or uploads meanwhile.`; break; }
        const seed = randomInt(1, 2 ** 31 - 1);
        try {
          const img = await provider.generate({ prompt: full, steps: 4, seed });
          const asset = await library.saveAsset({ method: "ai_image", provider: provider.id, title: title || text.slice(0, 80), prompt: full, mimeType: img.mimeType, data: img.data, meta: { ...img.meta, genre, variation: i + 1 } });
          await library.linkAsset({ assetId: asset.id, seriesId, characterId, role: "ai_image" });
          assets.push(asset);
        } catch (e) { stopped = e.message; break; }
      }
      await logEvent("studio_images_generated", { count: assets.length, requested: count, stopped: !!stopped });
      return { assets, requested: count, ...(stopped ? { stopped } : {}), note: "Used free-allowance slots stay used even if a generation fails. AI images are drafts until you approve them." };
    },
  };
}
