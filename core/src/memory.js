// Long-term facts that survive across chats.
import { query } from "./store.js";
const ready = () => query("create table if not exists nova_memory (id serial primary key, fact text not null, created_at timestamptz default now())");
export async function memoryCommand(message) {
  const add = message.match(/^remember(?: that)?\s+(.+)/is), drop = message.match(/^forget memory #?(\d+)$/i);
  if (!add && !drop) return null;
  await ready();
  if (drop) return (await query("delete from nova_memory where id=$1", [drop[1]])).rowCount ? "Forgotten." : "No memory has that number.";
  const { rows } = await query("insert into nova_memory (fact) values ($1) returning id", [add[1].slice(0, 500)]);
  return `Saved as memory #${rows[0].id}.`;
}
export async function memoryContext() {
  await ready();
  const { rows } = await query("select id, fact from nova_memory order by id desc limit 40");
  return rows.length ? "\nSaved memory (newer wins):\n" + rows.map((r) => `#${r.id} ${r.fact}`).join("\n") : "";
}
