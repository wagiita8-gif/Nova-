// One prompt -> a validated film.
import { validateFilm, ensureDistinctVoices } from "./film.js";
import { DEMO_FILM } from "./demo-film.js";
import { chatWithHistory } from "../brain.js";

export async function directFilm(prompt, ask = chatWithHistory) {
  const system = `Reply with JSON only: an animated film in exactly the format of this example. Give each cast member a distinct "voice" chosen from these supported prebuilt voices: Achernar, Achird, Algenib, Algieba, Alnilam, Aoede, Autonoe, Callirrhoe, Charon, Despina, Enceladus, Erinome, Fenrir, Gacrux, Iapetus, Kore, Laomedeia, Leda, Orus, Puck, Pulcherrima, Rasalgethi, Sadachbia, Sadaltager, Schedar, Sulafat, Umbriel, Vindemiatrix, Zephyr, Zubenelgenubi. Add dialogue events {"who","type":"say","at","dur","text"} (text under 90 characters). Fruit or person characters and the "park" set. 2 to 4 scenes. Example: ${JSON.stringify(DEMO_FILM)}`;
  const reply = await ask([{ role: "user", content: prompt }], { system });
  let film;
  try { film = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)); }
  catch { throw Object.assign(new Error("The AI did not return a usable film. Try again."), { statusCode: 502 }); }
  return validateFilm(ensureDistinctVoices(film));
}
