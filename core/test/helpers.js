// Shared test helpers. Runs the same way with real express (CI) or the local stand-in.
export async function request(app, method, path, { headers = {}, body } = {}) {
  if (typeof app.__stubRequest === "function") return app.__stubRequest(method, path, { headers, body });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, body: json, text };
  } finally { server.close(); }
}

export const scriptedProvider = (...texts) => {
  let i = 0;
  return {
    calls: [], name: "mock", available: () => true,
    async generate(args) {
      this.calls.push(args);
      const t = texts[Math.min(i++, texts.length - 1)];
      if (t instanceof Error) throw t;
      return { text: t, model: "mock-model" };
    },
  };
};

export function memConversations() {
  const convs = new Map();
  let n = 0;
  const api = {
    convs,
    async create({ title = "New conversation", source = "nova", origin = "native" } = {}) {
      const id = `c${++n}`; const c = { id, title, source, origin, archived: false, messages: [] }; convs.set(id, c); return { ...c, messages: undefined };
    },
    async get(id, { limit = 200 } = {}) { const c = convs.get(id); if (!c) return null; return { ...c, messages: limit > 0 ? c.messages.slice(-limit) : undefined }; },
    async list() { return [...convs.values()].map(({ messages, ...c }) => ({ ...c, messageCount: messages.length })); },
    async addMessage({ conversationId, role, content, model = null, meta = {} }) { convs.get(conversationId).messages.push({ role, content, model, meta }); return { duplicate: false }; },
    async recentMessages(id, k = 20) { return convs.get(id).messages.slice(-k); },
    async search(q) { const out = []; for (const c of convs.values()) for (const m of c.messages) if (m.content.toLowerCase().includes(String(q).toLowerCase())) out.push({ conversationId: c.id, snippet: m.content, source: c.source, origin: c.origin }); return { messages: out, conversations: [] }; },
    async update(id, p) { Object.assign(convs.get(id), p); return api.get(id, { limit: 0 }); },
    async remove(id) { return convs.delete(id); },
    async exportAll() { return { conversations: [...convs.values()] }; },
    async importConversations(parsed, { source }) { for (const c of parsed) { const id = `c${++n}`; convs.set(id, { id, title: c.title, source, origin: "imported", archived: false, messages: c.messages.map((m) => ({ ...m })) }); } return { conversations: parsed.length, newConversations: parsed.length, messagesAdded: parsed.reduce((a, c) => a + c.messages.length, 0), messagesSkippedDuplicate: 0 }; },
  };
  return api;
}

export function memActions() {
  const rows = new Map(); let n = 0;
  return {
    rows,
    async create({ conversationId = null, tool, args }) { const id = `a${++n}`; rows.set(id, { id, conversationId, tool, args, status: "pending" }); return { id, status: "pending", tool, args }; },
    async get(id) { return rows.get(id) || null; },
    async list(status) { return [...rows.values()].filter((r) => r.status === status); },
    async claim(id) { const r = rows.get(id); if (!r || r.status !== "pending") return null; r.status = "running"; return { ...r }; },
    async finish(id, status, result) { Object.assign(rows.get(id), { status, result }); },
    async reject(id) { const r = rows.get(id); if (!r || r.status !== "pending") return null; r.status = "rejected"; return { ...r }; },
  };
}

export function memState(initial = {}) {
  let s = { paused: false, autoApprove: false, ...initial };
  return { async getState() { return { ...s }; }, async setState(p) { s = { ...s, ...p }; return { ...s }; } };
}

/** A scripted fake database: handlers are [sqlSubstring, (params, sql) => ({rows, rowCount})]. */
export function scriptedDb(handlers) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      for (const [needle, fn] of handlers) {
        if (sql.includes(needle)) { const r = await fn(params, sql); return { rows: r.rows || [], rowCount: r.rowCount ?? (r.rows ? r.rows.length : 0) }; }
      }
      throw new Error(`scriptedDb: unexpected query: ${sql.slice(0, 80)}`);
    },
    did: (needle) => calls.some((c) => c.sql.includes(needle)),
  };
}
