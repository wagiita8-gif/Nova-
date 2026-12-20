import { load, query } from "./store.js";

// Atomic append: one statement prepends the entry and trims to the newest 1000, so concurrent writers cannot lose events.
export async function logEvent(type, details = {}) {
  const entry = JSON.stringify({ time: new Date().toISOString(), type, details });
  try {
    await query(
      `insert into kv(name, data) values('log', jsonb_build_array($1::jsonb))
       on conflict(name) do update set data = (
         select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
           from jsonb_array_elements(jsonb_build_array($1::jsonb) || kv.data) with ordinality as t(e, i)
          where i <= 1000)`,
      [entry]
    );
  } catch (error) {
    console.error("logEvent failed:", error.message); // logging must never break the action being logged
  }
}
export const readLog = () => load("log", []);
