import { createCloudflareImageProvider } from "./cloudflare.js";

/**
 * Honest provider registry. Nothing here ever falls back to a paid provider; when a provider is unavailable the
 * studio reports why and offers free alternatives. Allowances are described as "may change", never as guaranteed.
 */
export function createProviderRegistry({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const cloudflare = createCloudflareImageProvider({ env, fetchImpl });
  const geminiImageOn = env.GEMINI_IMAGE_ENABLED === "true";
  return {
    image: { cloudflare },
    status() {
      const cfOk = cloudflare.available();
      return {
        text: [{ id: "gemini", available: !!(env.GEMINI_API_KEY && env.GEMINI_MODEL), reason: env.GEMINI_API_KEY && env.GEMINI_MODEL ? null : "Set GEMINI_API_KEY and GEMINI_MODEL", cost: "Existing free tier (quotas can change)" }],
        image: [
          { id: cloudflare.id, available: cfOk, reason: cfOk ? null : cloudflare.unavailableReason(), cost: cloudflare.cost, usedFor: "ai_image" },
          { id: "gemini-image", available: geminiImageOn, reason: geminiImageOn ? "Enabled by you. Google may bill this; it is NOT used by the studio." : "Off by default because it may be billed. Not used by the studio.", cost: "May be billed", usedFor: "scheduler only" },
        ],
        designed_graphics: [{ id: "nova-templates", available: true, reason: null, cost: "Free, runs inside NOVA", usedFor: "template_graphic" }],
        character_art: [{ id: "nova-character-kit", available: true, reason: null, cost: "Free, runs inside NOVA", usedFor: "template_graphic" }],
        tts: [{ id: "cloudflare-melotts", available: false, reason: "Narration arrives in Phase 2", cost: "Free Workers AI allowance (planned)" }],
        stock: [{ id: "pexels", available: false, reason: "Stock footage arrives in Phase 2 (needs a free Pexels key)", cost: "Free key (rate limited)" }],
        // This is an internal WAV synthesizer in video.js, not an external AI music provider.
        music: [{ id: "nova-synth-audio", available: true, reason: null, cost: "Free, generated locally by NOVA", usedFor: "assembled_video" }],
        video_generation: [{ id: "none", available: false, reason: "No dependable free provider exists. The slot is reserved; slideshows are never labelled as AI video.", cost: "n/a" }],
      };
    },
  };
}
