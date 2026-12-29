// Animation engine: frame(film, time) returns SVG. No server or browser dependencies, no clock, no randomness.
// A film is data: cast, then scenes, then shots. Each shot has a set, a camera and timed events.
import { validateAppearance, EXPRESSIONS } from "./characterArt.js";
import { rigGroup, REST_ARM, THIGH, SHIN } from "./rig.js";

export const FILM_VERSION = 1;
export const WIDTH = 960, HEIGHT = 540, GROUND = 470, SIZE = 0.6;
export const SETS = ["park", "school", "street", "home", "hospital", "office", "workshop"];
export const EVENT_TYPES = ["enter", "walk", "exit", "look", "gesture", "expression", "say"];
export const VOICE_NAMES = ["Achernar", "Achird", "Algenib", "Algieba", "Alnilam", "Aoede", "Autonoe", "Callirrhoe", "Charon", "Despina", "Enceladus", "Erinome", "Fenrir", "Gacrux", "Iapetus", "Kore", "Laomedeia", "Leda", "Orus", "Puck", "Pulcherrima", "Rasalgethi", "Sadachbia", "Sadaltager", "Schedar", "Sulafat", "Umbriel", "Vindemiatrix", "Zephyr", "Zubenelgenubi"];
// [leftShoulder, leftElbow], [rightShoulder, rightElbow], lean, hop. "point" uses the arm on the target's side.
export const GESTURES = {
  wave: { right: [125, 40], shake: 22 },
  point: { point: [88, 2], lean: 4 },
  shrug: { left: [55, 70], right: [55, 70] },
  cheer: { left: [150, 20], right: [150, 20], hop: 28 },
  hips: { left: [65, -125], right: [65, -125] },
  startle: { left: [110, 45], right: [110, 45], hop: 40, lean: -6 },
};
const bad = (m) => Object.assign(new Error(m), { statusCode: 400 });

/** Give every cast member a stable, distinct Gemini voice. Existing assignments win. */
export function ensureDistinctVoices(film) {
  const used = new Set();
  const preferred = ["Kore", "Puck", "Aoede", "Fenrir", "Leda", "Charon"];
  for (let i = 0; i < (film.cast || []).length; i++) {
    const character = film.cast[i];
    if (character.voice && VOICE_NAMES.includes(character.voice) && !used.has(character.voice)) {
      used.add(character.voice);
      continue;
    }
    const next = [...preferred, ...VOICE_NAMES].find((voice) => !used.has(voice));
    if (!next) throw bad(`NOVA supports up to ${VOICE_NAMES.length} characters with distinct voices.`);
    character.voice = next;
    used.add(next);
  }
  return film;
}
const num = (v, name, lo, hi) => { if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw bad(`${name} must be a number from ${lo} to ${hi}.`); return v; };

