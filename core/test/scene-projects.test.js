import test from "node:test";
import assert from "node:assert/strict";
import { createProjects, SCENE_PROJECTS_TABLE } from "../src/studio/scene.js";

const doc = { format: "9:16", scenes: [{ seconds: 5, layers: [] }] };

test("scene projects use a dedicated table and do not collide with manager projects", async () => {
  const statements = [];
  const db = { query: async (sql, values = []) => {
    statements.push({ sql: String(sql), values });
    if (String(sql).includes("information_schema.columns")) return { rows: [{ has_legacy_scene_docs: false }], rowCount: 1 };
    if (String(sql).startsWith("insert into nova_scene_projects")) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  } };
  const projects = createProjects({ db, library: {}, videos: {}, rasterize: async () => Buffer.from("png"), userImages: {}, narration: async () => null });
  const saved = await projects.save({ title: "First animation", doc }, "owner-a");
  assert.equal(saved.title, "First animation");
  assert.equal(SCENE_PROJECTS_TABLE, "nova_scene_projects");
  assert.ok(statements.some(({ sql }) => sql.includes("create table if not exists nova_scene_projects")));
  assert.ok(statements.some(({ sql }) => sql.includes("insert into nova_scene_projects")));
  assert.ok(!statements.some(({ sql }) => /insert into nova_projects\(/.test(sql)));
});

test("legacy scene documents are copied only when the old table has a doc column", async () => {
  const statements = [];
  const db = { query: async (sql) => {
    statements.push(String(sql));
    if (String(sql).includes("information_schema.columns")) return { rows: [{ has_legacy_scene_docs: true }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  } };
  const projects = createProjects({ db, library: {}, videos: {}, rasterize: async () => Buffer.from("png"), userImages: {}, narration: async () => null });
  await projects.list("owner-a");
  assert.ok(statements.some((sql) => sql.includes("from nova_projects where doc is not null")));
  assert.ok(statements.some((sql) => sql.includes("insert into nova_scene_projects")));
});
