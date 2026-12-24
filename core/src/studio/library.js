// Media library: every asset records HOW it was made (method), by what (provider), under which licence, and where it is used.
import { randomUUID } from "node:crypto";
import { checkImage } from "../media-validation.js";
import { isKnownMethod, assertMethodAvailable } from "./methods.js";
import { makeThumb } from "./graphics.js";
import sharp from "sharp";

export const ASSET_STATUSES = ["draft", "approved", "rejected", "archived"];
const SAVEABLE_METHODS = ["template_graphic", "ai_image", "uploaded"]; // Phase 1. Others arrive with the features that make them.
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const clip = (v, n) => (v === undefined || v === null ? null : String(v).trim().slice(0, n) || null);

const DEFAULT_LICENSE = { template_graphic: "nova-original", ai_image: "ai-provider-terms", uploaded: "unknown" };

export function createLibrary({ db, saveMedia, maxBytes = () => Number(process.env.STUDIO_ASSET_MAX_BYTES) || 8 * 1024 * 1024 }) {
  let schemaReady;
  const ensure = () => {
    if (!schemaReady) {
      schemaReady = (async () => {
        await db.query(`create table if not exists nova_assets (
          id text primary key, workspace text not null default 'nova_media', kind text not null default 'image', method text not null,
          provider text, title text, prompt text, license text not null default 'unknown', attribution text, source_url text,
          mime_type text not null, data bytea not null, thumb bytea, width integer, height integer, bytes integer not null,
          status text not null default 'draft', meta jsonb not null default '{}'::jsonb,
          created_at timestamptz not null default now(), updated_at timestamptz not null default now())`);
        await db.query("create index if not exists nova_assets_list_idx on nova_assets(workspace, status, created_at desc)");
        await db.query(`create table if not exists nova_asset_links (
          id bigserial primary key, asset_id text not null references nova_assets(id) on delete cascade,
          item_id text, platform text, series_id text, episode_id text, character_id text, role text,
          created_at timestamptz not null default now())`);
        await db.query("create index if not exists nova_asset_links_asset_idx on nova_asset_links(asset_id)");
      })().catch((e) => { schemaReady = null; throw e; });
    }
    return schemaReady;
  };

  const publicRow = (r) => ({
    id: r.id, workspace: r.workspace, kind: r.kind, method: r.method, provider: r.provider, title: r.title, prompt: r.prompt,
    license: r.license, attribution: r.attribution, sourceUrl: r.source_url, mimeType: r.mime_type, width: r.width, height: r.height,
    bytes: r.bytes, status: r.status, meta: r.meta, createdAt: r.created_at,
    ...(r.thumb ? { thumb: `data:image/jpeg;base64,${Buffer.from(r.thumb).toString("base64")}` } : {}),
  });
  const COLUMNS = "id,workspace,kind,method,provider,title,prompt,license,attribution,source_url,mime_type,width,height,bytes,status,meta,created_at,thumb";

  const api = {
    ensure,
    async saveAsset({ workspace = "nova_media", method, provider = null, title, prompt, license, attribution, sourceUrl, mimeType, data, status = "draft", meta = {} }) {
      await ensure();
      if (!isKnownMethod(method)) throw httpError(400, `Unknown production method "${method}"`);
      assertMethodAvailable(method);
      if (!SAVEABLE_METHODS.includes(method)) throw httpError(400, `Assets of method "${method}" cannot be stored yet.`);
      if (!ASSET_STATUSES.includes(status)) throw httpError(400, `Status must be one of: ${ASSET_STATUSES.join(", ")}`);
      const problem = checkImage(mimeType, data);
      if (problem) throw httpError(400, problem);
      if (data.length > maxBytes()) throw httpError(400, `The asset is larger than the studio limit of ${Math.round(maxBytes() / 1048576)} MB.`);
      const info = await sharp(data).metadata().catch(() => null);
      if (!info?.width) throw httpError(400, "The file could not be read as an image.");
      const thumb = await makeThumb(data);
      const id = randomUUID();
      await db.query(
        `insert into nova_assets(id,workspace,kind,method,provider,title,prompt,license,attribution,source_url,mime_type,data,thumb,width,height,bytes,status,meta)
         values($1,$2,'image',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)`,
        [id, workspace, method, clip(provider, 80), clip(title, 160), clip(prompt, 2000), clip(license, 60) || DEFAULT_LICENSE[method] || "unknown", clip(attribution, 300), clip(sourceUrl, 500),
          mimeType, data, thumb, info.width, info.height, data.length, status, JSON.stringify(meta)]
      );
      return api.getAsset(id);
    },
    async listAssets({ workspace = "nova_media", status = null, method = null, seriesId = null, limit = 40 } = {}) {
      await ensure();
      const r = await db.query(
        `select ${COLUMNS} from nova_assets a where workspace=$1 and ($2::text is null or status=$2) and ($3::text is null or method=$3)
           and ($4::text is null or exists(select 1 from nova_asset_links l where l.asset_id=a.id and l.series_id=$4))
         order by created_at desc limit $5`, [workspace, status, method, seriesId, Math.min(Number(limit) || 40, 100)]);
      return r.rows.map(publicRow);
    },
    async getAsset(id) {
      await ensure();
      const r = await db.query(`select ${COLUMNS} from nova_assets where id=$1`, [String(id)]);
      if (!r.rowCount) return null;
      const links = (await db.query("select item_id,platform,series_id,episode_id,character_id,role,created_at from nova_asset_links where asset_id=$1 order by id", [String(id)])).rows;
      return { ...publicRow(r.rows[0]), links };
    },
    async getAssetData(id) {
      await ensure();
      const r = await db.query("select mime_type,data from nova_assets where id=$1", [String(id)]);
      return r.rowCount ? { mimeType: r.rows[0].mime_type, data: Buffer.from(r.rows[0].data) } : null;
    },
    async setStatus(id, status) {
      await ensure();
      if (!ASSET_STATUSES.includes(status)) throw httpError(400, `Status must be one of: ${ASSET_STATUSES.join(", ")}`);
      const r = await db.query("update nova_assets set status=$2, updated_at=now() where id=$1 returning id", [String(id), status]);
      if (!r.rowCount) throw httpError(404, "Asset not found");
      return api.getAsset(id);
    },
    async updateAsset(id, { title, license, attribution }) {
      await ensure();
      const r = await db.query("update nova_assets set title=coalesce($2,title), license=coalesce($3,license), attribution=coalesce($4,attribution), updated_at=now() where id=$1 returning id",
        [String(id), clip(title, 160), clip(license, 60), clip(attribution, 300)]);
      if (!r.rowCount) throw httpError(404, "Asset not found");
      return api.getAsset(id);
    },
    async deleteAsset(id) {
      await ensure();
      return (await db.query("delete from nova_assets where id=$1", [String(id)])).rowCount > 0;
    },
    async linkAsset({ assetId, itemId = null, platform = null, seriesId = null, episodeId = null, characterId = null, role = null }) {
      await ensure();
      await db.query("insert into nova_asset_links(asset_id,item_id,platform,series_id,episode_id,character_id,role) values($1,$2,$3,$4,$5,$6,$7)",
        [String(assetId), itemId, platform, seriesId, episodeId, characterId, clip(role, 40)]);
    },
    /** Used by the composer: returns what it needs to decide whether an asset may be published. */
    async getForComposer(id) {
      const a = await api.getAsset(id);
      return a && { id: a.id, status: a.status, method: a.method, license: a.license, mimeType: a.mimeType, kind: a.kind, title: a.title };
    },
    /** Copy an approved library image onto a queue item, so existing adapters publish it unchanged. */
    async copyToItem(assetId, itemId, { platform = null } = {}) {
      const asset = await api.getAsset(assetId);
      const file = await api.getAssetData(assetId);
      if (!asset || !file) throw httpError(404, "Asset not found");
      const saved = await saveMedia(itemId, { mimeType: file.mimeType, data: file.data, altText: asset.title || null });
      await api.linkAsset({ assetId, itemId, platform, role: "post_image" });
      return { type: "image", mimeType: saved.mimeType, altText: saved.altText, assetId, method: asset.method, license: asset.license };
    },
  };
  return api;
}
