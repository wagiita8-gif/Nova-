// Series, characters, relationships, episodes: validation, the character "bible" and starter templates. Pure.
import { validateAppearance, describeAppearance, EXPRESSIONS } from "./characterArt.js";
import { GENRES } from "./brand.js";

export const RELATIONSHIP_KINDS = ["friend", "best_friend", "rival", "partner", "ex", "crush", "sibling", "parent", "child", "grandparent", "classmate", "colleague", "mentor", "enemy", "other"];
export const AUDIENCES = ["general", "young"];
export const EPISODE_STATUSES = ["idea", "outlined", "scripted", "produced", "published"];
export const VOICE_PROVIDERS = ["none", "cloudflare-melotts"];
const bad = (m) => Object.assign(new Error(m), { statusCode: 400 });
const text = (v, max, name, { required = false } = {}) => {
  const s = String(v ?? "").trim();
  if (required && !s) throw bad(`${name} is required`);
  if (s.length > max) throw bad(`${name} is too long (max ${max} characters)`);
  return s;
};
const list = (v, maxItems, maxLen) => (Array.isArray(v) ? v : []).map((x) => String(x ?? "").trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems);
const num = (v, min, max, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback; };
export const slugify = (s) => String(s).toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "series";

export function validateSeries(input = {}) {
  const genre = input.genre || "entertainment";
  if (!GENRES[genre]) throw bad(`Genre must be one of: ${Object.keys(GENRES).join(", ")}`);
  const audience = input.audience || "general";
  if (!AUDIENCES.includes(audience)) throw bad(`Audience must be one of: ${AUDIENCES.join(", ")}`);
  const title = text(input.title, 80, "Title", { required: true });
  return { title, slug: slugify(input.slug || title), genre, audience, premise: text(input.premise, 1000, "Premise"), tone: text(input.tone, 200, "Tone"), styleGuide: text(input.styleGuide, 1500, "Style guide"), contentRating: "PG" };
}

export function validateVoice(input = {}) {
  const provider = input.provider || "none";
  if (!VOICE_PROVIDERS.includes(provider)) throw bad(`Voice provider must be one of: ${VOICE_PROVIDERS.join(", ")}`);
  // pitch (semitones) and speed are applied with FFmpeg in Phase 2 so characters sound different from each other
  return { provider, speaker: text(input.speaker, 40, "Voice speaker") || null, pitch: num(input.pitch, -6, 6, 0), speed: num(input.speed, 0.8, 1.3, 1), notes: text(input.notes, 200, "Voice notes") };
}

export function validateCharacter(input = {}) {
  const p = input.personality || {};
  return {
    name: text(input.name, 40, "Name", { required: true }),
    role: text(input.role, 80, "Role"),
    appearance: validateAppearance(input.appearance || {}),
    personality: { traits: list(p.traits, 8, 40), speech: text(p.speech, 200, "Speech style"), catchphrase: text(p.catchphrase, 100, "Catchphrase"), quirks: text(p.quirks, 200, "Quirks"), goals: text(p.goals, 200, "Goals") },
    voice: validateVoice(input.voice || {}),
    backstory: text(input.backstory, 1000, "Backstory"),
  };
}

export function validateRelationship(input = {}) {
  if (!input.aId || !input.bId) throw bad("Both characters are required");
  if (String(input.aId) === String(input.bId)) throw bad("A character cannot have a relationship with themselves");
  if (!RELATIONSHIP_KINDS.includes(input.kind)) throw bad(`Relationship kind must be one of: ${RELATIONSHIP_KINDS.join(", ")}`);
  return { aId: String(input.aId), bId: String(input.bId), kind: input.kind, description: text(input.description, 300, "Description"), sinceEpisode: input.sinceEpisode === undefined || input.sinceEpisode === null ? null : Math.max(0, Math.floor(num(input.sinceEpisode, 0, 9999, 0))) };
}

