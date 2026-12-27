import test from "node:test";
import assert from "node:assert/strict";
import { createManager } from "../src/manager.js";

function fakeDb() {
  const projects = [], tasks = [];
  let nextProject = 1, nextTask = 1;
  const query = async (sql, values = []) => {
    if (sql.startsWith("select exists")) return { rows: [{ has_legacy_scene_docs: false, archived: false }], rowCount: 1 };
    if (sql.startsWith("create table") || sql.startsWith("create index") || sql.startsWith("alter table")) return { rows: [], rowCount: 0 };
    if (sql.startsWith("insert into nova_projects")) {
      const row = { id: nextProject++, owner_id: values[0], title: values[1], description: values[2], status: "active" };
      projects.push(row); return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith("select * from nova_projects")) {
      const row = projects.find((p) => p.id === Number(values[0]) && p.owner_id === values[1]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith("update nova_projects")) {
      const row = projects.find((p) => p.id === Number(values[0]) && p.owner_id === values[1]);
      if (!row) return { rows: [], rowCount: 0 };
      Object.assign(row, { title: values[2], description: values[3], status: values[4] });
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (sql.startsWith("select id from nova_projects")) {
      const row = projects.find((p) => p.id === Number(values[0]) && p.owner_id === values[1]);
      return { rows: row ? [{ id: row.id }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith("insert into nova_tasks")) {
      const row = { id: nextTask++, owner_id: values[0], project_id: values[1], title: values[2], description: values[3], priority: values[4], due_at: values[5], status: "todo" };
      tasks.push(row); return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith("select * from nova_tasks")) {
      const row = tasks.find((t) => t.id === Number(values[0]) && t.owner_id === values[1]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith("update nova_tasks")) {
      const row = tasks.find((t) => t.id === Number(values[0]) && t.owner_id === values[1]);
      if (!row) return { rows: [], rowCount: 0 };
      Object.assign(row, { title: values[2], description: values[3], status: values[4], priority: values[5], due_at: values[6] });
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (sql.includes("from nova_projects p where")) {
      return { rows: projects.filter((p) => p.owner_id === values[0]).map((p) => ({ ...p, open_tasks: tasks.filter((t) => t.project_id === p.id && t.owner_id === p.owner_id && !["done", "cancelled"].includes(t.status)).length })), rowCount: projects.length };
    }
    if (sql.includes("from nova_tasks t left join")) return { rows: tasks.filter((t) => t.owner_id === values[0]), rowCount: tasks.length };
    if (sql.startsWith("select id,title,status from nova_projects")) return { rows: projects.filter((p) => p.owner_id === values[0]).map(({ id, title, status }) => ({ id, title, status })), rowCount: 0 };
    if (sql.startsWith("select id,title,status,priority,due_at,project_id from nova_tasks")) return { rows: tasks.filter((t) => t.owner_id === values[0] && !["done", "cancelled"].includes(t.status)), rowCount: 0 };
    throw new Error(`Unexpected SQL in fake DB: ${sql}`);
  };
  return { query, projects, tasks };
}

test("manager creates owner-scoped projects and tasks and carries them into chat context", async () => {
  const db = fakeDb(), manager = createManager({ query: db.query });
  const project = await manager.createProject({ title: "Animation Studio" }, "owner-a");
  const task = await manager.createTask({ title: "Connect MP4 export", projectId: project.id, priority: "high", dueAt: "2026-12-30T20:59:00.000Z" }, "owner-a");
  assert.equal(task.project_id, project.id);
  assert.equal((await manager.listProjects("owner-a"))[0].open_tasks, 1);
  assert.equal((await manager.listProjects("owner-b")).length, 0);
  const context = await manager.managerContext("owner-a");
  assert.match(context, /Animation Studio/);
  assert.match(context, /Connect MP4 export/);
});

test("manager refuses empty titles, invalid status/priority, invalid dates and cross-owner project links", async () => {
  const db = fakeDb(), manager = createManager({ query: db.query });
  await assert.rejects(manager.createProject({ title: "  " }), /title is required/i);
  await assert.rejects(manager.createTask({ title: "  " }), /title is required/i);
  await assert.rejects(manager.createTask({ title: "Task", priority: "urgent" }), /priority/i);
  await assert.rejects(manager.createTask({ title: "Task", dueAt: "not-a-date" }), /date/i);
  const project = await manager.createProject({ title: "Private project" }, "owner-a");
  await assert.rejects(manager.createTask({ title: "Cross-owner", projectId: project.id }, "owner-b"), /project not found/i);
  await assert.rejects(manager.updateProject(project.id, { status: "deleted" }, "owner-a"), /invalid project update/i);
  await assert.rejects(manager.updateTask(999, { status: "done" }, "owner-a"), /task not found/i);
  await assert.rejects(manager.listTasks({ ownerId: "owner-a", status: "unknown" }), /invalid task status/i);
  await assert.rejects(manager.listTasks({ ownerId: "owner-a", projectId: "1;drop" }), /project id is invalid/i);
});

test("manager updates task status and clears due dates", async () => {
  const db = fakeDb(), manager = createManager({ query: db.query });
  const task = await manager.createTask({ title: "Test task", dueAt: "2026-12-30T20:59:00.000Z" }, "owner-a");
  const updated = await manager.updateTask(task.id, { status: "done", dueAt: null }, "owner-a");
  assert.equal(updated.status, "done");
  assert.equal(updated.due_at, null);
});

test("manager migrates legacy scene-project table before creating its own project schema", async () => {
  const calls = [];
  const manager = createManager({ query: async (sql) => {
    calls.push(String(sql));
    if (String(sql).includes("information_schema.columns")) return { rows: [{ has_legacy_scene_docs: true }], rowCount: 1 };
    if (String(sql).includes("information_schema.tables")) return { rows: [{ archived: false }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  } });
  await manager.ensureManagerSchema();
  const renameAt = calls.findIndex((sql) => sql.includes("alter table nova_projects rename to nova_projects_legacy_scene"));
  const managerTableAt = calls.findIndex((sql) => sql.includes("create table if not exists nova_projects"));
  assert.ok(renameAt > -1, "legacy scene table is archived");
  assert.ok(managerTableAt > renameAt, "manager table is created after the legacy table is moved");
  assert.ok(calls.some((sql) => sql.includes("insert into nova_scene_projects")), "legacy scene projects are preserved");
});
