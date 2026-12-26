import test from "node:test";
import assert from "node:assert/strict";
import { createUserImages, MAX_IMAGES } from "../src/studio/user-images.js";
import { createProjects } from "../src/studio/scene.js";
import { MEMBER_ROUTES } from "../src/accounts.js";

let sharp = null;
try { sharp = (await import("sharp")).default; } catch {}
const opts = { skip: !sharp && "sharp not installed" };

// In-memory stand-in for Postgres: checks the logic and owner scoping, not the SQL.
function memoryDb() {
  const rows = [];
  return { rows, async query(sql, a = []) {
    if (sql.startsWith("create")) return {};
    if (sql.startsWith("insert")) { rows.push({ id: a[0], owner_id: a[1], title: a[2], mime_type: a[3], data: a[4], thumb: a[5] }); return { rowCount: 1 }; }
    if (sql.startsWith("select count")) return { rows: [{ n: rows.filter((r) => r.owner_id === a[0]).length }] };
    if (sql.startsWith("delete")) { const i = rows.findIndex((r) => r.id === a[0] && r.owner_id === a[1]); if (i >= 0) rows.splice(i, 1); return { rowCount: i >= 0 ? 1 : 0 }; }
    const found = sql.includes("where id=$1") ? rows.filter((r) => r.id === a[0] && r.owner_id === a[1]) : rows.filter((r) => r.owner_id === a[0]);
    return { rows: found, rowCount: found.length };
  } };
}
const png = async (w = 2000, h = 1000) => (await sharp({ create: { width: w, height: h, channels: 3, background: "#ff0000" } }).png().toBuffer()).toString("base64");

test("member upload is resized and visible only to its owner", opts, async () => {
  const images = createUserImages({ db: memoryDb(), sharp });
  const a = await images.upload({ title: "red", mimeType: "image/png", data: await png() }, "alice");
  const stored = await images.data(a.id, "alice");
  assert.equal((await sharp(stored.data).metadata()).width, 1080);
  assert.equal(await images.data(a.id, "bob"), null);
  assert.deepEqual(await images.list("bob"), []);
  await assert.rejects(images.remove(a.id, "bob"), /not found/);
  await images.remove(a.id, "alice");
  assert.deepEqual(await images.list("alice"), []);
});

test("bad files, the owner account and the image cap are refused", opts, async () => {
  const db = memoryDb(), images = createUserImages({ db, sharp });
  await assert.rejects(images.upload({ mimeType: "image/png", data: Buffer.from("not an image").toString("base64") }, "alice"), /does not match/);
  await assert.rejects(images.upload({ mimeType: "image/png", data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString("base64") }, "alice"), /could not be read/);
  await assert.rejects(images.list(undefined), /member accounts/);
  for (let i = 0; i < MAX_IMAGES; i++) db.rows.push({ owner_id: "alice" });
  await assert.rejects(images.upload({ mimeType: "image/png", data: await png(10, 10) }, "alice"), /Delete one first/);
});

test("scene preview: a member can use their own image but not the owner's or another member's", opts, async () => {
  const userImages = createUserImages({ db: memoryDb(), sharp });
  const a = await userImages.upload({ mimeType: "image/png", data: await png(100, 100) }, "alice");
  const library = { getAsset: () => assert.fail("members must never reach the owner library") };
  const projects = createProjects({ db: null, library, userImages, rasterize: (svg) => sharp(Buffer.from(svg)).png().toBuffer() });
  const doc = { scenes: [{ layers: [{ type: "image", assetId: a.id, from: { x: 70, y: 280 } }] }] };
  const { image } = await projects.preview({ doc }, "alice");
  const out = Buffer.from(image.split(",")[1], "base64");
  const px = await sharp(out).extract({ left: 270, top: 480, width: 1, height: 1 }).raw().toBuffer();
  assert.ok(px[0] > 200 && px[1] < 60, "the uploaded red image is drawn");
  await assert.rejects(projects.preview({ doc }, "bob"), /not in your images/);
});

test("member route list allows image routes and nothing in the owner library", () => {
  const ok = (m, p) => MEMBER_ROUTES.some(([method, re]) => method === m && re.test(p));
  assert.ok(ok("GET", "/api/studio/my-images") && ok("POST", "/api/studio/my-images") && ok("DELETE", "/api/studio/my-images/ab-1"));
  assert.ok(!ok("GET", "/api/studio/assets") && !ok("POST", "/api/studio/assets/upload") && !ok("POST", "/api/studio/videos"));
});
