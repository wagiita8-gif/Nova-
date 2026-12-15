// Nova's brain. Free tier = Gemini. Swap this file to change the brain later.
async function callGemini(prompt) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!key || !model) throw new Error("Set GEMINI_API_KEY and GEMINI_MODEL in core/.env");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Gemini request failed");
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

export async function generateIdea(topic = "anything engaging") {
  const text = await callGemini(
    `You are Nova, a social media content creator. Create ONE post idea about: ${topic}.
Reply with JSON only, no markdown: {"title":"...","caption":"...","hashtags":["..."]}`
  );
  try {
    return JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch {
    return { title: "Idea", caption: text, hashtags: [] };
  }
}

export async function chat(message) {
  return callGemini(`You are Nova, a friendly AI assistant that manages social media for the user. User says: ${message}`);
}
