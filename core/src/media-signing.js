import { createHmac, timingSafeEqual } from "node:crypto";

export function signPublicMediaUrl(itemId, expires, secret = process.env.MEDIA_URL_SECRET || process.env.NOVA_API_KEY || "") {
  if (!secret) throw new Error("Set MEDIA_URL_SECRET or NOVA_API_KEY to sign temporary public media URLs.");
  return createHmac("sha256", secret).update(`${itemId}:${expires}`).digest("hex");
}

export function verifyPublicMediaUrl(itemId, expires, signature, { secret = process.env.MEDIA_URL_SECRET || process.env.NOVA_API_KEY || "", now = Date.now() } = {}) {
  const expiry = Number(expires);
  const nowSeconds = Math.floor(now / 1000);
  if (!secret || !Number.isSafeInteger(expiry) || expiry <= nowSeconds || expiry > nowSeconds + 24 * 60 * 60) return false;
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(signPublicMediaUrl(itemId, expiry, secret), "hex");
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
