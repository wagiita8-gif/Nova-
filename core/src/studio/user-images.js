// Private images for invited members. A separate table from the owner's media library on purpose:
// member files can never show up in the owner's library, composer or publishing.
import { randomUUID } from "node:crypto";
import { checkImage } from "../media-validation.js";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES = 20;
const MAX_SIDE = 1080;
const bad = (m, s = 400) => Object.assign(new Error(m), { statusCode: s });

export function createUserImages({ db, sharp }) {
  let ready;
  const ensure = () => (ready ||= db.query(`create table if not exists nova_user_images (
    id text primary key, owner_id text not null references nova_users(id) on delete cascade, title text not null,
    mime_type text not null, data bytea not null, thumb bytea not null, created_at timestamptz not null default now());
    create index if not exists nova_user_images_owner_idx on nova_user_images(owner_id, created_at desc)`)
    .catch((e) => { ready = null; throw e; }));
  const member = (uid) => { if (!uid || uid === "owner") throw bad("This is for member accounts. The owner uses the Studio library.", 403); return uid; };
  const publicRow = (r) => ({ id: r.id, title: r.title, thumb: `data:image/jpeg;base64,${Buffer.from(r.thumb).toString("base64")}` });

  // Re-encoding checks the file really decodes, shrinks it, and drops camera metadata such as GPS location.
  async function process(data) {
    try {
      const input = () => sharp(data, { limitInputPixels: 40_000_000 }).rotate();
      const alpha = (await sharp(data).metadata()).hasAlpha;
      const fit = input().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true });
      return {
        mimeType: alpha ? "image/png" : "image/jpeg",
        data: await (alpha ? fit.png() : fit.jpeg({ quality: 85 })).toBuffer(),
        thumb: await input().resize(160, 160, { fit: "inside" }).flatten({ background: "#ffffff" }).jpeg({ quality: 70 }).toBuffer(),
      };
    } catch { throw bad("The file could not be read as an image."); }
  }

  return {
    async list(uid) {
      member(uid); await ensure();
      return (await db.query("select id,title,thumb from nova_user_images where owner_id=$1 order by created_at desc", [uid])).rows.map(publicRow);
    },
    async upload({ title, mimeType, data } = {}, uid) {
      member(uid);
      if (typeof data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw bad("The image data is missing or not valid base64.");
      const raw = Buffer.from(data, "base64");
      if (raw.length > MAX_UPLOAD_BYTES) throw bad("Choose an image of 5 MB or less.");
      const problem = checkImage(mimeType, raw);
      if (problem) throw bad(problem);
      await ensure();
      const full = async () => (await db.query("select count(*)::int as n from nova_user_images where owner_id=$1", [uid])).rows[0].n >= MAX_IMAGES;
      if (await full()) throw bad(`You can keep ${MAX_IMAGES} images. Delete one first.`, 409);
      const img = await process(raw), id = randomUUID();
      const name = String(title || "Image").trim().slice(0, 80) || "Image";
      await db.query("insert into nova_user_images(id,owner_id,title,mime_type,data,thumb) values($1,$2,$3,$4,$5,$6)", [id, uid, name, img.mimeType, img.data, img.thumb]);
      return publicRow({ id, title: name, thumb: img.thumb });
    },
    async data(id, uid) {
      member(uid); await ensure();
      const r = await db.query("select mime_type,data from nova_user_images where id=$1 and owner_id=$2", [String(id), uid]);
      return r.rows[0] ? { mimeType: r.rows[0].mime_type, data: Buffer.from(r.rows[0].data) } : null;
    },
    async remove(id, uid) {
      member(uid); await ensure();
      if (!(await db.query("delete from nova_user_images where id=$1 and owner_id=$2", [String(id), uid])).rowCount) throw bad("Image not found", 404);
      return { deleted: true };
    },
  };
}
