// Provider adapter layer. Conversation history is stored by NOVA, not delegated to a provider's consumer app.
function getProvider() { return (process.env.AI_PROVIDER || "gemini").toLowerCase(); }

async function callGemini(messages, system) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!key || !model) throw new Error("Set GEMINI_API_KEY and GEMINI_MODEL in core/.env");
  const contents = messages.filter((m) => m.role !== "system").map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m.content || "") }]
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.7 } })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Gemini request failed");
  return data?.candidates?.[0]?.content?.parts?.filter((p) => p.text).map((p) => p.text).join("\n") || "I couldn't generate a response.";
}

async function callOpenAI(messages, system) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");
  const res = await fetch(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", messages: [{ role: "system", content: system }, ...messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") }))] })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "OpenAI request failed");
  return data?.choices?.[0]?.message?.content || "I couldn't generate a response.";
}

async function callAnthropic(messages, system) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest", max_tokens: 1200, system, messages: messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") })) })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Anthropic request failed");
  return (data?.content || []).filter((p) => p.type === "text").map((p) => p.text).join("\n");
}

export function providerStatus() {
  return {
    gemini: { configured: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL), mode: "API" },
    openai: { configured: !!process.env.OPENAI_API_KEY, mode: "API" },
    claude: { configured: !!process.env.ANTHROPIC_API_KEY, mode: "API" },
    meta_ai: { configured: false, mode: "import-only", note: "No general public API for accessing a user's private Meta AI app history." }
  };
}

export async function chatWithHistory(messages, options = {}) {
  const provider = (options.provider || getProvider()).toLowerCase();
  const system = options.system || `You are NOVA, an AI assistant and communication manager. Be clear about what you can and cannot access. You may only claim to have performed an action when a connected tool confirms success. You cannot access private conversations in ChatGPT, Claude, Meta AI or social apps unless they are explicitly imported or connected through an authorized integration. Do not invent messages, contacts, account access or publishing results.`;
  if (provider === "gemini") return callGemini(messages, system);
  if (provider === "openai" || provider === "chatgpt") return callOpenAI(messages, system);
  if (provider === "claude" || provider === "anthropic") return callAnthropic(messages, system);
  throw new Error(`Unsupported AI provider: ${provider}`);
}

export async function generateIdea(topic = "anything engaging") {
  const text = await chatWithHistory([{ role: "user", content: `Create ONE social media post idea about: ${topic}. Reply with JSON only, no markdown: {"title":"...","caption":"...","hashtags":["..."]}` }], {
    system: "You are NOVA, a social media content creator. Return valid JSON only."
  });
  try {
    const cleaned = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned);
    if (!parsed.title || !parsed.caption || !Array.isArray(parsed.hashtags)) throw new Error("Invalid idea shape");
    return parsed;
  } catch {
    return { title: "Idea", caption: text, hashtags: [] };
  }
}

export async function chat(message) {
  return chatWithHistory([{ role: "user", content: message }]);
}

export async function recommendPostingTimes(platforms, timezone = "Africa/Nairobi") {
  const names = Array.isArray(platforms) ? platforms : [];
  const text = await chatWithHistory([{ role: "user", content: `Suggest conservative starting posting schedules for these social platforms: ${names.join(", ")}. Timezone: ${timezone}. You do not have reliable account-specific analytics, so label every suggestion as an estimate, not a proven best time. Return JSON only in this shape: {"platforms":{"facebook":{"days":[1,2,3,4,5,6,7],"times":["18:30"],"reason":"..."}}}. Use weekday numbers 1=Monday through 7=Sunday, 24-hour HH:mm times, no more than two times per day.` }], {
    system: "You are a cautious social media scheduling analyst. Return valid JSON only."
  });
  try { return JSON.parse(text.replace(/```json|```/g, "").trim()); }
  catch { throw new Error("AI returned an invalid schedule recommendation"); }
}
