import { createHash } from "node:crypto";

export class ImportError extends Error {}

export const MAX_IMPORT_MESSAGES = 200_000;
export const messageHash = (role, stamp, content) =>
  createHash("sha256").update(`${role}|${stamp ?? ""}|${content}`).digest("hex");

const secToIso = (t) => (typeof t === "number" && Number.isFinite(t) ? new Date(t * 1000).toISOString() : null);
const toIso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function gptText(content) {
  if (!content) return "";
  const out = [];
  for (const p of Array.isArray(content.parts) ? content.parts : []) {
    if (typeof p === "string") out.push(p);
    else if (p && typeof p === "object") out.push(typeof p.text === "string" ? p.text : "[non-text attachment]");
  }
  if (!out.length && typeof content.text === "string") out.push(content.text);
  return out.join("\n");
}

/** ChatGPT "Export data" -> conversations.json. Follows the active branch (current_node -> root). */
export function parseChatGPTExport(data) {
  const arr = Array.isArray(data) ? data : Array.isArray(data?.conversations) ? data.conversations : null;
  if (!arr) throw new ImportError("This does not look like a ChatGPT conversations.json export (expected a list).");
  const out = [];
  for (const c of arr) {
    if (!c || typeof c !== "object" || !c.mapping || typeof c.mapping !== "object") continue;
    let chain = [];
    let id = c.current_node;
    if (id && c.mapping[id]) {
      const seen = new Set();
      while (id && c.mapping[id] && !seen.has(id)) { seen.add(id); chain.push(c.mapping[id]); id = c.mapping[id].parent; }
      chain.reverse();
    } else {
      chain = Object.values(c.mapping).filter((n) => n?.message).sort((a, b) => (a.message.create_time || 0) - (b.message.create_time || 0));
    }
    const messages = [];
    for (const n of chain) {
      const m = n?.message;
      if (!m) continue;
      const role = m.author?.role;
      if (role !== "user" && role !== "assistant") continue;
      if (m.metadata?.is_visually_hidden_from_conversation) continue;
      const text = gptText(m.content);
      if (!text.trim()) continue;
      messages.push({ role, content: text, createdAt: secToIso(m.create_time), model: m.metadata?.model_slug || null });
    }
    if (messages.length) out.push({ externalId: String(c.conversation_id || c.id || ""), title: String(c.title || "Untitled"), createdAt: secToIso(c.create_time), messages });
  }
  return out;
}

/** Claude "Export data" -> conversations.json. Tolerates both `text` and `content` block layouts. */
export function parseClaudeExport(data) {
  const arr = Array.isArray(data) ? data : null;
  if (!arr) throw new ImportError("This does not look like a Claude conversations.json export (expected a list).");
  const out = [];
  for (const c of arr) {
    const list = c?.chat_messages || c?.messages;
    if (!Array.isArray(list)) continue;
    const messages = [];
    for (const m of list) {
      const who = m?.sender || m?.role;
      const role = who === "human" || who === "user" ? "user" : who === "assistant" ? "assistant" : null;
      if (!role) continue;
      let text = typeof m.text === "string" ? m.text : "";
      if (!text.trim() && Array.isArray(m.content)) {
        text = m.content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
      }
      if (!text.trim()) continue;
      messages.push({ role, content: text, createdAt: toIso(m.created_at), model: null });
    }
    if (messages.length) out.push({ externalId: String(c.uuid || c.id || ""), title: String(c.name || c.title || "Untitled"), createdAt: toIso(c.created_at), messages });
  }
  return out;
}

const LABEL = /^(you|me|user|human|meta ai|assistant|chatgpt|claude|gemini|ai)\s*:\s*(.*)$/i;
const USER_LABELS = new Set(["you", "me", "user", "human"]);

/** For services with no export (e.g. Meta AI): paste a transcript with "You:" / "Meta AI:" style labels. */
export function parseTranscript(text, { title = "Pasted conversation" } = {}) {
  if (typeof text !== "string" || !text.trim()) throw new ImportError("The pasted transcript is empty.");
  const messages = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = LABEL.exec(line);
    if (m) {
      if (cur) messages.push(cur);
      cur = { role: USER_LABELS.has(m[1].toLowerCase()) ? "user" : "assistant", content: m[2], createdAt: null, model: null };
    } else if (cur) cur.content += `\n${line}`;
  }
  if (cur) messages.push(cur);
  const cleaned = messages.map((x) => ({ ...x, content: x.content.trim() })).filter((x) => x.content);
  if (!cleaned.length) throw new ImportError('No labelled messages found. Start lines with "You:" and "Meta AI:" (or "Assistant:").');
  return [{ externalId: "", title, createdAt: null, messages: cleaned }];
}

/** Manual JSON: { title?, messages:[{role, content, createdAt?}] } */
export function parseGeneric(data) {
  const list = Array.isArray(data) ? data : [data];
  const out = [];
  for (const c of list) {
    if (!c || !Array.isArray(c.messages)) throw new ImportError("Expected an object with a messages list.");
    const messages = [];
    for (const m of c.messages) {
      const r = String(m?.role || "").toLowerCase();
      const role = ["user", "human", "me", "you"].includes(r) ? "user" : ["assistant", "ai", "bot", "model"].includes(r) ? "assistant" : null;
      if (!role) throw new ImportError(`Unknown message role "${m?.role}". Use "user" or "assistant".`);
      if (typeof m.content !== "string" || !m.content.trim()) continue;
      messages.push({ role, content: m.content, createdAt: toIso(m.createdAt), model: null });
    }
    if (messages.length) out.push({ externalId: String(c.externalId || ""), title: String(c.title || "Imported conversation"), createdAt: toIso(c.createdAt), messages });
  }
  return out;
}

export function detectFormat(data) {
  if (Array.isArray(data)) {
    const first = data.find((x) => x && typeof x === "object");
    if (first?.mapping) return "chatgpt";
    if (first?.chat_messages) return "claude";
    if (first?.messages) return "generic";
  } else if (data && typeof data === "object") {
    if (Array.isArray(data.conversations)) return detectFormat(data.conversations);
    if (Array.isArray(data.messages)) return "generic";
  }
  return null;
}

export function parseByFormat(format, data) {
  const f = format || detectFormat(data);
  let parsed;
  if (f === "chatgpt") parsed = parseChatGPTExport(data);
  else if (f === "claude") parsed = parseClaudeExport(data);
  else if (f === "generic") parsed = parseGeneric(data);
  else throw new ImportError("Could not recognise this file. Supported: ChatGPT export, Claude export, or generic JSON.");
  const total = parsed.reduce((n, c) => n + c.messages.length, 0);
  if (total > MAX_IMPORT_MESSAGES) throw new ImportError(`Too many messages (${total}). Limit is ${MAX_IMPORT_MESSAGES}.`);
  return { format: f, conversations: parsed };
}
