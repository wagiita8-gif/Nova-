import { signPublicMediaUrl } from "./media-signing.js";
import sharp from "sharp";
import { query } from "./store.js";

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

const PUBLIC_MEDIA_TTL_SECONDS = 60 * 60;


export async function getInstagramMediaUrl(itemId) {
  const media = await getMedia(itemId);
  if (!media) return null;
  const base = process.env.NOVA_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (!base) throw new Error("Set NOVA_PUBLIC_URL to the public HTTPS URL of the NOVA backend so Instagram can fetch post images.");
  let publicBase;
  try { publicBase = new URL(base); } catch { throw new Error("NOVA_PUBLIC_URL must be a valid HTTPS URL for the NOVA backend."); }
  if (publicBase.protocol !== "https:") throw new Error("Instagram media delivery requires NOVA_PUBLIC_URL to use HTTPS.");
  const expires = Math.floor(Date.now() / 1000) + PUBLIC_MEDIA_TTL_SECONDS;
  const signature = signPublicMediaUrl(itemId, expires);
  publicBase.pathname = `${publicBase.pathname.replace(/\/$/, "")}/media/public/${encodeURIComponent(itemId)}`;
  publicBase.search = new URLSearchParams({ expires: String(expires), signature }).toString();
  return publicBase.toString();
}

export async function getPublicInstagramMedia(itemId) {
  const media = await getMedia(itemId);
  if (!media) return null;
  // Instagram's Content Publishing API accepts JPEG images only. Convert the stored original
  // to a square JPEG copy for Instagram; Facebook continues using the untouched original.
  const converted = await sharp(media.data, { failOn: "error" })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(1080, 1080, { fit: "contain", background: "#ffffff" })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return { data: converted, mimeType: "image/jpeg" };
}

function invalidMedia(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function matchesImageSignature(mimeType, data) {
  if (mimeType === "image/png") {
    return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === "image/jpeg") {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

export async function ensureMediaSchema() {
  await query(`
    create table if not exists nova_media_assets (
      item_id text primary key,
      mime_type text not null,
      data bytea not null,
      alt_text text,
      created_at timestamptz not null default now()
    )
  `);
}

export async function saveMedia(itemId, { mimeType, data, altText = null }) {
  if (!itemId || !Buffer.isBuffer(data) || !data.length) throw invalidMedia("A valid item ID and image buffer are required");
  if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) throw invalidMedia("Unsupported image type");
  if (data.length > MAX_MEDIA_BYTES) throw invalidMedia("Image exceeds the 8 MB storage limit");
  if (!matchesImageSignature(mimeType, data)) throw invalidMedia("Image content does not match its declared file type");
  await ensureMediaSchema();
  await query(
    `insert into nova_media_assets(item_id,mime_type,data,alt_text)
     values($1,$2,$3,$4)
     on conflict(item_id) do update set mime_type=excluded.mime_type,data=excluded.data,alt_text=excluded.alt_text,created_at=now()`,
    [itemId, mimeType, data, altText]
  );
  return { itemId, mimeType, size: data.length, altText };
}

export async function getMedia(itemId) {
  await ensureMediaSchema();
  const result = await query("select mime_type,data,alt_text from nova_media_assets where item_id=$1", [itemId]);
  const row = result.rows[0];
  return row ? { mimeType: row.mime_type, data: row.data, altText: row.alt_text } : null;
}

/**
 * Atomically claim one AI-image slot for a day. Returns false once `limit` slots are used.
 * A slot stays used even if generation then fails, so a failing API can never loop and run up costs.
 */
export async function reserveDailyImage(limit, dayKey) {
  if (!Number.isInteger(limit) || limit < 1) return false;
  await query("create table if not exists nova_usage_counters (key text primary key, count integer not null default 0, updated_at timestamptz not null default now())");
  const r = await query(
    `insert into nova_usage_counters(key, count) values($1, 1)
     on conflict(key) do update set count = nova_usage_counters.count + 1, updated_at = now()
     where nova_usage_counters.count < $2
     returning count`,
    [`image:${dayKey}`, limit]
  );
  return r.rowCount > 0;
}

/** Images belong to queue items; the queue keeps only the newest 500, so remove images of items that no longer exist. */
export async function purgeOrphanMedia(validItemIds) {
  if (!Array.isArray(validItemIds) || !validItemIds.length) return 0;
  await ensureMediaSchema();
  const r = await query("delete from nova_media_assets where not (item_id = any($1::text[])) and created_at < now() - interval '1 day'", [validItemIds]);
  return r.rowCount;
}
