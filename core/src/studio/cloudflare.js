// Free-plan image provider: Cloudflare Workers AI, FLUX.1 schnell. Needs a Cloudflare account id and API token.
// IMPORTANT: the free allowance is a daily quota that Cloudflare can change. Keep the account on the Free plan:
// past the allowance the free plan returns errors instead of charging. NOVA also enforces its own daily cap.
const MODEL = "@cf/black-forest-labs/flux-1-schnell";
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

export function createCloudflareImageProvider({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  return {
    id: "cloudflare-flux-schnell",
    kind: "image",
    method: "ai_image",
    cost: "Free Workers AI allowance (quota-limited, can change)",
    available() { return !!(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN); },
    unavailableReason() {
      if (!env.CLOUDFLARE_ACCOUNT_ID) return "CLOUDFLARE_ACCOUNT_ID is not set";
      if (!env.CLOUDFLARE_API_TOKEN) return "CLOUDFLARE_API_TOKEN is not set";
      return null;
    },
    async generate({ prompt, steps = 4, seed }) {
      if (!this.available()) throw Object.assign(new Error(this.unavailableReason()), { statusCode: 503 });
      const body = { prompt: String(prompt || "").slice(0, 2000), steps: Math.min(Math.max(Number.parseInt(steps, 10) || 4, 1), 8) };
      if (Number.isInteger(seed)) body.seed = seed;
      if (!body.prompt.trim()) throw Object.assign(new Error("A prompt is required"), { statusCode: 400 });
      const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/ai/run/${MODEL}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      let data;
      try { data = await res.json(); } catch { throw Object.assign(new Error(`Cloudflare returned a non-JSON response (HTTP ${res.status})`), { statusCode: 502 }); }
      if (!res.ok || data?.success === false) {
        const message = data?.errors?.[0]?.message || `Cloudflare request failed (HTTP ${res.status})`;
        const quota = res.status === 429 || /neuron|quota|limit|rate/i.test(message);
        throw Object.assign(new Error(quota ? `Cloudflare's free allowance may be used up for today (${message}). NOVA will not switch to a paid provider.` : message), { statusCode: quota ? 429 : 502 });
      }
      const b64 = data?.result?.image;
      if (typeof b64 !== "string" || !b64) throw Object.assign(new Error("Cloudflare returned no image"), { statusCode: 502 });
      const buffer = Buffer.from(b64, "base64");
      if (buffer.length < 1000 || !buffer.subarray(0, 3).equals(JPEG)) throw Object.assign(new Error("Cloudflare returned data that is not a JPEG image"), { statusCode: 502 });
      return { data: buffer, mimeType: "image/jpeg", meta: { provider: this.id, model: MODEL, steps: body.steps, ...(body.seed !== undefined ? { seed: body.seed } : {}) } };
    },
  };
}

/** Wraps the user's idea with NOVA's style guidance. FLUX cannot spell, so text is excluded from the picture. */
export function buildImagePrompt({ prompt, genreMood = "", characterBible = "" }) {
  return [
    String(prompt || "").trim(),
    characterBible ? `Character reference (keep similar): ${characterBible}.` : "",
    genreMood ? `Mood and style: ${genreMood}.` : "",
    "High quality, clear subject, strong composition. No text, no letters, no logos, no watermark.",
  ].filter(Boolean).join(" ").slice(0, 2000);
}
