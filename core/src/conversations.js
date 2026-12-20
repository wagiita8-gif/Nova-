import { randomUUID } from "node:crypto";
import { query } from "./store.js";
import { parseChatGPTExport, parseClaudeExport, messageHash } from "./importers.js";

let schemaReady;
export function ensureConversationSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await query(`create table if not exists nova_conversations (
        id uuid primary key,
        kind text not null check (kind in ('human','assistant','ai','imported')),
        platform text not null,
        external_id text,
        title text not null default 'New conversation',
        contact_name text,
        metadata jsonb not null default '{}'::jsonb,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique(platform, external_id)
      )`);
      await query(`create table if not exists nova_messages (
        id bigserial primary key,
        conversation_id uuid not null references nova_conversations(id) on delete cascade,
        role text not null check (role in ('system','user','assistant','contact','tool')),
        sender text,
        content text not null,
        external_id text,
        source text not null default 'native',
        metadata jsonb not null default '{}'::jsonb,
        created_at timestamptz not null default now(),
        unique(conversation_id, external_id)
      )`);
      await query("create index if not exists nova_conversations_updated_idx on nova_conversations(updated_at desc)");
      await query("create index if not exists nova_messages_conversation_idx on nova_messages(conversation_id, created_at)");
      await query("create index if not exists nova_messages_search_idx on nova_messages using gin (to_tsvector('simple', content))");
    })().catch((error) => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

export async function createConversation({ kind = "human", platform = "manual", externalId = null, title = "New conversation", contactName = null, metadata = {} } = {}) {
  await ensureConversationSchema();
  if (!["human", "assistant", "ai", "imported"].includes(kind)) throw new Error("Invalid conversation kind");
  if (!String(platform).trim() || String(platform).length > 80) throw new Error("Invalid conversation platform");
  const id = randomUUID();
  const result = await query(
    `insert into nova_conversations(id,kind,platform,external_id,title,contact_name,metadata)
     values($1,$2,$3,$4,$5,$6,$7)
     on conflict(platform,external_id) do update set updated_at=now()
     returning *`,
    [id, kind, platform, externalId, String(title).slice(0, 200), contactName, JSON.stringify(metadata || {})]
  );
  return result.rows[0];
}

export async function addMessage(conversationId, { role, sender = null, content, externalId = null, source = "native", metadata = {}, createdAt = null }) {
  await ensureConversationSchema();
  if (!["system", "user", "assistant", "contact", "tool"].includes(role)) throw new Error("Invalid message role");
  if (!content || typeof content !== "string" || content.length > 100000) throw new Error("Message content must be 1–100000 characters");
  const result = await query(
    `insert into nova_messages(conversation_id,role,sender,content,external_id,source,metadata,created_at)
     values($1,$2,$3,$4,$5,$6,$7,coalesce($8::timestamptz,now()))
     on conflict(conversation_id,external_id) do nothing returning *`,
    [conversationId, role, sender, content, externalId, source, JSON.stringify(metadata || {}), createdAt]
  );
  await query("update nova_conversations set updated_at=now() where id=$1", [conversationId]);
  if (result.rows[0]) return result.rows[0];
  const existing = await query("select * from nova_messages where conversation_id=$1 and external_id=$2", [conversationId, externalId]);
  return existing.rows[0] || null;
}

export async function listConversations({ platform, kind, search, limit = 100 } = {}) {
  await ensureConversationSchema();
  const values = [];
  const where = [];
  if (platform) { values.push(platform); where.push(`c.platform=$${values.length}`); }
  if (kind) { values.push(kind); where.push(`c.kind=$${values.length}`); }
  if (search) { values.push(`%${String(search).slice(0, 150).replace(/[\\%_]/g, (m) => `\\${m}`)}%`); where.push(`(c.title ilike $${values.length} escape '\\' or c.contact_name ilike $${values.length} escape '\\' or exists(select 1 from nova_messages m where m.conversation_id=c.id and m.content ilike $${values.length} escape '\\'))`); }
  values.push(Math.min(Math.max(Number(limit) || 100, 1), 200));
  const result = await query(`select c.*, (select content from nova_messages m where m.conversation_id=c.id order by created_at desc,id desc limit 1) as last_message,
    (select created_at from nova_messages m where m.conversation_id=c.id order by created_at desc,id desc limit 1) as last_message_at
    from nova_conversations c ${where.length ? `where ${where.join(" and ")}` : ""} order by c.updated_at desc limit $${values.length}`, values);
  return result.rows;
}

export async function getMessages(conversationId, limit = 200) {
  await ensureConversationSchema();
  const result = await query("select * from nova_messages where conversation_id=$1 order by created_at desc,id desc limit $2", [conversationId, Math.min(Math.max(Number(limit) || 200, 1), 500)]);
  return result.rows.reverse();
}

function normalizeImportedMessages(payload = {}) {
  if (Array.isArray(payload.messages)) return payload.messages;
  if (Array.isArray(payload.chat_messages)) return payload.chat_messages;
  // ChatGPT data export format: a conversation contains a mapping of message nodes.
  if (payload.mapping && typeof payload.mapping === "object") {
    return Object.values(payload.mapping)
      .map((node) => node?.message)
      .filter(Boolean)
      .map((message) => {
        const raw = message.content?.parts;
        const content = Array.isArray(raw) ? raw.filter((part) => typeof part === "string").join("\n") : (typeof message.content?.text === "string" ? message.content.text : "");
        return {
          id: message.id,
          role: message.author?.role || "user",
          sender: message.author?.name || message.author?.role,
          content,
          timestamp: message.create_time ? new Date(Number(message.create_time) * 1000).toISOString() : null
        };
      })
      .filter((message) => message.content.trim())
      .sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
  }
  return [];
}

const AI_ROLES = ["assistant", "ai", "model", "claude", "chatgpt", "meta ai", "bot"];
const HUMAN_ROLES = ["user", "human", "me", "you"];

/** ChatGPT and Claude exports get exact parsing; anything else falls back to the generic message list. */
function structuredImport(payload) {
  const parsed = payload.mapping && typeof payload.mapping === "object" ? parseChatGPTExport([payload])[0]
    : Array.isArray(payload.chat_messages) ? parseClaudeExport([payload])[0] : null;
  if (!parsed) return null;
  return {
    externalId: parsed.externalId || null,
    title: parsed.title,
    format: payload.mapping ? "chatgpt-export" : "claude-export",
    messages: parsed.messages.map((m, i) => ({
      role: m.role, sender: m.role === "assistant" ? (m.model || "assistant") : "user", content: m.content,
      createdAt: m.createdAt, externalId: `import:${messageHash(m.role, m.createdAt || `#${i}`, m.content)}`,
    })),
  };
}

export async function importConversation(payload = {}) {
  const structured = structuredImport(payload);
  const messages = structured ? structured.messages : normalizeImportedMessages(payload);
  if (!messages.length || messages.length > 5000) throw new Error("Import must contain between 1 and 5000 readable messages");
  const conversation = await createConversation({
    kind: "imported",
    platform: String(payload.platform || payload.source || "imported").slice(0, 80),
    // A stable external id makes re-importing the same export update the existing conversation instead of duplicating it.
    externalId: (structured?.externalId || payload.conversation_id || payload.uuid || payload.externalId || payload.id || null) ? String(structured?.externalId || payload.conversation_id || payload.uuid || payload.externalId || payload.id).slice(0, 200) : null,
    title: String(payload.title || payload.name || structured?.title || "Imported conversation").slice(0, 200),
    contactName: payload.contactName ? String(payload.contactName).slice(0, 200) : null,
    metadata: { imported: true, importFormat: payload.format || structured?.format || "generic-json", sourceLabel: payload.sourceLabel || null }
  });
  let imported = 0;
  for (const message of messages) {
    let content = typeof message.content === "string" ? message.content : typeof message.text === "string" ? message.text : "";
    if (Array.isArray(message.content)) content = message.content.map((part) => typeof part === "string" ? part : part?.text || "").filter(Boolean).join("\n");
    if (!content.trim()) continue;
    const roleRaw = String(message.role || message.author || message.sender || "user").toLowerCase();
    if (roleRaw === "system" || roleRaw === "tool") continue; // not a human or AI turn; previously mislabelled as "user"
    const role = AI_ROLES.includes(roleRaw) ? "assistant" : HUMAN_ROLES.includes(roleRaw) ? "user" : "user";
    let createdAt = message.createdAt || message.created_at || message.timestamp || null;
    if (typeof createdAt === "number") createdAt = new Date(createdAt < 100000000000 ? createdAt * 1000 : createdAt).toISOString();
    const externalId = message.externalId || (message.id ? `import:${String(message.id).slice(0, 180)}` : message.uuid ? `import:${String(message.uuid).slice(0, 180)}` : null);
    await addMessage(conversation.id, {
      role, sender: message.sender || message.author || roleRaw, content, source: "imported", externalId, createdAt, metadata: { originalRole: roleRaw }
    });
    imported++;
  }
  return { conversation, imported };
}

export async function findConversation(id) {
  await ensureConversationSchema();
  const result = await query("select * from nova_conversations where id=$1", [id]);
  return result.rows[0] || null;
}

export async function deleteConversation(id) {
  await ensureConversationSchema();
  const result = await query("delete from nova_conversations where id=$1 returning id", [id]);
  return result.rowCount > 0;
}
