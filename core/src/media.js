import { query } from "./store.js";

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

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