/** Throws a clear message for anything the engine cannot perform. */
export function validateFilm(film) {
  if (film?.version !== FILM_VERSION) throw bad(`Film version must be ${FILM_VERSION}.`);
  const ids = new Set();
  const assignedVoices = new Set();
  for (const c of film.cast || []) {
    if (!c.id || ids.has(c.id)) throw bad("Every cast member needs a unique id.");
    ids.add(c.id);
    if (c.voice && !VOICE_NAMES.includes(c.voice)) throw bad(`Voice must be one of: ${VOICE_NAMES.join(", ")}.`);
    if (c.voice && assignedVoices.has(c.voice)) throw bad(`Each character needs a different voice. ${c.voice} is already assigned.`);
    if (c.voice) assignedVoices.add(c.voice);
    if (!["fruit", "person", "robot"].includes(validateAppearance(c.appearance).kind)) throw bad("Only fruit, person and robot characters can be animated so far.");
  }
  if (!ids.size || !film.scenes?.length) throw bad("A film needs a cast and at least one scene.");
  for (const scene of film.scenes) {
    for (const [id, p] of Object.entries(scene.start || {})) { if (!ids.has(id)) throw bad(`Unknown character: ${id}`); num(p.x, "Start x", -500, WIDTH + 500); }
    if (!scene.shots?.length) throw bad("Every scene needs at least one shot.");
    const busyUntil = {};
    let offset = 0;
    for (const shot of scene.shots) {
      num(shot.seconds, "Shot seconds", 0.5, 60);
      if (!SETS.includes(shot.set)) throw bad(`Unknown set: ${shot.set}`);
      if (shot.camera) { num(shot.camera.x, "Camera x", 0, WIDTH); num(shot.camera.y, "Camera y", 0, HEIGHT); num(shot.camera.zoom, "Camera zoom", 1, 3); }
      for (const e of [...(shot.events || [])].sort((a, b) => a.at - b.at)) {
        if (!EVENT_TYPES.includes(e.type)) throw bad(`Unknown action: ${e.type}`);
        if (!ids.has(e.who) || !scene.start?.[e.who]) throw bad(`Unknown character in scene: ${e.who}`);
        num(e.at, "Event time", 0, shot.seconds);
        const moves = ["enter", "walk", "exit"].includes(e.type);
        if (moves || e.type === "gesture" || e.type === "say") num(e.dur, "Event duration", 0.2, shot.seconds - e.at + 1e-9);
        if (moves) {
          num(e.to, "Walk target", -500, WIDTH + 500);
          if (offset + e.at < (busyUntil[e.who] || 0)) throw bad(`${e.who} cannot take two walks at once.`);
          busyUntil[e.who] = offset + e.at + e.dur;
        }
        if (e.type === "say" && (typeof e.text !== "string" || !e.text || e.text.length > 90)) throw bad("Dialogue must be 1 to 90 characters.");
        if (e.type === "gesture" && !GESTURES[e.name]) throw bad(`Unknown gesture: ${e.name}`);
        if (e.type === "expression" && !EXPRESSIONS.includes(e.value)) throw bad(`Unknown expression: ${e.value}`);
        if (e.type === "look" && e.target !== "camera" && !ids.has(e.target)) throw bad(`Unknown look target: ${e.target}`);
      }
      offset += shot.seconds;
    }
  }
  return film;
}

const sceneSeconds = (s) => s.shots.reduce((n, x) => n + x.seconds, 0);
export const filmDuration = (film) => film.scenes.reduce((n, s) => n + sceneSeconds(s), 0);

/** All of a scene's events with times measured from the start of the scene, in order. */
export function sceneEvents(scene) {
  let offset = 0;
  return scene.shots.flatMap((shot) => { const list = (shot.events || []).map((e) => ({ ...e, at: e.at + offset })); offset += shot.seconds; return list; }).sort((a, b) => a.at - b.at);
}

const smooth = (p) => { const c = Math.min(1, Math.max(0, p)); return c * c * (3 - 2 * c); };
const mix = (a, b, p) => a + (b - a) * p;

function positionAt(events, startX, t) {
  let x = startX, walking = 0, phase = 0, facing = 1;
  for (const e of events) {
    if (!["enter", "walk", "exit"].includes(e.type) || e.at > t) continue;
    const p = (t - e.at) / e.dur, dist = e.to - x;
    if (p < 1) {
      facing = Math.sign(dist) || 1;
      walking = Math.min(1, (t - e.at) / 0.25, (e.at + e.dur - t) / 0.25);
      phase = (Math.abs(dist) * smooth(p) / 38) * Math.PI;
      return { x: mix(x, e.to, smooth(p)), walking, phase, facing };
    }
    x = e.to;
  }
  return { x, walking, phase, facing };
}

