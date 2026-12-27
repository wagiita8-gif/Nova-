// Convert a validated story episode script into an editable NOVA scene-project draft.
const EXPRESSIONS = new Set(["neutral", "happy", "sad", "angry", "surprised", "wink", "love", "worried"]);
const FRUITS = new Set(["apple", "banana", "mango", "pear", "lemon", "strawberry", "orange"]);
const ACCESSORIES = new Set(["none", "glasses", "bow", "cap"]);
const EMOTION_POSE = { happy: "waving", wink: "pointing", love: "waving" };
const COLOR_BY_SETTING = ["#8ecae6", "#cdeac0", "#f4d6a0", "#d7c8f5", "#f6c6c7", "#b8d8d8"];
const clean = (v, n) => String(v ?? "").trim().slice(0, n);

export function buildEpisodeProject({ series, episode, characters }) {
  const script = episode?.script;
  if (!script || !Array.isArray(script.scenes) || script.scenes.length < 2) {
    throw Object.assign(new Error("Draft and save the episode script before building its video."), { statusCode: 400 });
  }
  const byName = new Map((characters || []).map((c) => [c.name.toLowerCase(), c]));
  const scenes = script.scenes.slice(0, 8).map((s, index) => {
    const speakers = [...new Set((s.lines || []).filter((l) => l.character !== "Narrator").map((l) => l.character))];
    const missing = speakers.filter((name) => !byName.has(name.toLowerCase()));
    if (missing.length) throw Object.assign(new Error(`The script refers to characters missing from the cast: ${missing.join(", ")}. Redraft the script.`), { statusCode: 400 });
    const unsupported = speakers.filter((name) => byName.get(name.toLowerCase())?.appearance?.kind !== "fruit");
    if (unsupported.length) throw Object.assign(new Error(`Automatic character staging currently supports fruit characters. These characters need the person/silhouette scene rig first: ${unsupported.join(", ")}.`), { statusCode: 422 });
    const lines = (s.lines || []).map((l) => `${l.character}: ${clean(l.text, 220)}`).filter(Boolean);
    const layers = speakers.slice(0, 4).map((name, i) => {
      const c = byName.get(name.toLowerCase()), a = c.appearance || {};
      const x = speakers.length === 1 ? 125 : speakers.length > 2 ? (i % 2 === 0 ? 20 : 330) : (i === 0 ? 20 : 300);
      const y = speakers.length > 2 ? 250 + Math.floor(i / 2) * 330 : 390;
      const emotion = (s.lines || []).find((l) => l.character === name)?.emotion;
      return { type: "character", fruit: FRUITS.has(a.fruit) ? a.fruit : "apple", accessory: ACCESSORIES.has(a.accessory) ? a.accessory : "none", body: a.body, accent: a.accent,
        expression: EXPRESSIONS.has(emotion) ? emotion : "neutral", pose: EMOTION_POSE[emotion] || "standing", scale: speakers.length > 2 ? 0.42 : speakers.length === 2 ? 0.58 : 0.72,
        from: { x: x - 25, y }, to: { x, y } };
    });
    const duration = Math.min(15, Math.max(3, Number(s.durationSec) || 8));
    const setting = clean(s.setting, 180) || "A colourful story setting";
    const summary = clean(s.summary, 260);
    return {
      seconds: duration, background: COLOR_BY_SETTING[index % COLOR_BY_SETTING.length], transition: index ? "fade" : "cut", layers,
      narration: lines.join(" ").slice(0, 250), caption: lines.join(" · ").slice(0, 120),
      visualPrompt: `${setting}. ${summary}. Create only the environment/background for this scene; do not include characters, words, captions or lettering. Visual style: ${clean(series?.styleGuide, 180) || "bright cinematic cartoon illustration"}.`,
      visualId: "", audioId: "",
    };
  });
  return {
    title: `${clean(series?.title, 80) || "NOVA Series"} — ${clean(episode.title, 100)}`,
    doc: { format: "9:16", style: clean(series?.styleGuide, 200) || "bright cinematic cartoon illustration", captions: true, music: "calm", musicVolume: 0.22, voice: "Kore", scenes },
  };
}
