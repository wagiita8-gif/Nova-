// One prompt -> a validated film. AI drafts are normalized to the Studio's supported character vocabulary.
import { validateFilm, ensureDistinctVoices, SETS } from "./film.js";
import { DEMO_FILM } from "./demo-film.js";
import { chatWithHistory } from "../brain.js";
import { EXPRESSIONS, FRUITS, ACCESSORIES, HAIR_STYLES, KINDS, validateAppearance } from "./characterArt.js";

function normalizeAppearance(input = {}) {
  input = input && typeof input === "object" ? input : {};
  const kind = KINDS.includes(input.kind) ? input.kind : "fruit";
  const accessory = ACCESSORIES.includes(input.accessory) ? input.accessory : "none";
  if (kind === "fruit") {
    const fruit = FRUITS.includes(input.fruit) ? input.fruit : "apple";
    return validateAppearance({ ...input, kind, fruit, accessory });
  }
  if (kind === "person") {
    const hair = HAIR_STYLES.includes(input.hair) ? input.hair : "short";
    return validateAppearance({ ...input, kind, hair, accessory });
  }
  return validateAppearance({ ...input, kind, accessory });
}

/** Repair only unsupported visual labels; preserve the model's story, cast and choreography. */
export function normalizeFilmDraft(film) {
  if (!film || !Array.isArray(film.cast) || !Array.isArray(film.scenes)) return film;
  film.cast = film.cast.map((character) => ({
    ...character,
    appearance: normalizeAppearance(character.appearance || {}),
  }));
  film.scenes = film.scenes.map((scene) => ({
    ...scene,
    start: Object.fromEntries(Object.entries(scene.start || {}).map(([id, start]) => [
      id,
      { ...start, expression: EXPRESSIONS.includes(start?.expression) ? start.expression : "neutral" },
    ])),
    shots: (scene.shots || []).map((shot) => ({
      ...shot,
      events: (shot.events || []).map((event) => event.type === "expression" && !EXPRESSIONS.includes(event.value)
        ? { ...event, value: "neutral" }
        : event),
    })),
  }));
  return film;
}

export async function directFilm(prompt, ask = chatWithHistory) {
  const system = `Reply with JSON only: an animated film in exactly the format of this example. Give each cast member a distinct "voice" chosen from these supported prebuilt voices: Achernar, Achird, Algenib, Algieba, Alnilam, Aoede, Autonoe, Callirrhoe, Charon, Despina, Enceladus, Erinome, Fenrir, Gacrux, Iapetus, Kore, Laomedeia, Leda, Orus, Puck, Pulcherrima, Rasalgethi, Sadachbia, Sadaltager, Schedar, Sulafat, Umbriel, Vindemiatrix, Zephyr, Zubenelgenubi.
Every cast member MUST speak at least once in the film. Every scene MUST contain spoken dialogue events of the form {"who","type":"say","at","dur","text"}; text must be under 90 characters and the duration must leave enough time to speak it. Do not create an action-only or silent film. Use fruit, person or robot characters. Choose an appropriate set for each shot from: ${SETS.join(", ")}. Robots use kind "robot". Allowed fruit: ${FRUITS.join(", ")}. Allowed hair: ${HAIR_STYLES.join(", ")}. Allowed expressions: ${EXPRESSIONS.join(", ")}. Create 2 to 4 scenes. Example: ${JSON.stringify(DEMO_FILM)}`;

  let request = prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await ask([{ role: "user", content: request }], { system });
    let film;
    try { film = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)); }
    catch { throw Object.assign(new Error("The AI did not return a usable film. Try again."), { statusCode: 502 }); }
    film = validateFilm(ensureDistinctVoices(normalizeFilmDraft(film)));
    const speakers = new Set(film.scenes.flatMap((scene) => scene.shots.flatMap((shot) => (shot.events || []).filter((event) => event.type === "say").map((event) => event.who))));
    const missing = film.cast.filter((character) => !speakers.has(character.id));
    const silentScenes = film.scenes.map((scene, index) => ({ scene, number: index + 1 }))
      .filter(({ scene }) => !scene.shots.some((shot) => (shot.events || []).some((event) => event.type === "say")));
    if (!missing.length && !silentScenes.length) return film;
    if (attempt === 1) {
      const details = [...missing.map((c) => c.name || c.id), ...silentScenes.map(({ number }) => `scene ${number}`)];
      throw Object.assign(new Error(`The AI left out spoken dialogue for ${details.join(", ")}. Please try directing the film again.`), { statusCode: 502 });
    }
    request = `${prompt}\n\nCorrection: the previous draft omitted spoken lines for ${missing.map((c) => c.name || c.id).join(", ") || "one or more scenes"}. Rewrite the complete film. Every character must speak, and every scene must contain at least one say event.`;
  }
  throw Object.assign(new Error("The AI could not create a film with dialogue. Try again."), { statusCode: 502 });
}