/** Where one character is and what every joint is doing at time t of a scene. */
export function stateAt(scene, id, t, voiceLevel = null) {
  const all = sceneEvents(scene), mine = all.filter((e) => e.who === id), start = scene.start[id];
  const move = positionAt(mine, start.x, t);
  const latest = (type) => mine.filter((e) => e.type === type && e.at <= t).at(-1);
  const expression = latest("expression")?.value || start.expression || "neutral";

  const looking = latest("look");
  let look = 0;
  if (looking && looking.target !== "camera") {
    const other = positionAt(all.filter((e) => e.who === looking.target), scene.start[looking.target].x, t).x;
    look = Math.sign(other - move.x) * 5 * smooth((t - looking.at) / 0.2);
  }
  if (move.walking) look = move.facing * 5;

  const breathe = Math.sin(t * 2.2 + id.length) * 2;
  let left = [REST_ARM[0] + breathe, REST_ARM[1]], right = [REST_ARM[0] + breathe, REST_ARM[1]], lean = 0, hop = 0;
  const w = move.walking, swing = Math.sin(move.phase);
  const legs = [0, Math.PI].map((shift) => {
    const p = move.phase + shift;
    return [-move.facing * Math.sin(p) * 26 * w, move.facing * Math.max(0, Math.cos(p)) * 40 * w];
  });
  left = [left[0] + swing * 20 * w, left[1]];
  right = [right[0] - swing * 20 * w, right[1]];
  lean = move.facing * 4 * w;

  const g = mine.find((e) => e.type === "gesture" && t >= e.at && t < e.at + e.dur);
  if (g) {
    const def = GESTURES[g.name], k = smooth(Math.min((t - g.at) / 0.25, (g.at + g.dur - t) / 0.25));
    const to = (from, target, extra = 0) => [mix(from[0], target[0], k), mix(from[1], target[1] + extra, k)];
    const shake = def.shake ? Math.sin((t - g.at) * 11) * def.shake : 0;
    const rightSide = def.point && look >= 0;
    if (def.left) left = to(left, def.left);
    if (def.right) right = to(right, def.right, shake);
    if (def.point) { if (rightSide) right = to(right, def.point); else left = to(left, def.point); }
    lean += (def.lean || 0) * (def.point && !rightSide ? -1 : 1) * k;
    hop = (def.hop || 0) * Math.abs(Math.sin(Math.PI * Math.min(1, (t - g.at) / 0.6)));
  }
  const blink = (t + id.charCodeAt(0) * 0.37) % 3.1 < 0.14;
  const line = mine.find((e) => e.type === "say" && t >= e.at && t < e.at + e.dur);
  const talking = Boolean(line);
  // The preview uses a readable fallback pulse. Final renders pass the real voice waveform level.
  const previewPulse = talking ? (0.12 + 0.88 * Math.max(0, Math.sin((t - line.at) * 13.5))) : 0;
  const mouthOpen = talking ? Math.max(0, Math.min(1, voiceLevel == null ? previewPulse : voiceLevel)) : 0;
  return { x: move.x, walking: w, facing: move.facing, line: line?.text, expression, mouthOpen, look, lean, hop, left, right, legs, blink };
}

function park() {
  const tree = (x, k) => `<g transform="translate(${x} ${GROUND - 70}) scale(${k})"><rect x="-14" y="-60" width="28" height="130" rx="8" fill="#7a5238"/><circle cy="-100" r="70" fill="#2f8f5b"/><circle cx="-48" cy="-66" r="46" fill="#37a066"/><circle cx="50" cy="-70" r="48" fill="#288052"/></g>`;
  return `<rect x="-600" y="-200" width="2200" height="900" fill="#a9ddf5"/><circle cx="800" cy="90" r="46" fill="#ffd75e"/>` +
    `<path d="M-600 390 Q-100 250 260 360 Q560 260 860 350 Q1200 260 1600 370 L1600 700 L-600 700 Z" fill="#8fcf7d"/>` +
    tree(110, 1) + tree(880, 0.8) +
    `<rect x="-600" y="${GROUND - 55}" width="2200" height="400" fill="#6db65b"/><rect x="-600" y="${GROUND - 14}" width="2200" height="56" fill="#e8cf9b"/>`;
}


