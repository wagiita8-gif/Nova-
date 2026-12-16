import { createConversation, addMessage } from "../conversations.js";
import { logEvent } from "../log.js";
import { whatsappEnabled } from "./whatsapp-utils.js";

const graphVersion = () => process.env.META_GRAPH_VERSION || "v27.0";
export { whatsappEnabled } from "./whatsapp-utils.js";

export async function ingestWebhook(body = {}) {
  const saved = [];
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      const contacts = new Map((value.contacts || []).map((c) => [c.wa_id, c.profile?.name || c.wa_id]));
      for (const message of value.messages || []) {
        const from = String(message.from || "");
        const text = message.text?.body || message.button?.text || message.interactive?.button_reply?.title || `[${message.type || "unsupported message"}]`;
        if (!from) continue;
        const conversation = await createConversation({
          kind: "human", platform: "whatsapp", externalId: from,
          title: contacts.get(from) || from, contactName: contacts.get(from) || from,
          metadata: { waId: from }
        });
        const result = await addMessage(conversation.id, {
          role: "contact", sender: contacts.get(from) || from, content: text,
          externalId: message.id || null, source: "whatsapp",
          createdAt: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : null,
          metadata: { messageType: message.type || "text" }
        });
        if (result) saved.push({ conversationId: conversation.id, messageId: result.id });
      }
    }
  }
  if (saved.length) await logEvent("whatsapp_messages_received", { count: saved.length });
  return saved;
}

export async function sendWhatsAppText(to, text) {
  if (!whatsappEnabled()) throw new Error("WhatsApp Business Cloud API is not configured");
  if (!/^\d{7,15}$/.test(String(to))) throw new Error("Recipient must be an international phone number without + or spaces");
  if (typeof text !== "string" || !text.trim() || text.length > 4096) throw new Error("Message must be 1–4096 characters");
  const response = await fetch(`https://graph.facebook.com/${graphVersion()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: text } })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || "WhatsApp send failed");
  return data;
}
