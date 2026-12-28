// Invite-only email/password accounts. The NOVA_API_KEY holder is the owner.
import { createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const kdf = promisify(scrypt);
const bad = (m, s = 400) => Object.assign(new Error(m), { statusCode: s });
const clean = (e) => String(e || "").trim().toLowerCase();

export const MEMBER_ROUTES = [
  ["GET", /^\/api\/member\/settings$/], ["PUT", /^\/api\/member\/settings$/],
  ["GET", /^\/api\/member\/queue$/], ["POST", /^\/api\/member\/queue$/], ["POST", /^\/api\/member\/queue\/[\w-]+\/approve$/],
  ["GET", /^\/api\/member\/connections$/], ["DELETE", /^\/api\/member\/connections\/(facebook|instagram|tiktok|youtube)$/],
  ["GET", /^\/api\/member\/platforms\/tiktok\/status$/], ["POST", /^\/api\/member\/platforms\/tiktok\/connect$/],
  ["POST", /^\/api\/member\/platforms\/(facebook|instagram|youtube)\/connect$/],
  ["POST", /^\/api\/member\/platforms\/(facebook|instagram|tiktok|youtube)\/complete$/],
  ["POST", /^\/api\/member\/queue\/video-upload$/], ["POST", /^\/api\/member\/queue\/[\w-]+\/publish\/tiktok$/], ["POST", /^\/api\/member\/queue\/[\w-]+\/publish\/tiktok\/status$/],
  ["GET", /^\/api\/studio\/my-images$/], ["POST", /^\/api\/studio\/my-images$/], ["DELETE", /^\/api\/studio\/my-images\/[\w-]+$/],
  ["GET", /^\/api\/studio\/(projects|videos)$/], ["GET", /^\/api\/studio\/(projects|videos)\/[\w-]+$/],
  ["POST", /^\/api\/studio\/projects(\/preview)?$/], ["POST", /^\/api\/studio\/projects\/[\w-]+\/render$/],
];

export function createAccounts({ db, env = process.env, now = () => Date.now() }) {
  let ready;
  const ensure = () => (ready ||= db.query("create table if not exists nova_users (id text primary key, email text unique not null, pass text not null, created_at timestamptz not null default now())").catch((e) => { ready = null; throw e; }));
  const secret = () => { const s = env.NOVA_SESSION_SECRET || env.NOVA_API_KEY; if (!s) throw bad("Set NOVA_API_KEY on the backend.", 503); return s; };
  const mac = (body) => createHmac("sha256", secret()).update("nova-account:" + body).digest("base64url");
  const sign = (data, days) => { const b = Buffer.from(JSON.stringify({ ...data, exp: now() + days * 864e5 })).toString("base64url"); return `${b}.${mac(b)}`; };
  const read = (token, type) => {
    const [b, m = ""] = String(token || "").split(".");
    const got = Buffer.from(m), want = Buffer.from(mac(b || ""));
    if (!b || got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const d = JSON.parse(Buffer.from(b, "base64url"));
    return d.type === type && d.exp > now() ? d : null;
  };
  const hash = async (p, salt) => (await kdf(p, salt, 32)).toString("hex");
  const session = (id) => ({ token: sign({ type: "session", id }, 7) });
  return {
    invite(email) {
      if (!/^\S+@\S+\.\S+$/.test(clean(email))) throw bad("Enter a valid email.");
      return { invite: sign({ type: "invite", email: clean(email) }, 3) };
    },
    async register({ invite, password } = {}) {
      const d = read(invite, "invite");
      if (!d) throw bad("This invite is invalid or has expired.");
      if (String(password || "").length < 10) throw bad("Use at least 10 characters for your password.");
      await ensure();
      const salt = randomBytes(16).toString("hex"), id = randomUUID();
      const r = await db.query("insert into nova_users(id,email,pass) values($1,$2,$3) on conflict(email) do nothing returning id", [id, d.email, `${salt}:${await hash(String(password), salt)}`]);
      if (!r.rowCount) throw bad("That invite was already used. Sign in instead.", 409);
      return session(id);
    },
    async login({ email, password } = {}) {
      await ensure();
      const u = (await db.query("select id,pass from nova_users where email=$1", [clean(email)])).rows[0];
      const [salt, want] = (u?.pass || "none:" + "0".repeat(64)).split(":");
      const same = timingSafeEqual(Buffer.from(await hash(String(password || ""), salt), "hex"), Buffer.from(want, "hex"));
      if (!u || !same) throw bad("Email or password is wrong.", 401);
      return session(u.id);
    },
    /** For the auth gate: the member's id, or null. A deleted user stops working at once. */
    async member(token) {
      const d = read(token, "session");
      if (!d) return null;
      await ensure();
      return (await db.query("select 1 from nova_users where id=$1", [d.id])).rowCount ? d.id : null;
    },
  };
}