function cityBuildings(color = "#c8d4e3") {
  return Array.from({ length: 8 }, (_, i) => { const x = -420 + i * 250, h = 130 + (i % 3) * 55; return `<g><rect x="${x}" y="${GROUND - h - 70}" width="190" height="${h}" rx="8" fill="${color}" stroke="#526174" stroke-width="4"/>${Array.from({length:3},(_,j)=>`<rect x="${x+22+j*52}" y="${GROUND-h-45}" width="28" height="34" rx="3" fill="#9ed8ef"/>`).join("")}</g>`; }).join("");
}
function schoolBus(x, y, scale = 1) {
  return `<g transform="translate(${x} ${y}) scale(${scale})"><rect x="0" y="0" width="230" height="86" rx="14" fill="#f5c842" stroke="#292929" stroke-width="5"/><rect x="15" y="12" width="195" height="32" rx="5" fill="#9bd5e8" stroke="#292929" stroke-width="4"/><path d="M76 12V44 M140 12V44" stroke="#292929" stroke-width="4"/><rect x="16" y="54" width="196" height="12" fill="#272727"/><circle cx="48" cy="86" r="19" fill="#20242b" stroke="#aaa" stroke-width="6"/><circle cx="185" cy="86" r="19" fill="#20242b" stroke="#aaa" stroke-width="6"/><text x="115" y="78" text-anchor="middle" font-size="12" font-weight="900" fill="#222">SCHOOL BUS</text></g>`;
}
function renderSet(name, time = 0) {
  const ground = `<rect x="-600" y="${GROUND-14}" width="2200" height="400" fill="#777f89"/>`;
  if (name === "park") return park();
  if (name === "school") return `<rect x="-600" y="-200" width="2200" height="900" fill="#b9def5"/><rect x="-220" y="150" width="650" height="320" rx="12" fill="#e9b96e" stroke="#74502c" stroke-width="8"/><path d="M-250 160 L105 -15 L470 160Z" fill="#a83f38" stroke="#71352f" stroke-width="8"/><rect x="60" y="310" width="100" height="160" fill="#76523b"/>${Array.from({length:6},(_,i)=>`<rect x="${-170+i*95}" y="220" width="55" height="60" fill="#9bd9f0" stroke="#74502c" stroke-width="5"/>`).join("")}<rect x="-600" y="470" width="2200" height="300" fill="#75a85b"/>${schoolBus(-420 + ((time*24)%1500), 385, .9)}`;
  if (name === "street") return `<rect x="-600" y="-200" width="2200" height="900" fill="#a9d5ef"/>${cityBuildings()}<rect x="-600" y="390" width="2200" height="310" fill="#50545c"/><path d="M-600 535 H1600" stroke="#f8e6a0" stroke-width="8" stroke-dasharray="55 42"/>${schoolBus(-300 + ((time*32)%1450), 420, .85)}`;
  if (name === "home") return `<rect x="-600" y="-200" width="2200" height="900" fill="#e8d9c3"/><rect x="-250" y="75" width="1450" height="395" fill="#f4e8d4" stroke="#9b7956" stroke-width="8"/><path d="M-290 80 L470 -130 L1230 80Z" fill="#a44d3e"/><rect x="100" y="240" width="230" height="230" fill="#8b5e42"/><rect x="480" y="150" width="180" height="135" fill="#a6d7ed" stroke="#9b7956" stroke-width="9"/><rect x="-600" y="470" width="2200" height="300" fill="#9aaf77"/>`;
  if (name === "hospital") return `<rect x="-600" y="-200" width="2200" height="900" fill="#cde7f1"/><rect x="-250" y="60" width="1450" height="410" fill="#f4f7f8" stroke="#8ba8b5" stroke-width="8"/><rect x="365" y="10" width="180" height="160" fill="#e8f2f5" stroke="#8ba8b5" stroke-width="6"/><path d="M455 35 V145 M405 90 H505" stroke="#d94b4b" stroke-width="24"/>${cityBuildings("#dce8ed")}<rect x="-600" y="470" width="2200" height="300" fill="#8da77d"/>`;
  if (name === "office") return `<rect x="-600" y="-200" width="2200" height="900" fill="#dce7ee"/><rect x="-600" y="420" width="2200" height="350" fill="#9b9b9b"/><rect x="-180" y="80" width="1300" height="390" fill="#d9e0e4" stroke="#62717d" stroke-width="8"/>${Array.from({length:5},(_,i)=>`<rect x="${-120+i*230}" y="140" width="170" height="175" fill="#9bd5e8" stroke="#62717d" stroke-width="6"/>`).join("")}`;
  return `<rect x="-600" y="-200" width="2200" height="900" fill="#172334"/><rect x="-600" y="440" width="2200" height="330" fill="#39495a"/><rect x="-260" y="80" width="1450" height="360" rx="18" fill="#26394c" stroke="#6b879b" stroke-width="8"/><g fill="#55d6c2"><circle cx="80" cy="200" r="34"/><rect x="350" y="160" width="210" height="110" rx="10"/><rect x="700" y="160" width="210" height="110" rx="10"/></g>`;
}

