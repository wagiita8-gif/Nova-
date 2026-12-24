// Feature flags and tier definitions. This is an ARCHITECTURE PLAN: MEDIUM and PREMIUM are defined but permanently
// disabled, and no payment or advertising code exists anywhere in NOVA.
export const WORKSPACES = Object.freeze({ NOVA_MEDIA: "nova_media", PLATFORM: "platform" });

export const TIERS = Object.freeze({
  FREE: { enabled: true, label: "Free" },
  MEDIUM_AD_SUPPORTED: { enabled: false, label: "Medium (ad-supported)", reason: "Needs a real ad network with server-side verification. Not built." },
  PREMIUM: { enabled: false, label: "Premium (paid)", reason: "Needs a payment provider. Not built." },
});

// Fair-use limits are data, not promises: provider costs and quotas can change.
export const TIER_LIMITS = Object.freeze({
  FREE: { aiImagesPerDay: 10, videoRendersPerDay: 3, note: "Limits protect free provider quotas and can change." },
  MEDIUM_AD_SUPPORTED: { note: "Planned. Would unlock extra usage only after a server-verified ad view." },
  PREMIUM: { note: "Planned. Would still have fair-use limits and provider-cost protection." },
});

const FEATURES = {
  studio_graphics: { tier: "FREE", label: "Designed graphics and character art" },
  studio_stories: { tier: "FREE", label: "Series, characters and story bible" },
  studio_ai_images: { tier: "FREE", label: "AI image generation", needsProvider: "image" },
  studio_video_render: { tier: "FREE", label: "Video production (FFmpeg)", needsVerification: "ffmpeg" },
  ai_video_generation: { tier: "PREMIUM", label: "AI-generated video footage", needsProvider: "video_generation" },
  rewarded_ads: { tier: "MEDIUM_AD_SUPPORTED", label: "Rewarded ads for extra usage" },
  priority_processing: { tier: "PREMIUM", label: "Priority processing" },
};

/** ctx: { workspace, imageAvailable, ffmpegVerified, videoProviderAvailable } */
export function featureStatus(name, ctx = {}) {
  const f = FEATURES[name];
  if (!f) return { feature: name, enabled: false, reason: "Unknown feature" };
  const base = { feature: name, label: f.label, tier: f.tier };
  const workspace = ctx.workspace || WORKSPACES.NOVA_MEDIA;
  if (workspace !== WORKSPACES.NOVA_MEDIA) return { ...base, enabled: false, reason: "The NOVA platform product is not launched. Only the NOVA Media workspace is active." };
  const tier = TIERS[f.tier];
  if (!tier.enabled) return { ...base, enabled: false, reason: tier.reason };
  if (f.needsProvider === "image" && !ctx.imageAvailable) return { ...base, enabled: false, reason: "No image provider is configured. Set the Cloudflare keys, or use designed graphics and uploads." };
  if (f.needsProvider === "video_generation" && !ctx.videoProviderAvailable) return { ...base, enabled: false, reason: "No AI video provider exists in the free launch." };
  if (f.needsVerification === "ffmpeg" && !ctx.ffmpegVerified) return { ...base, enabled: false, reason: "Not verified on this server yet. Run the FFmpeg self-test in Studio > Overview." };
  return { ...base, enabled: true };
}
export const allFeatureStatuses = (ctx) => Object.keys(FEATURES).map((n) => featureStatus(n, ctx));
