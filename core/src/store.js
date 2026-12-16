import pg from "pg";

let pool;
let ready;

function init() {
  if (!ready) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false" }, max: 8 });
    ready = pool.query("create table if not exists kv (name text primary key, data jsonb not null)")
      .catch((error) => { ready = null; throw error; });
  }
  return ready;
}

export async function query(text, params = []) {
  await init();
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  await init();
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try { await client.query("rollback"); } catch {}
    throw error;
  } finally { client.release(); }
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
