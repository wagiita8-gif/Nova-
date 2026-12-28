import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const SUPPORTED = new Set(["facebook", "instagram", "tiktok", "youtube"]);

export function createMemberConnections({ db, env = process.env, now = () => Date.now() }) {
  let ready;
  const ensure = () => (ready ||= db.query(
    "create table if not exists nova_member_platform_connections (user_id text not null references nova_users(id) on delete cascade, platform text not null, encrypted_tokens jsonb not null, metadata jsonb not null default '{}'::jsonb, connected_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key(user_id, platform))"
  ).then(() => db.query(
    "create table if not exists nova_member_oauth_states (state_hash text primary key, user_id text not null references nova_users(id) on delete cascade, platform text not null, browser_verifier_hash text, expires_at timestamptz not null, consumed_at timestamptz)"
  )).then(() => db.query("alter table nova_member_oauth_states add column if not exists browser_verifier_hash text")).catch((error) => { ready = null; throw error; }));

  function key() {
    const raw = env.NOVA_MEMBER_TOKEN_ENCRYPTION_KEY || env.TIKTOK_TOKEN_ENCRYPTION_KEY;
    if (!raw) throw Object.assign(new Error("Set NOVA_MEMBER_TOKEN_ENCRYPTION_KEY on the backend before connecting member social accounts."), { statusCode: 503 });
    const decoded = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (decoded.length !== 32) throw Object.assign(new Error("NOVA_MEMBER_TOKEN_ENCRYPTION_KEY must be a 32-byte base64 or 64-character hex key."), { statusCode: 503 });
    return decoded;
  }

  const hashState = (state) => createHash("sha256").update(String(state)).digest("hex");
  function encrypt(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return { iv: iv.toString("base64"), data: data.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
  }
  function decrypt(value) {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(value.iv, "base64"));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]).toString("utf8"));
  }

  async function beginState(userId, platform, state, browserVerifier, ttlMs = 10 * 60 * 1000) {
    if (!userId || !SUPPORTED.has(platform) || typeof state !== "string" || state.length < 24 || typeof browserVerifier !== "string" || browserVerifier.length < 32) {
      throw Object.assign(new Error("A valid member, platform and secure OAuth state are required."), { statusCode: 400 });
    }
    await ensure();
    // Keep the one-time state table bounded while retaining consumed states briefly for replay protection.
    await db.query("delete from nova_member_oauth_states where expires_at <= now() or (consumed_at is not null and consumed_at < now() - interval '1 day')");
    await db.query(
      "insert into nova_member_oauth_states(state_hash,user_id,platform,browser_verifier_hash,expires_at) values($1,$2,$3,$4,to_timestamp($5 / 1000.0))",
      [hashState(state), userId, platform, hashState(browserVerifier), now() + Math.min(Math.max(ttlMs, 60_000), 15 * 60_000)]
    );
  }

  async function consumeState(platform, state, userId, browserVerifier) {
    if (!SUPPORTED.has(platform) || typeof state !== "string" || !state || !userId || typeof browserVerifier !== "string" || browserVerifier.length < 32) return null;
    await ensure();
    const result = await db.query(
      "update nova_member_oauth_states set consumed_at=now() where state_hash=$1 and platform=$2 and user_id=$3 and browser_verifier_hash=$4 and consumed_at is null and expires_at > now() returning user_id",
      [hashState(state), platform, userId, hashState(browserVerifier)]
    );
    return result.rows[0]?.user_id || null;
  }

  async function saveTokens(userId, platform, tokens, metadata = {}) {
    if (!userId || !SUPPORTED.has(platform) || !tokens || typeof tokens !== "object") {
      throw Object.assign(new Error("A valid member, platform and token payload are required."), { statusCode: 400 });
    }
    await ensure();
    await db.query(
      "insert into nova_member_platform_connections(user_id,platform,encrypted_tokens,metadata) values($1,$2,$3,$4) on conflict(user_id,platform) do update set encrypted_tokens=excluded.encrypted_tokens,metadata=excluded.metadata,updated_at=now()",
      [userId, platform, JSON.stringify(encrypt(tokens)), JSON.stringify(metadata)]
    );
    return { platform, connected: true, metadata };
  }

  async function getTokens(userId, platform) {
    if (!userId || !SUPPORTED.has(platform)) return null;
    await ensure();
    const row = (await db.query(
      "select encrypted_tokens from nova_member_platform_connections where user_id=$1 and platform=$2",
      [userId, platform]
    )).rows[0];
    return row ? decrypt(row.encrypted_tokens) : null;
  }

  async function list(userId) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensure();
    const rows = (await db.query(
      "select platform,metadata,connected_at,updated_at from nova_member_platform_connections where user_id=$1 order by platform",
      [userId]
    )).rows;
    return rows.map((row) => ({ platform: row.platform, connected: true, metadata: row.metadata, connectedAt: row.connected_at, updatedAt: row.updated_at }));
  }

  async function disconnect(userId, platform) {
    if (!userId || !SUPPORTED.has(platform)) throw Object.assign(new Error("A valid member and platform are required."), { statusCode: 400 });
    await ensure();
    // Cancel any outstanding authorization attempt for this member/platform as part of disconnect.
    await db.query("delete from nova_member_oauth_states where user_id=$1 and platform=$2", [userId, platform]);
    const result = await db.query("delete from nova_member_platform_connections where user_id=$1 and platform=$2", [userId, platform]);
    return { platform, disconnected: result.rowCount > 0 };
  }

  return { beginState, consumeState, saveTokens, getTokens, list, disconnect };
}
