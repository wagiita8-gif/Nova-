// AI help for series: propose casts, episode outlines and scripts. The AI never writes straight into the story: every answer is
// parsed, checked against the story bible (cast, relationships, expressions, lengths) and retried once. Invalid output is an error.
import { extractJson, findSimilar } from "../ideas-quality.js";
import { characterBible, validateCharacter, SERIES_TEMPLATES } from "./story-schema.js";
import { EXPRESSIONS, FRUITS } from "./characterArt.js";
import { assessContent } from "./policy.js";

const bad = (m) => Object.assign(new Error(m), { statusCode: 422 });
const str = (v, n) => String(v ?? "").trim().slice(0, n);
const SYSTEM = "You are the head writer of NOVA Media's fictional series. Reply with a single JSON object only. Everything is fictional and family-friendly: never use real people, brands or private situations.";

export function createStoryAI({ generate }) {
  async function ask(prompt, validate, { maxTokens = 1800 } = {}) {
    let note = "";
    let lastProblem = "no attempt";
    for (let attempt = 0; attempt < 2; attempt++) {
      const raw = await generate([{ role: "user", content: prompt + note }], { system: SYSTEM, maxTokens });
      const obj = extractJson(raw);
      try {
        if (!obj) throw bad("The AI did not return valid JSON");
        return validate(obj);
      } catch (e) { lastProblem = e.message; note = `\nYour previous reply was rejected: ${e.message}. Fix this and reply with the JSON object only.`; }
    }
    throw bad(`The AI could not produce valid output (${lastProblem}). Nothing was saved.`);
  }
  const nameMap = (characters) => new Map(characters.map((c) => [c.name.toLowerCase(), c.name]));

  return {
    async suggestCast({ series, existing = [], count = 4 }) {
      const prompt = `Series: ${series.title} (${series.genre}). Premise: ${series.premise}. Tone: ${series.tone}. Existing cast: ${existing.map((c) => c.name).join(", ") || "none"}.
Propose ${Math.min(Math.max(count, 1), 6)} NEW recurring characters who contrast with each other and create story. JSON: {"characters":[{"name":"","role":"","kind":"fruit|person|silhouette","fruit":"${FRUITS.join("|")}","traits":["",""],"speech":"","catchphrase":"","goals":""}]}`;
      return ask(prompt, (o) => {
        const taken = new Set(existing.map((c) => c.name.toLowerCase()));
        const out = (Array.isArray(o.characters) ? o.characters : []).map((c) => {
          const kind = ["fruit", "person", "silhouette"].includes(c.kind) ? c.kind : "fruit";
          return validateCharacter({ name: str(c.name, 40), role: str(c.role, 80), appearance: { kind, ...(kind === "fruit" ? { fruit: FRUITS.includes(c.fruit) ? c.fruit : "apple" } : {}) }, personality: { traits: c.traits, speech: c.speech, catchphrase: c.catchphrase, goals: c.goals } });
        }).filter((c) => !taken.has(c.name.toLowerCase()));
        if (!out.length) throw bad("No usable new characters were returned");
        return out;
      });
    },

    async proposeEpisode({ series, characters, relationships, episodes, events, number }) {
      const nameOf = (id) => characters.find((c) => c.id === id)?.name || "someone";
      const names = nameMap(characters);
      const recent = episodes.slice(-8).map((e) => ({ title: e.title, caption: e.logline }));
      const prompt = `Series: ${series.title}. Premise: ${series.premise}. Tone: ${series.tone}. Style: ${series.styleGuide}
CAST (use ONLY these characters, keep them in character):
${characters.map((c) => `- ${characterBible(c, relationships, nameOf)}`).join("\n")}
Established story so far (do not contradict): ${events.slice(0, 20).map((e) => e.text).join(" | ") || "nothing yet"}
Previous episodes: ${episodes.slice(-8).map((e) => `#${e.number} ${e.title}: ${e.logline}`).join(" | ") || "none"}
Write the outline of episode ${number}. It must feel different from the previous episodes and move relationships or a running plot forward.
JSON: {"title":"","logline":"one sentence","beats":[{"summary":"","characters":["names"]}],"setsUp":"a thread for a later episode"}  (3 to 7 beats)`;
      return ask(prompt, (o) => {
        const beats = (Array.isArray(o.beats) ? o.beats : []).map((b) => {
          const cast = (Array.isArray(b.characters) ? b.characters : []).map((n) => names.get(String(n).toLowerCase()));
          if (cast.some((n) => !n)) throw bad("A beat uses a character who is not in the cast");
          return { summary: str(b.summary, 300), characters: [...new Set(cast)] };
        }).filter((b) => b.summary);
        if (beats.length < 3 || beats.length > 7) throw bad("An outline needs 3 to 7 beats");
        const title = str(o.title, 120), logline = str(o.logline, 400);
        if (!title || !logline) throw bad("The title and logline are required");
        if (findSimilar({ title, caption: logline }, recent, 0.5)) throw bad("That episode is too similar to a previous one; choose a different story");
        return { title, logline, beats, setsUp: str(o.setsUp, 300) };
      });
    },

    async draftScript({ series, episode, characters, relationships, events, maxSeconds = 90 }) {
      const nameOf = (id) => characters.find((c) => c.id === id)?.name || "someone";
      const names = nameMap(characters);
      const prompt = `Series: ${series.title}. Tone: ${series.tone}. Style: ${series.styleGuide}
CAST (only these speak, plus "Narrator"):
${characters.map((c) => `- ${characterBible(c, relationships, nameOf)}`).join("\n")}
Established story: ${events.slice(0, 20).map((e) => e.text).join(" | ") || "nothing yet"}
Episode ${episode.number}: "${episode.title}". ${episode.logline}
Outline: ${(episode.outline?.beats || []).map((b, i) => `${i + 1}) ${b.summary}`).join(" ")}
Write a short-video script of at most ${maxSeconds} seconds total. Each line has an emotion from: ${EXPRESSIONS.join(", ")}.
JSON: {"scenes":[{"setting":"","summary":"","durationSec":8,"musicMood":"","sfx":[""],"lines":[{"character":"Name or Narrator","emotion":"happy","text":"dialogue"}]}]}  (2 to 8 scenes)`;
      return ask(prompt, (o) => {
        const scenes = (Array.isArray(o.scenes) ? o.scenes : []).map((s, i) => {
          const lines = (Array.isArray(s.lines) ? s.lines : []).map((l) => {
            const who = String(l.character ?? "").trim();
            const canonical = who.toLowerCase() === "narrator" ? "Narrator" : names.get(who.toLowerCase());
            if (!canonical) throw bad(`A line is spoken by "${who}", who is not in the cast`);
            if (!EXPRESSIONS.includes(l.emotion)) throw bad(`Emotion "${l.emotion}" is not one of: ${EXPRESSIONS.join(", ")}`);
            const text = str(l.text, 220);
            if (!text) throw bad("A line has no text");
            return { character: canonical, emotion: l.emotion, text };
          });
          if (!lines.length) throw bad(`Scene ${i + 1} has no dialogue`);
          const durationSec = Math.min(Math.max(Math.round(Number(s.durationSec) || 8), 3), 30);
          return { number: i + 1, setting: str(s.setting, 200), summary: str(s.summary, 300), durationSec, musicMood: str(s.musicMood, 60), sfx: (Array.isArray(s.sfx) ? s.sfx : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 4), lines };
        });
        if (scenes.length < 2 || scenes.length > 8) throw bad("A script needs 2 to 8 scenes");
        const total = scenes.reduce((n, s) => n + s.durationSec, 0);
        if (total > maxSeconds) throw bad(`The script runs ${total} seconds; the limit is ${maxSeconds}`);
        const allText = scenes.flatMap((s) => [s.summary, ...s.lines.map((l) => l.text)]).join(" ");
        const assessment = assessContent({ text: allText, kind: "fiction", series });
        if (assessment.blocked) throw bad(`The script contains blocked content (${assessment.blockReasons.join(", ")})`);
        return { script: { scenes, totalSeconds: total }, flags: { requiresApproval: assessment.requiresApproval, reasons: assessment.reasons } };
      }, { maxTokens: 3000 });
    },
  };
}
export { SERIES_TEMPLATES };
