import { load, save } from "./store.js";

export const queue = {
  all: () => load("queue", []),
  async get(id) {
    return (await load("queue", [])).find((i) => i.id === id);
  },
  async add(item) {
    const items = await load("queue", []);
    const full = { id: Date.now().toString(36), status: "pending", created: new Date().toISOString(), ...item };
    items.unshift(full);
    await save("queue", items.slice(0, 500));
    return full;
  },
  async update(id, patch) {
    const items = await load("queue", []);
    const i = items.findIndex((x) => x.id === id);
    if (i === -1) return null;
    items[i] = { ...items[i], ...patch };
    await save("queue", items);
    return items[i];
  },
};