function voiceLevelAt(audioClips, who, time) {
  const clip = audioClips.find((item) => item.who === who && time >= item.at && time < item.at + item.envelope.length / 30);
  if (!clip) return null;
  const position = Math.max(0, (time - clip.at) * 30), index = Math.floor(position);
  const a = clip.envelope[index] || 0, b = clip.envelope[Math.min(index + 1, clip.envelope.length - 1)] || a;
  return a + (b - a) * (position - index);
}

/** The picture at `time` seconds. Optional audioClips carry measured voice energy for rendered lip-sync. */
export function frame(film, time, { audioClips = [] } = {}) {
  validateFilm(film);
  const globalTime = Math.max(0, time);
  let t = Math.min(Math.max(0, time), filmDuration(film) - 0.001), i = 0;
  while (t >= sceneSeconds(film.scenes[i])) t -= sceneSeconds(film.scenes[i++]);
  const scene = film.scenes[i];
  let local = t, j = 0;
  while (local >= scene.shots[j].seconds) local -= scene.shots[j++].seconds;
  const cam = scene.shots[j].camera || { x: WIDTH / 2, y: HEIGHT / 2, zoom: 1 };
  const people = film.cast.filter((c) => scene.start[c.id]).map((c) => {
    const hasVoiceTrack = audioClips.some((clip) => clip.who === c.id);
    const measuredLevel = voiceLevelAt(audioClips, c.id, globalTime);
    const s = stateAt(scene, c.id, t, hasVoiceTrack ? (measuredLevel ?? 0) : null), feet = 345 + THIGH + SHIN + 14;
    return `<g data-who="${c.id.replace(/[^\w-]/g, "")}"><ellipse cx="${s.x.toFixed(2)}" cy="${GROUND + 6}" rx="${(72 - s.hop * 0.6).toFixed(2)}" ry="10" fill="#000" opacity=".18"/><g transform="translate(${(s.x - 200 * SIZE).toFixed(2)} ${(GROUND - feet * SIZE).toFixed(2)}) scale(${SIZE})">${rigGroup(c.appearance, s)}</g></g>`;
  }).join("");
  const esc = (v) => String(v).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const captionItems = film.cast.filter((c) => scene.start[c.id]).map((c) => ({ c, line: stateAt(scene, c.id, t).line })).filter((x) => x.line);
  const captions = captionItems.map(({ c, line }, n) => {
    const label = `${c.name || c.id}: ${line}`;
    const words = label.split(/\s+/), rows = []; let row = "";
    for (const word of words) { if ((row + " " + word).trim().length > 48 && row) { rows.push(row); row = word; } else row = (row ? row + " " : "") + word; }
    if (row) rows.push(row);
    const y0 = HEIGHT - 24 - n * (rows.length * 25 + 10);
    return `<g><rect x="${WIDTH / 2 - 390}" y="${y0 - rows.length * 24}" width="780" height="${rows.length * 25 + 14}" rx="12" fill="#080d18" opacity=".78"/>${rows.map((text, i) => `<text x="${WIDTH / 2}" y="${y0 - (rows.length - i - 1) * 25}" text-anchor="middle" font-size="19" font-weight="600" font-family="sans-serif" fill="#fff">${esc(text)}</text>`).join("")}</g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><g transform="translate(${WIDTH / 2} ${HEIGHT / 2}) scale(${cam.zoom}) translate(${-cam.x} ${-cam.y})">${renderSet(scene.shots[j].set, globalTime)}${people}</g>${captions}</svg>`;
}