export function validateEpisode(input = {}) {
  const number = Math.floor(num(input.number, 1, 9999, NaN));
  if (!Number.isFinite(number)) throw bad("Episode number is required");
  const status = input.status || "idea";
  if (!EPISODE_STATUSES.includes(status)) throw bad(`Status must be one of: ${EPISODE_STATUSES.join(", ")}`);
  return { number, title: text(input.title, 120, "Title", { required: true }), logline: text(input.logline, 400, "Logline"), status };
}

/** The text that keeps AI output consistent with who a character is. */
export function characterBible(c, relationships = [], nameOf = () => "someone") {
  const p = c.personality || {};
  const rel = relationships.filter((r) => r.aId === c.id || r.bId === c.id).map((r) => `${r.kind.replace("_", " ")} of ${nameOf(r.aId === c.id ? r.bId : r.aId)}${r.description ? ` (${r.description})` : ""}`);
  return [
    `${c.name}${c.role ? `, ${c.role}` : ""}.`,
    p.traits?.length ? `Personality: ${p.traits.join(", ")}.` : "",
    p.speech ? `Speaks: ${p.speech}.` : "", p.catchphrase ? `Catchphrase: "${p.catchphrase}".` : "", p.quirks ? `Quirks: ${p.quirks}.` : "", p.goals ? `Wants: ${p.goals}.` : "",
    rel.length ? `Relationships: ${rel.join("; ")}.` : "",
    c.backstory ? `Backstory: ${c.backstory}` : "",
    `Look: ${describeAppearance(c.appearance)}.`,
  ].filter(Boolean).join(" ");
}

