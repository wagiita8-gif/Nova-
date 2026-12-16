import { query } from "./store.js";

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
  if (!itemId || !Buffer.isBuffer(data) || !data.length) throw new Error("A valid item ID and image buffer are required");
  if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) throw new Error("Unsupported generated image type");
  if (data.length > 8 * 1024 * 1024) throw new Error("Generated image exceeds the 8 MB storage limit");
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
