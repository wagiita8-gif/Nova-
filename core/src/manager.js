// Persistent projects and tasks for NOVA's personal-manager workspace.
import { query } from "./store.js";

const clean = (value, max = 500) => String(value || "").trim().slice(0, max);
const validStatus = new Set(["todo", "in_progress", "done", "cancelled"]);
const validPriority = new Set(["low", "normal", "high"]);

let schemaReady;
export function ensureManagerSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await query(`create table if not exists nova_projects (
        id bigserial primary key, owner_id text not null default 'owner',
        title text not null, description text not null default '',
        status text not null default 'active' check (status in ('active','paused','completed')),
        created_at timestamptz not null default now(), updated_at timestamptz not null default now()
      )`);
      await query(`create table if not exists nova_tasks (
        id bigserial primary key, owner_id text not null default 'owner',
        project_id bigint references nova_projects(id) on delete set null,
        title text not null, description text not null default '',
        status text not null default 'todo' check (status in ('todo','in_progress','done','cancelled')),
        priority text not null default 'normal' check (priority in ('low','normal','high')),
        due_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
      )`);
      await query("create index if not exists nova_projects_owner_idx on nova_projects(owner_id, updated_at desc)");
      await query("create index if not exists nova_tasks_owner_status_idx on nova_tasks(owner_id, status, due_at)");
    })().catch((error) => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

export async function listProjects(ownerId = "owner") {
  await ensureManagerSchema();
  return (await query(`select p.*,
    (select count(*)::int from nova_tasks t where t.project_id=p.id and t.owner_id=p.owner_id and t.status not in ('done','cancelled')) as open_tasks
    from nova_projects p where p.owner_id=$1 order by p.updated_at desc limit 100`, [ownerId])).rows;
}

export async function createProject({ title, description = "" } = {}, ownerId = "owner") {
  const name = clean(title, 160);
  if (!name) throw Object.assign(new Error("Project title is required."), { statusCode: 400 });
  await ensureManagerSchema();
  const r = await query("insert into nova_projects(owner_id,title,description) values($1,$2,$3) returning *", [ownerId, name, clean(description, 2000)]);
  return r.rows[0];
}

export async function updateProject(id, patch = {}, ownerId = "owner") {
  await ensureManagerSchema();
  const current = await query("select * from nova_projects where id=$1 and owner_id=$2", [id, ownerId]);
  if (!current.rows[0]) throw Object.assign(new Error("Project not found."), { statusCode: 404 });
  const old = current.rows[0];
  const title = patch.title === undefined ? old.title : clean(patch.title, 160);
  const description = patch.description === undefined ? old.description : clean(patch.description, 2000);
  const status = patch.status === undefined ? old.status : String(patch.status);
  if (!title || !["active", "paused", "completed"].includes(status)) throw Object.assign(new Error("Invalid project update."), { statusCode: 400 });
  return (await query("update nova_projects set title=$3,description=$4,status=$5,updated_at=now() where id=$1 and owner_id=$2 returning *", [id, ownerId, title, description, status])).rows[0];
}

export async function listTasks({ ownerId = "owner", status, projectId, limit = 100 } = {}) {
  await ensureManagerSchema();
  const values = [ownerId], where = ["t.owner_id=$1"];
  if (status && validStatus.has(status)) { values.push(status); where.push(`t.status=$${values.length}`); }
  if (projectId) { values.push(Number(projectId)); where.push(`t.project_id=$${values.length}`); }
  values.push(Math.min(200, Math.max(1, Number(limit) || 100)));
  return (await query(`select t.*,p.title as project_title from nova_tasks t left join nova_projects p on p.id=t.project_id where ${where.join(" and ")} order by case t.priority when 'high' then 0 when 'normal' then 1 else 2 end, t.due_at nulls last, t.created_at desc limit $${values.length}`, values)).rows;
}

export async function createTask({ title, description = "", projectId = null, priority = "normal", dueAt = null } = {}, ownerId = "owner") {
  const name = clean(title, 240);
  if (!name) throw Object.assign(new Error("Task title is required."), { statusCode: 400 });
  if (!validPriority.has(priority)) throw Object.assign(new Error("Priority must be low, normal or high."), { statusCode: 400 });
  await ensureManagerSchema();
  let pid = projectId ? Number(projectId) : null;
  if (pid && (!Number.isSafeInteger(pid) || !(await query("select id from nova_projects where id=$1 and owner_id=$2", [pid, ownerId])).rowCount)) {
    throw Object.assign(new Error("Project not found."), { statusCode: 404 });
  }
  let due = null;
  if (dueAt) {
    const d = new Date(dueAt);
    if (Number.isNaN(d.getTime())) throw Object.assign(new Error("Due date is invalid."), { statusCode: 400 });
    due = d.toISOString();
  }
  return (await query("insert into nova_tasks(owner_id,project_id,title,description,priority,due_at) values($1,$2,$3,$4,$5,$6) returning *", [ownerId, pid, name, clean(description, 2000), priority, due])).rows[0];
}

export async function updateTask(id, patch = {}, ownerId = "owner") {
  await ensureManagerSchema();
  const found = await query("select * from nova_tasks where id=$1 and owner_id=$2", [id, ownerId]);
  if (!found.rows[0]) throw Object.assign(new Error("Task not found."), { statusCode: 404 });
  const old = found.rows[0];
  const title = patch.title === undefined ? old.title : clean(patch.title, 240);
  const description = patch.description === undefined ? old.description : clean(patch.description, 2000);
  const status = patch.status === undefined ? old.status : String(patch.status);
  const priority = patch.priority === undefined ? old.priority : String(patch.priority);
  if (!title || !validStatus.has(status) || !validPriority.has(priority)) throw Object.assign(new Error("Invalid task update."), { statusCode: 400 });
  let due = old.due_at;
  if (patch.dueAt !== undefined) {
    if (!patch.dueAt) due = null;
    else { const d = new Date(patch.dueAt); if (Number.isNaN(d.getTime())) throw Object.assign(new Error("Due date is invalid."), { statusCode: 400 }); due = d.toISOString(); }
  }
  return (await query("update nova_tasks set title=$3,description=$4,status=$5,priority=$6,due_at=$7,updated_at=now() where id=$1 and owner_id=$2 returning *", [id, ownerId, title, description, status, priority, due])).rows[0];
}

export async function managerContext(ownerId = "owner") {
  await ensureManagerSchema();
  const [projects, tasks] = await Promise.all([
    query("select id,title,status from nova_projects where owner_id=$1 and status<>'completed' order by updated_at desc limit 12", [ownerId]),
    query("select id,title,status,priority,due_at,project_id from nova_tasks where owner_id=$1 and status not in ('done','cancelled') order by case priority when 'high' then 0 when 'normal' then 1 else 2 end,due_at nulls last limit 20", [ownerId])
  ]);
  const p = projects.rows.map((x) => `Project #${x.id} [${x.status}]: ${x.title}`).join("\n");
  const t = tasks.rows.map((x) => `Task #${x.id} [${x.status}, ${x.priority}${x.due_at ? `, due ${new Date(x.due_at).toISOString()}` : ""}]: ${x.title}${x.project_id ? ` (project #${x.project_id})` : ""}`).join("\n");
  return `\nNOVA manager workspace (verified database records):\nProjects:\n${p || "None"}\nOpen tasks:\n${t || "None"}\nOnly claim a task or project was created, changed or completed after a successful database operation.`;
}
