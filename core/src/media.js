import { signPublicMediaUrl } from "./media-signing.js";
import sharp from "sharp";
import { query } from "./store.js";
import { checkImage, instagramTargetSize } from "./media-validation.js";
import { randomUUID } from "node:crypto";
import { checkVideo, MAX_VIDEO_BYTES, MAX_TOTAL_VIDEO_STORAGE_BYTES, ALLOWED_VIDEO_TYPES } from "./video-validation.js";
export { MAX_VIDEO_BYTES, ALLOWED_VIDEO_TYPES };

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

export async function getInstagramVideoUrl(itemId) {
  const media = await getVideoMedia(itemId);
  if (!media) return null;
  const base = process.env.NOVA_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (!base) throw new Error("Set NOVA_PUBLIC_URL to the public HTTPS URL of the NOVA backend so Instagram can fetch post videos.");
  let publicBase;
  try { publicBase = new URL(base); } catch { throw new Error("NOVA_PUBLIC_URL must be a valid HTTPS URL for the NOVA backend."); }
  if (publicBase.protocol !== "https:") throw new Error("Instagram media delivery requires NOVA_PUBLIC_URL to use HTTPS.");
  const expires = Math.floor(Date.now() / 1000) + PUBLIC_MEDIA_TTL_SECONDS;
  const signature = signPublicMediaUrl(itemId, expires);
  publicBase.pathname = `${publicBase.pathname.replace(/\/$/, "")}/media/public-video/${encodeURIComponent(itemId)}`;
  publicBase.search = new URLSearchParams({ expires: String(expires), signature }).toString();
  return publicBase.toString();
}

// TikTok pulls NOVA Studio videos from server-side storage. Keep the signed URL
// valid long enough for TikTok's asynchronous download to finish.
export async function getTikTokVideoUrl(itemId) {
  const media = await getVideoMedia(itemId);
  if (!media) return null;
  const base = process.env.NOVA_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (!base) throw new Error("Set NOVA_PUBLIC_URL to the public HTTPS URL of the NOVA backend so TikTok can fetch post videos.");
  let publicBase;
  try { publicBase = new URL(base); } catch { throw new Error("NOVA_PUBLIC_URL must be a valid HTTPS URL for the NOVA backend."); }
  if (publicBase.protocol !== "https:") throw new Error("TikTok media delivery requires NOVA_PUBLIC_URL to use HTTPS.");
  const expires = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const signature = signPublicMediaUrl(itemId, expires);
  publicBase.pathname = `${publicBase.pathname.replace(/\/$/, "")}/media/public-video/${encodeURIComponent(itemId)}`;
  publicBase.search = new URLSearchParams({ expires: String(expires), signature }).toString();
  return publicBase.toString();
}

export async function getPublicInstagramMedia(itemId) {
  const media = await getMedia(itemId);
  if (!media) return null;
  // Instagram's Content Publishing API accepts JPEG images only. Convert the stored original to a JPEG copy
  // for Instagram, keeping its shape when Instagram accepts it (4:5 to 1.91:1) and padding only when it does not.
  // Facebook continues using the untouched original.
  const meta = await sharp(media.data, { failOn: "error" }).metadata();
  const rotated = (meta.orientation || 1) >= 5; // EXIF orientations 5-8 swap width and height
  const size = instagramTargetSize(rotated ? meta.height : meta.width, rotated ? meta.width : meta.height);
  const converted = await sharp(media.data, { failOn: "error" })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(size.width, size.height, { fit: "contain", background: "#ffffff" })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return { data: converted, mimeType: "image/jpeg" };
}

