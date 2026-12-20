import { extractJson, validateIdea, findSimilar } from "./ideas-quality.js";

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
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(45000),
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
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5", max_tokens: 1200, system, messages: messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") })) })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Anthropic request failed");
  return (data?.content || []).filter((p) => p.type === "text").map((p) => p.text).join("\n");
}

export function providerStatus() {
  return {
    gemini: { configured: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL), mode: "API" },
    gemini_image: { configured: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_IMAGE_ENABLED === "true"), mode: "API", model: process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image" },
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

const NOVA_BRAND_VOICE = `You create social content for NOVA Media, the public showcase of NOVA, an AI communications and publishing assistant. NOVA speaks in first person when describing its own real capabilities: "I am NOVA", "I create", "I coordinate", "I publish". Use a confident, intelligent, modern, slightly futuristic voice without pretending to be human. Mix self-introduction and honest product demonstrations with genuinely useful, entertaining, relevant posts; do not make every post an advertisement. Never invent capabilities, metrics, integrations, users, or completed actions. Only say NOVA generated or published a post if that is true. Use the brand palette midnight navy, electric blue, and restrained warm gold. Return a concise caption and relevant hashtags.`;

export async function generateIdea(topic = "anything engaging", { recent = [], facts = "" } = {}) {
  const recentText = recent.slice(0, 15).map((r, i) => `${i + 1}. ${r.title} - ${String(r.caption || "").slice(0, 140)}`).join("\n");
  const system = `${NOVA_BRAND_VOICE}${facts ? ` Verified facts about NOVA's current capabilities (do not claim anything beyond these): ${facts}` : ""}${recentText ? ` Recent posts. Do NOT repeat these topics, angles or phrasing:\n${recentText}\n` : ""} Return valid JSON only. Do not put hashtags inside the caption.`;
  const request = `Create ONE original Facebook-ready post for NOVA Media about: ${String(topic).slice(0, 300)}. Make it visually specific and suitable for an accompanying image. Return JSON only, no markdown, in this shape: {"title":"...","caption":"...","hashtags":["..."],"imagePrompt":"A detailed image-generation prompt; no text or lettering in the image."}`;
  let note = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await chatWithHistory([{ role: "user", content: request + note }], { system });
    const idea = validateIdea(extractJson(text));
    if (!idea) { note = "\nYour previous reply was not valid JSON in the required shape. Reply with the JSON object only."; continue; }
    const similar = findSimilar(idea, recent);
    if (similar) { note = `\nYour previous idea was too similar to an earlier post titled "${similar.title}". Choose a clearly different topic, angle and wording.`; continue; }
    if (!idea.imagePrompt) idea.imagePrompt = `A premium social media campaign visual for NOVA AI: ${idea.title}. Midnight navy background, electric blue light trails, restrained warm-gold accents, elegant cinematic technology art, polished composition, no text, no lettering, no watermark.`;
    return idea;
  }
  // Never fall back to raw model output: it could be posted publicly. Fail loudly instead.
  throw new Error("Could not generate a valid, non-repetitive idea. Nothing was queued.");
}

export async function generatePostImage(imagePrompt) {
  if (process.env.GEMINI_IMAGE_ENABLED !== "true") throw new Error("Gemini image generation is disabled; set GEMINI_IMAGE_ENABLED=true after confirming API billing.");
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not configured");
  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
  const prompt = `Create one original, high-quality social media campaign image for NOVA Media, an AI communications and publishing assistant. Art direction: premium, cinematic, modern technology brand; midnight navy and deep blue base, electric-blue luminous details, restrained warm-gold accents, crisp visual hierarchy, polished lighting, sophisticated and memorable. Subject and scene: ${String(imagePrompt || "NOVA AI creating digital content").slice(0, 1800)}. Do not include words, letters, logos, watermarks, UI screenshots, or fake statistics. Square 1:1 composition suitable for a Facebook feed.`;
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1" } }
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || "Gemini image generation failed");
  const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) throw new Error("Gemini returned no image. Check model access, quota and safety response.");
  const mimeType = part.inlineData.mimeType || "image/png";
  const buffer = Buffer.from(part.inlineData.data, "base64");
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) throw new Error("Generated image is empty or exceeds the 8 MB limit");
  return { mimeType, data: buffer };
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
