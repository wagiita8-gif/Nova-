import { randomUUID } from "node:crypto";
import { load, withTransaction } from "./store.js";

async function mutateQueue(mutator) {
  return withTransaction(async (client) => {
    await client.query("insert into kv(name,data) values('queue','[]'::jsonb) on conflict(name) do nothing");
    const result = await client.query("select data from kv where name='queue' for update");
    const items = Array.isArray(result.rows[0]?.data) ? result.rows[0].data : [];
    const outcome = await mutator(items);
    await client.query("update kv set data=$1 where name='queue'", [JSON.stringify(outcome.items)]);
    return outcome.result;
  });
}

export const queue = {
  all: () => load("queue", []),
  async get(id) { return (await load("queue", [])).find((i) => i.id === id); },
  async add(item) {
    return mutateQueue(async (items) => {
      const full = { id: randomUUID(), status: "pending", created: new Date().toISOString(), ...item };
      items.unshift(full);
      return { items: items.slice(0, 500), result: full };
    });
  },
  async update(id, patch) {
    return mutateQueue(async (items) => {
      const index = items.findIndex((x) => x.id === id);
      if (index === -1) return { items, result: null };
      items[index] = { ...items[index], ...patch };
      return { items, result: items[index] };
    });
  },
};
