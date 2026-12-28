import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s) => createHash("sha256").update(String(s)).digest();
export const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

export function bearerToken(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers?.authorization || "");
  return m ? m[1].trim() : null;
}

const isExempt = (path) => path === "/" || path === "/health" || path.startsWith("/webhooks/whatsapp") || path.startsWith("/webhooks/instagram") || path === "/api/platforms/tiktok/callback" || path === "/api/member/platforms/meta/callback" || path === "/api/member/platforms/youtube/callback" || (path.startsWith("/media/public/") || path.startsWith("/media/public-video/")) || path === "/api/auth/login" || path === "/api/auth/register";

/**
 * API-key gate that runs BEFORE body parsing.
 * Fails closed: with no NOVA_API_KEY every protected request is refused (503), unless NOVA_ALLOW_NO_AUTH=true (local development only).
 * Meta webhooks are exempt here because they are authenticated by their verification token and signature instead.
 * Repeated wrong keys from one IP are throttled.
 */
export function createAuthGate({ env = process.env, now = () => Date.now(), maxFailures = 10, windowMs = 15 * 60 * 1000, member = null, memberRoutes = [] } = {}) {
  const failures = new Map();
  return async function authGate(req, res, next) {
    if (req.method === "OPTIONS" || isExempt(req.path)) return next();
    const key = env.NOVA_API_KEY || "";
    if (!key) {
      if (env.NOVA_ALLOW_NO_AUTH === "true") return next();
      return res.status(503).json({ error: "NOVA_API_KEY is not set on the backend. Set a random key of at least 32 characters in the backend's environment variables." });
    }
    const token = bearerToken(req);
    if (token && member && !safeEqual(token, key)) {
      let id;
      try { id = await member(token); } catch (e) { return next(e); }
      if (id) {
        if (!memberRoutes.some(([m, re]) => m === req.method && re.test(req.path))) return res.status(403).json({ error: "Your account can only use Studio scenes." });
        req.userId = id;
        return next();
      }
    }
    const ip = req.ip || "unknown";
    const rec = failures.get(ip);
    if (rec && now() - rec.first < windowMs && rec.count >= maxFailures) {
      return res.status(429).json({ error: "Too many failed attempts. Try again later." });
    }
    if (token && safeEqual(token, key)) { failures.delete(ip); return next(); }
    if (!rec || now() - rec.first >= windowMs) failures.set(ip, { first: now(), count: 1 });
    else rec.count++;
    return res.status(401).json({ error: "Unauthorized. Provide your NOVA API key as a Bearer token." });
  };
}

/** Fixed-window limiter for routes that spend AI quota or money. In-memory, per process. */
export function createRateLimiter({ windowMs, max, now = () => Date.now() }) {
  const hits = new Map();
  return function limiter(req, res, next) {
    const ip = req.ip || "unknown";
    const t = now();
    let rec = hits.get(ip);
    if (!rec || t - rec.start >= windowMs) { rec = { start: t, count: 0 }; hits.set(ip, rec); }
    rec.count++;
    if (rec.count > max) return res.status(429).json({ error: "Rate limit exceeded. Slow down." });
    next();
  };
}