// ---------- starter templates (archetypes you can edit; all fictional and family-friendly) ----------
const fruit = (f, extra = {}) => ({ kind: "fruit", fruit: f, ...extra });
const person = (extra) => ({ kind: "person", ...extra });
export const SERIES_TEMPLATES = {
  fruit_drama: {
    series: { title: "Fruit Drama", genre: "entertainment", audience: "general", tone: "comic, over-the-top, warm underneath", premise: "A bowl of fruit with big feelings: friendships, crushes, breakups and make-ups, told as a soap opera.", styleGuide: "Bright colours, fast jokes, every episode ends on a mini cliffhanger. Keep it PG: no real brands, no real people." },
    characters: [
      { name: "Mia Mango", role: "The dramatic romantic", appearance: fruit("mango", { accessory: "bow" }), personality: { traits: ["dramatic", "romantic", "loyal"], speech: "theatrical and breathless", catchphrase: "I cannot even!", goals: "To find a love worthy of a soap opera" } },
      { name: "Benny Banana", role: "The lovable goof", appearance: fruit("banana"), personality: { traits: ["goofy", "forgetful", "kind"], speech: "slangy, jokes constantly", catchphrase: "Wait, what day is it?", goals: "To make everyone laugh" } },
      { name: "Ava Apple", role: "The perfectionist", appearance: fruit("apple", { accessory: "glasses" }), personality: { traits: ["bossy", "organised", "secretly insecure"], speech: "crisp and precise", goals: "To keep the fruit bowl in order" } },
      { name: "Leo Lemon", role: "Sour but loyal best friend", appearance: fruit("lemon", { accessory: "cap" }), personality: { traits: ["sarcastic", "protective", "honest"], speech: "dry one-liners", catchphrase: "That's sour, even for me.", goals: "To protect his friends, grumpily" } },
    ],
    relationships: [[0, 1, "partner", "On and off, mostly off"], [2, 1, "rival", "Ava can't stand his mess"], [3, 0, "best_friend", "Leo has heard every heartbreak"], [2, 3, "friend", ""]],
  },
  school_diaries: {
    series: { title: "School Diaries", genre: "human_story", audience: "young", tone: "gentle, funny, relatable", premise: "Everyday school life: friendships, exams, mix-ups and small victories. Entirely fictional.", styleGuide: "Wholesome. No real people, schools or photos. No romance beyond innocent friendship. Bullying is shown only to be solved kindly." },
    characters: [
      { name: "Zawadi", role: "The curious bookworm", appearance: person({ hair: "curly", skin: "#8d5524", outfit: "#10b981", accessory: "glasses" }), personality: { traits: ["curious", "clever", "a bit shy"], speech: "asks lots of questions", goals: "To win the science fair" } },
      { name: "Baraka", role: "The class clown", appearance: person({ hair: "short", skin: "#5c3a21", outfit: "#f59e0b" }), personality: { traits: ["funny", "impulsive", "big-hearted"], speech: "loud and playful", goals: "To make the whole class laugh" } },
      { name: "Amani", role: "The new student", appearance: person({ hair: "long", skin: "#c68642", outfit: "#6366f1" }), personality: { traits: ["quiet", "observant", "kind"], speech: "soft-spoken", goals: "To make real friends" } },
      { name: "Mr. Otieno", role: "The patient teacher", appearance: person({ hair: "bald", skin: "#5c3a21", outfit: "#334155", accessory: "glasses" }), personality: { traits: ["patient", "dry humour"], speech: "calm, a little formal", goals: "To get through one lesson without chaos" } },
    ],
    relationships: [[0, 1, "best_friend", "Opposites who always help each other"], [2, 0, "classmate", "Zawadi shows Amani around"], [3, 1, "mentor", "Despite the pranks"]],
  },
  life_happens: {
    series: { title: "Life Happens", genre: "human_story", audience: "general", tone: "warm, funny, honest", premise: "A fictional family dealing with everyday life: chores, money jokes, teenagers, grandparents and surprises.", styleGuide: "Authentic and emotional but gentle. No real people. No serious tragedy played for laughs." },
    characters: [
      { name: "Mum", role: "The glue", appearance: person({ hair: "long", skin: "#8d5524", outfit: "#ec4899" }), personality: { traits: ["warm", "overworked", "witty"], speech: "affectionate teasing", goals: "A quiet cup of tea" } },
      { name: "Dad", role: "The optimist", appearance: person({ hair: "short", skin: "#5c3a21", outfit: "#2563eb" }), personality: { traits: ["cheerful", "handy-ish", "dad jokes"], speech: "dad jokes", catchphrase: "How hard can it be?", goals: "To fix it himself" } },
      { name: "Tumaini", role: "The teenager", appearance: person({ hair: "curly", skin: "#c68642", outfit: "#a855f7" }), personality: { traits: ["moody", "creative", "sharp"], speech: "short sarcastic replies", goals: "Independence, and the bathroom" } },
      { name: "Nyanya", role: "The wise grandmother", appearance: person({ hair: "bald", skin: "#8d5524", outfit: "#f59e0b", accessory: "glasses" }), personality: { traits: ["wise", "mischievous"], speech: "proverbs and gentle burns", goals: "To see everyone eat enough" } },
    ],
    relationships: [[0, 1, "partner", "Married, still negotiating the thermostat"], [2, 0, "child", ""], [2, 1, "child", ""], [3, 0, "parent", ""]],
  },
  mystery_files: {
    series: { title: "Mystery Files", genre: "mystery", audience: "general", tone: "atmospheric, suspenseful, clever", premise: "Recurring investigators work through a continuing set of fictional case files, each leaving a thread for the next.", styleGuide: "Noir mood, slow reveals, clues the audience can follow. Entirely fictional: no real crimes, people or places presented as fact." },
    characters: [
      { name: "Inspector Reed", role: "The detective", appearance: { kind: "silhouette" }, personality: { traits: ["methodical", "haunted", "stubborn"], speech: "measured and low", goals: "To close the case that got away" } },
      { name: "Archivist Pell", role: "Keeper of the case files", appearance: person({ hair: "short", skin: "#f1c9a5", outfit: "#475569", accessory: "glasses" }), personality: { traits: ["precise", "nervous", "brilliant memory"], speech: "quotes file numbers", goals: "To keep the archive safe" } },
      { name: "The Informant", role: "Knows more than they say", appearance: { kind: "silhouette", rim: "#a78bfa" }, personality: { traits: ["evasive", "witty"], speech: "riddles", goals: "Unknown" } },
    ],
    relationships: [[0, 1, "colleague", "Pell digs out what Reed needs"], [0, 2, "other", "Reed does not fully trust them"]],
  },
};
export const EXPRESSION_LIST = EXPRESSIONS;
