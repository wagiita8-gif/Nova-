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


export async function recommendPostingTimes(platforms, timezone = "Africa/Nairobi") {
  const names = Array.isArray(platforms) ? platforms : [];
  const text = await callGemini(
    `Suggest conservative starting posting schedules for these social platforms: ${names.join(", ")}.
Timezone: ${timezone}. You do not have reliable account-specific analytics, so label every suggestion as an estimate, not a proven best time.
Return JSON only in this shape:
{"platforms":{"facebook":{"days":[1,2,3,4,5,6,7],"times":["18:30"],"reason":"..."} }}
Use weekday numbers 1=Monday through 7=Sunday. Use 24-hour HH:mm times. Suggest no more than two times per day and keep the schedule practical.`
  );
  try {
    return JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch {
    throw new Error("Gemini returned an invalid schedule recommendation");
  }
}