function invalidMedia(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

export async function getPublicVideo(itemId) {
  return getVideoMedia(itemId);
}

async function ensureVideoSchema() {
  await query(`
    create table if not exists nova_video_uploads (
      upload_id text primary key,
      mime_type text not null,
      filename text not null,
      data bytea not null,
      created_at timestamptz not null default now()
    )
  `);
  await query(`
    create table if not exists nova_video_assets (
      item_id text primary key,
      mime_type text not null,
      filename text not null,
      data bytea not null,
      created_at timestamptz not null default now()
    )
  `);
}

export async function saveVideoUpload({ mimeType, filename, data }) {
  const problem = checkVideo(mimeType, data);
  if (problem) throw invalidMedia(problem);
  await ensureVideoSchema();
  await query("delete from nova_video_uploads where created_at < now() - interval '24 hours'");
  const usage = await query("select coalesce(sum(octet_length(data)),0) as bytes from (select data from nova_video_assets union all select data from nova_video_uploads) as stored_videos");
  if (Number(usage.rows[0]?.bytes || 0) + data.length > MAX_TOTAL_VIDEO_STORAGE_BYTES) {
    throw invalidMedia("NOVA's video storage is full (250 MB limit). Remove older queued video posts before uploading another video.");
  }
  const uploadId = randomUUID();
  const safeName = String(filename || "nova-video.mp4").replace(/[\\/\r\n\0]/g, "_").slice(0, 180) || "nova-video.mp4";
  await query("insert into nova_video_uploads(upload_id,mime_type,filename,data) values($1,$2,$3,$4)", [uploadId, mimeType, safeName, data]);
  return { uploadId, mimeType, filename: safeName, size: data.length };
}

export async function hasVideoUpload(uploadId) {
  if (!uploadId) return false;
  await ensureVideoSchema();
  const r = await query("select 1 from nova_video_uploads where upload_id=$1 and created_at > now() - interval '24 hours'", [uploadId]);
  return r.rowCount > 0;
}

export async function consumeVideoUpload(uploadId, itemId) {
  await ensureVideoSchema();
  const r = await query(
    `insert into nova_video_assets(item_id,mime_type,filename,data)
     select $2,mime_type,filename,data from nova_video_uploads where upload_id=$1 and created_at > now() - interval '24 hours'
     on conflict(item_id) do update set mime_type=excluded.mime_type,filename=excluded.filename,data=excluded.data,created_at=now()
     returning mime_type,filename,octet_length(data) as size`,
    [uploadId, itemId]
  );
  if (!r.rows[0]) throw invalidMedia("That video upload expired or could not be found. Please upload it again.");
  await query("delete from nova_video_uploads where upload_id=$1", [uploadId]);
  return { itemId, mimeType: r.rows[0].mime_type, filename: r.rows[0].filename, size: Number(r.rows[0].size) };
}

export async function getVideoMedia(itemId) {
  await ensureVideoSchema();
  const r = await query("select mime_type,filename,data from nova_video_assets where item_id=$1", [itemId]);
  const row = r.rows[0];
  return row ? { mimeType: row.mime_type, filename: row.filename, data: row.data } : null;
}

export async function copyVideoMedia(fromItemId, toItemId) {
  await ensureVideoSchema();
  const r = await query(
    `insert into nova_video_assets(item_id,mime_type,filename,data)
     select $2,mime_type,filename,data from nova_video_assets where item_id=$1
     on conflict(item_id) do update set mime_type=excluded.mime_type,filename=excluded.filename,data=excluded.data,created_at=now()
     returning mime_type,filename,octet_length(data) as size`,
    [fromItemId, toItemId]
  );
  return r.rows[0] ? { mime_type: r.rows[0].mime_type, filename: r.rows[0].filename, size: Number(r.rows[0].size) } : null;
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
  if (!itemId) throw invalidMedia("A valid item ID and image buffer are required");
  const problem = checkImage(mimeType, data);
  if (problem) throw invalidMedia(problem);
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

/** Media belongs to queue items; the queue keeps only the newest 500, so remove orphaned images/videos. */
export async function purgeOrphanMedia(validItemIds) {
  if (!Array.isArray(validItemIds) || !validItemIds.length) return 0;
  await ensureMediaSchema();
  const r = await query("delete from nova_media_assets where not (item_id = any($1::text[])) and created_at < now() - interval '1 day'", [validItemIds]);
  await ensureVideoSchema();
  const videos = await query("delete from nova_video_assets where not (item_id = any($1::text[])) and created_at < now() - interval '1 day'", [validItemIds]);
  await query("delete from nova_video_uploads where created_at < now() - interval '24 hours'");
  return r.rowCount + videos.rowCount;
}

/** Copy one post's image to another post (used when the same image goes to several platforms). Returns the copied row or null. */
export async function copyMedia(fromItemId, toItemId) {
  await ensureMediaSchema();
  const r = await query(
    `insert into nova_media_assets(item_id,mime_type,data,alt_text)
     select $2, mime_type, data, alt_text from nova_media_assets where item_id=$1
     on conflict(item_id) do update set mime_type=excluded.mime_type, data=excluded.data, alt_text=excluded.alt_text, created_at=now()
     returning mime_type, alt_text`,
    [fromItemId, toItemId]
  );
  return r.rows[0] || null;
}

export async function deleteMedia(itemId) {
  await ensureMediaSchema();
  const r = await query("delete from nova_media_assets where item_id=$1", [itemId]);
  await ensureVideoSchema();
  const v = await query("delete from nova_video_assets where item_id=$1", [itemId]);
  return r.rowCount > 0 || v.rowCount > 0;
}
