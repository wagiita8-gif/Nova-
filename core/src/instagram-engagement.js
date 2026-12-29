import { query } from "./store.js";
import { getPageAccessToken } from "./platforms/facebook.js";
import { createConversation, addMessage } from "./conversations.js";
import { addMetaAppSecretProof } from "./platforms/meta-auth.js";

const VERSION = process.env.FB_API_VERSION || "v27.0";
const accountId = () => process.env.INSTAGRAM_ACCOUNT_ID;
const configured = () => process.env.INSTAGRAM_ENABLED === "true" && !!(accountId() && process.env.FB_PAGE_ID && process.env.FB_PAGE_TOKEN);

async function graph(path, { method = "GET", params = {}, body = {} } = {}) {
  if (!configured()) throw Object.assign(new Error("Instagram is not configured."), { statusCode: 503 });
  const token = await getPageAccessToken();
  const url = new URL(`https://graph.facebook.com/${VERSION}/${path.replace(/^\//, "")}`);
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  const isGet = method === "GET";
  addMetaAppSecretProof(url, token);
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(isGet ? {} : { "Content-Type": "application/json" }) },
    body: isGet ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(isGet ? 25000 : 40000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Instagram API request failed (${response.status})`);
    error.statusCode = response.status;
    error.graph = data?.error || null;
    throw error;
  }
  return data;
}

export async function ensureInstagramEngagementSchema() {
  await query(`create table if not exists nova_instagram_comments (
    comment_id text primary key,
    media_id text not null,
    parent_comment_id text,
    username text,
    message text not null default '',
    timestamp timestamptz,
    media_permalink text,
    media_caption text,
    reply_count integer not null default 0,
    raw jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`);
  await query("create index if not exists nova_instagram_comments_media_idx on nova_instagram_comments(media_id, timestamp desc)");
}

async function saveComment(c, media = {}) {
  if (!c?.id || !media?.id) return false;
  await ensureInstagramEngagementSchema();
  await query(`insert into nova_instagram_comments(comment_id,media_id,parent_comment_id,username,message,timestamp,media_permalink,media_caption,reply_count,raw,updated_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
    on conflict(comment_id) do update set parent_comment_id=excluded.parent_comment_id, username=excluded.username, message=excluded.message,
    timestamp=coalesce(excluded.timestamp,nova_instagram_comments.timestamp), media_permalink=coalesce(excluded.media_permalink,nova_instagram_comments.media_permalink),
    media_caption=coalesce(excluded.media_caption,nova_instagram_comments.media_caption), reply_count=greatest(nova_instagram_comments.reply_count,excluded.reply_count), raw=excluded.raw, updated_at=now()`,
    [String(c.id), String(media.id), c.parent_id ? String(c.parent_id) : null, c.username || c.from?.username || null, String(c.text || ""), c.timestamp || null, media.permalink || null, media.caption || null, Number(c.reply_count || c.comments_count || 0), JSON.stringify(c)]);
  return true;
}

export async function syncInstagramComments({ mediaLimit = 12 } = {}) {
  const mediaData = await graph(`${encodeURIComponent(accountId())}/media`, { params: { fields: "id,caption,media_type,timestamp,permalink", limit: Math.min(Math.max(Number(mediaLimit) || 12, 1), 25) } });
  let imported = 0;
  for (const media of mediaData.data || []) {
    const commentsData = await graph(`${encodeURIComponent(media.id)}/comments`, { params: { fields: "id,text,timestamp,username,from,parent_id,like_count,replies{id,text,timestamp,username,from,parent_id}", limit: 50 } });
    for (const comment of commentsData.data || []) {
      if (await saveComment(comment, media)) imported++;
      for (const reply of comment.replies?.data || []) if (await saveComment(reply, media)) imported++;
    }
  }
  return { mediaChecked: (mediaData.data || []).length, importedComments: imported };
}

export async function listInstagramComments({ search = "", limit = 300 } = {}) {
  await ensureInstagramEngagementSchema();
  const q = String(search || "").trim();
  const result = await query(`select * from nova_instagram_comments
    where ($1='' or username ilike $2 or message ilike $2 or media_caption ilike $2)
    order by timestamp desc nulls last, created_at desc limit $3`, [q, `%${q.slice(0,120)}%`, Math.min(Math.max(Number(limit) || 300, 1), 500)]);
  return result.rows;
}

export async function getInstagramCommentThread(commentId) {
  await ensureInstagramEngagementSchema();
  const root = await query("select * from nova_instagram_comments where comment_id=$1", [String(commentId)]);
  if (!root.rows[0]) return null;
  const comment = root.rows[0].parent_comment_id ? await query("select * from nova_instagram_comments where comment_id=$1", [root.rows[0].parent_comment_id]) : root;
  const parent = comment.rows[0] || root.rows[0];
  const replies = await query("select * from nova_instagram_comments where parent_comment_id=$1 order by timestamp asc nulls last", [parent.comment_id]);
  return { comment: parent, thread: [parent, ...replies.rows] };
}

export async function replyToInstagramComment(commentId, message) {
  const text = String(message || "").trim();
  if (!text || text.length > 2200) throw Object.assign(new Error("Reply must contain 1–2200 characters."), { statusCode: 400 });
  const result = await graph(`${encodeURIComponent(commentId)}/replies`, { method: "POST", body: { message: text } });
  if (!result.id) throw new Error("Instagram did not confirm the comment reply.");
  return { ok: true, id: result.id };
}

function textFromMessage(message) {
  if (typeof message?.text === "string" && message.text.trim()) return message.text.trim();
  const attachments = message?.attachments || [];
  if (attachments.length) return `[Instagram attachment: ${attachments.map((a) => a.type || "media").join(", ")}]`;
  return "";
}

export async function ingestInstagramWebhook(payload = {}) {
  let comments = 0, messages = 0;
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field === "comments") {
        const value = change.value || {};
        const media = value.media || { id: value.media_id };
        if (value.id && media.id) { await saveComment({ id: value.id, text: value.text, username: value.from?.username || value.username, parent_id: value.parent_id }, media); comments++; }
      }
    }
    for (const event of entry.messaging || []) {
      const senderId = event.sender?.id;
      const recipientId = event.recipient?.id;
      const message = event.message;
      if (!senderId || !message || message.is_echo || String(senderId) === String(accountId())) continue;
      const content = textFromMessage(message);
      if (!content) continue;
      const conversation = await createConversation({
        kind: "human", platform: "instagram", externalId: String(senderId),
        title: event.sender?.username ? `@${event.sender.username}` : `Instagram user ${String(senderId).slice(-6)}`,
        contactName: event.sender?.username || null,
        metadata: { instagramScopedId: String(senderId), instagramAccountId: String(recipientId || accountId()) }
      });
      await addMessage(conversation.id, { role: "contact", sender: event.sender?.username || "Instagram user", content, externalId: message.mid || null, source: "instagram", metadata: { attachments: message.attachments || [], replyTo: message.reply_to || null }, createdAt: event.timestamp ? new Date(Number(event.timestamp)).toISOString() : null });
      messages++;
    }
  }
  return { comments, messages };
}

export async function sendInstagramMessage(conversation, messageText) {
  const text = String(messageText || "").trim();
  if (!text || text.length > 1000) throw Object.assign(new Error("Instagram message must contain 1–1000 characters."), { statusCode: 400 });
  if (!conversation?.external_id) throw Object.assign(new Error("Instagram conversation has no recipient ID."), { statusCode: 400 });
  const result = await graph(`${encodeURIComponent(accountId())}/messages`, { method: "POST", body: { recipient: { id: conversation.external_id }, message: { text }, messaging_type: "RESPONSE" } });
  const messageId = result.message_id || result.id || null;
  await addMessage(conversation.id, { role: "assistant", sender: "NOVA", content: text, externalId: messageId, source: "instagram" });
  return { ok: true, messageId };
}

export async function syncInstagramConversations({ limit = 30 } = {}) {
  const data = await graph(`${encodeURIComponent(process.env.FB_PAGE_ID)}/conversations`, { params: { platform: "instagram", fields: "id,updated_time,participants", limit: Math.min(Math.max(Number(limit) || 30, 1), 50) } });
  let imported = 0;
  for (const row of data.data || []) {
    const participants = row.participants?.data || [];
    const contact = participants.find((person) => String(person.id) !== String(accountId()) && String(person.id) !== String(process.env.FB_PAGE_ID));
    if (!contact?.id) continue;
    const conversation = await createConversation({ kind: "human", platform: "instagram", externalId: String(contact.id), title: contact.username ? `@${contact.username}` : `Instagram user ${String(contact.id).slice(-6)}`, contactName: contact.username || null, metadata: { instagramScopedId: String(contact.id), instagramConversationId: String(row.id), instagramAccountId: String(accountId()) } });
    const detail = await graph(encodeURIComponent(row.id), { params: { fields: "messages{id,created_time,from,to,message,attachments},participants" } });
    for (const item of detail.messages?.data || []) {
      const senderId = item.from?.id;
      const isOwn = String(senderId) === String(accountId()) || String(senderId) === String(process.env.FB_PAGE_ID);
      const content = String(item.message || (item.attachments?.data?.length ? "[Instagram attachment]" : "")).trim();
      if (!content) continue;
      await addMessage(conversation.id, { role: isOwn ? "assistant" : "contact", sender: isOwn ? "NOVA" : (item.from?.username || contact.username || "Instagram user"), content, externalId: item.id || null, source: "instagram", metadata: { attachments: item.attachments?.data || [] }, createdAt: item.created_time || null });
      imported++;
    }
  }
  return { conversations: (data.data || []).length, importedMessages: imported };
}
