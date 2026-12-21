import { randomUUID } from "node:crypto";
import { load, save, withTransaction } from "./store.js";
import { validateStudioInput } from "./studio-validation.js";

const KEY = "nova_studio_projects";
export async function listStudioProjects() {
  const projects = await load(KEY, []);
  return Array.isArray(projects) ? projects.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) : [];
}

async function mutateProjects(mutator) {
  return withTransaction(async (client) => {
    await client.query("insert into kv (name, data) values ($1, '[]'::jsonb) on conflict (name) do nothing", [KEY]);
    const result = await client.query("select data from kv where name = $1 for update", [KEY]);
    const projects = Array.isArray(result.rows[0]?.data) ? result.rows[0].data : [];
    const outcome = mutator(projects);
    if (outcome?.projects) {
      await client.query("update kv set data = $2::jsonb where name = $1", [KEY, JSON.stringify(outcome.projects)]);
    }
    return outcome?.value;
  });
}

export async function createStudioProject(input) {
  const data = validateStudioInput(input);
  return mutateProjects((projects) => {
    const now = new Date().toISOString();
    const project = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
    return { projects: [project, ...projects].slice(0, 200), value: project };
  });
}

export async function updateStudioProject(id, input) {
  const patch = validateStudioInput(input, { partial: true });
  return mutateProjects((projects) => {
    const index = projects.findIndex((project) => project.id === id);
    if (index < 0) {
      const error = new Error("Studio project not found.");
      error.statusCode = 404;
      throw error;
    }
    const updated = { ...projects[index], ...patch, updatedAt: new Date().toISOString() };
    projects[index] = updated;
    return { projects, value: updated };
  });
}

export async function deleteStudioProject(id) {
  return mutateProjects((projects) => {
    const next = projects.filter((project) => project.id !== id);
    if (next.length === projects.length) return { value: false };
    return { projects: next, value: true };
  });
}
