import { createHmac } from "node:crypto";

/** Attach Meta's server-to-server appsecret_proof without exposing the app secret. */
export function addMetaAppSecretProof(url, accessToken, env = process.env) {
  const appSecret = env.META_APP_SECRET;
  if (!appSecret) {
    throw new Error("META_APP_SECRET is not configured on the NOVA backend; Meta Graph API requests require appsecret_proof.");
  }
  const proof = createHmac("sha256", appSecret).update(String(accessToken)).digest("hex");
  const target = url instanceof URL ? url : new URL(url);
  target.searchParams.set("appsecret_proof", proof);
  return target;
}
