import pg from "pg";

// Neon Postgres. Everything is stored as JSON in one tiny table.
let pool;
let ready;

function init() {
  if (!ready) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    ready = pool.query(
      "create table if not exists kv (name text primary key, data jsonb not null)"
    );
  }
  return ready;
}

export async function load(name, fallback) {
  await init();
  const r = await pool.query("select data from kv where name = $1", [name]);
  return r.rows[0] ? r.rows[0].data : fallback;
}

export async function save(name, data) {
  await init();
  await pool.query(
    "insert into kv (name, data) values ($1, $2) on conflict (name) do update set data = excluded.data",
    [name, JSON.stringify(data)]
  );
}
