// NOVA character kit: parametric vector characters. The same appearance + expression always produces the exact same
// drawing, so a character looks identical in every episode and on every platform. Because the art is layered vector,
// Phase 2 can animate it (movement, expression swaps, mouth driven by audio). Design box: 400 x 500.
import { escapeXml as esc, BRAND } from "./brand.js";

export const EXPRESSIONS = ["neutral", "happy", "sad", "angry", "surprised", "wink", "love", "worried"];
export const FRUITS = ["apple", "banana", "mango", "pear", "lemon", "strawberry", "orange"];
export const POSES = ["standing", "waving", "pointing", "walking"];
const POSE_FOR = { happy: "waving", wink: "pointing", love: "waving" };
export const KINDS = ["fruit", "person", "robot", "silhouette"];
export const ACCESSORIES = ["none", "glasses", "bow", "cap"];
export const HAIR_STYLES = ["short", "long", "curly", "bald"];

const FRUIT_DEFAULTS = {
  apple: { body: "#e53935", accent: "#43a047" }, banana: { body: "#fdd835", accent: "#8d6e63" }, mango: { body: "#fb8c00", accent: "#2e7d32" },
  pear: { body: "#aed581", accent: "#6d4c41" }, lemon: { body: "#fff176", accent: "#7cb342" }, strawberry: { body: "#ec407a", accent: "#2e7d32" }, orange: { body: "#ff9800", accent: "#388e3c" },
};
const SHAPES = {
  apple: { d: "M200 178 C120 140 55 215 72 305 C88 402 150 448 200 428 C250 448 312 402 328 305 C345 215 280 140 200 178 Z", face: { x: 200, y: 290, s: 55 } },
  pear: { d: "M200 120 C165 120 152 190 122 250 C80 322 92 425 200 445 C308 425 320 322 278 250 C248 190 235 120 200 120 Z", face: { x: 200, y: 320, s: 52 } },
  lemon: { d: "M62 292 C80 205 145 158 200 158 C255 158 320 205 338 292 C320 382 255 424 200 424 C145 424 80 382 62 292 Z", face: { x: 200, y: 292, s: 62 } },
  orange: { d: "M200 155 C275 155 335 215 335 292 C335 369 275 430 200 430 C125 430 65 369 65 292 C65 215 125 155 200 155 Z", face: { x: 200, y: 292, s: 58 } },
  strawberry: { d: "M200 438 C118 405 78 335 88 255 C98 192 150 172 200 188 C250 172 302 192 312 255 C322 335 282 405 200 438 Z", face: { x: 200, y: 282, s: 52 } },
  mango: { d: "M88 305 C76 192 168 148 242 175 C322 205 335 312 282 382 C228 452 108 432 88 305 Z", face: { x: 205, y: 300, s: 56 } },
  banana: { d: "M118 118 C82 245 112 385 248 448 C305 472 345 430 305 398 C238 346 222 268 232 150 C236 108 128 92 118 118 Z", face: { x: 196, y: 295, s: 40 } },
};
const SKINS = ["#f1c9a5", "#e0ac7e", "#c68642", "#8d5524", "#5c3a21", "#ffdbb0"];
const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v, fallback) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);
const bad = (m) => Object.assign(new Error(m), { statusCode: 400 });

/** Validate and complete an appearance. Unknown values are rejected, never guessed. */
export function validateAppearance(input = {}) {
  const kind = input.kind || "fruit";
  if (!KINDS.includes(kind)) throw bad(`Appearance kind must be one of: ${KINDS.join(", ")}`);
  const accessory = input.accessory || "none";
  if (!ACCESSORIES.includes(accessory)) throw bad(`Accessory must be one of: ${ACCESSORIES.join(", ")}`);
  const out = { kind, accessory, ink: hex(input.ink, "#1b1b2f") };
  if (kind === "fruit") {
    const fruit = input.fruit || "apple";
    if (!FRUITS.includes(fruit)) throw bad(`Fruit must be one of: ${FRUITS.join(", ")}`);
    const d = FRUIT_DEFAULTS[fruit];
    Object.assign(out, { fruit, body: hex(input.body, d.body), accent: hex(input.accent, d.accent) });
  } else if (kind === "person") {
    const hair = input.hair || "short";
    if (!HAIR_STYLES.includes(hair)) throw bad(`Hair must be one of: ${HAIR_STYLES.join(", ")}`);
    Object.assign(out, { skin: hex(input.skin, SKINS[0]), hair, hairColor: hex(input.hairColor, "#2b1b12"), outfit: hex(input.outfit, "#3b82f6") });
  } else if (kind === "robot") Object.assign(out, { body: hex(input.body, "#64748b"), accent: hex(input.accent, "#22d3ee"), eye: hex(input.eye, "#a5f3fc") });
  else Object.assign(out, { coat: hex(input.coat, "#14161f"), rim: hex(input.rim, "#f59e0b") });
  return out;
}

/** A short text description, used to keep AI prompts about the same character consistent. */
export function describeAppearance(a) {
  const v = validateAppearance(a);
  if (v.kind === "fruit") return `a cartoon ${v.fruit} character with a ${v.fruit === "banana" ? "curved " : "round "}${v.fruit} body in ${v.body}${v.accessory !== "none" ? ` wearing ${v.accessory === "glasses" ? "round glasses" : `a ${v.accessory}`}` : ""}, big expressive eyes`;
  if (v.kind === "person") return `a flat-style cartoon person with ${v.hair} ${v.hairColor} hair, skin ${v.skin}, wearing ${v.outfit}${v.accessory !== "none" ? ` and ${v.accessory}` : ""}`;
  if (v.kind === "robot") return "a friendly humanoid robot with a metallic body, glowing cyan details and expressive face";
  return "a noir silhouette figure in a dark coat with glowing eyes and a warm rim light";
}

const stroke = (c, w = 6) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

function brows(cx, cy, s, ink, kind) {
  const L = cx - s, R = cx + s, y = cy - 32;
  if (kind === "angry") return `<path d="M${L - 16} ${y - 10} L${L + 14} ${y + 4}" ${stroke(ink)}/><path d="M${R + 16} ${y - 10} L${R - 14} ${y + 4}" ${stroke(ink)}/>`;
  if (kind === "worried" || kind === "sad") return `<path d="M${L - 16} ${y + 4} L${L + 14} ${y - 10}" ${stroke(ink)}/><path d="M${R + 16} ${y + 4} L${R - 14} ${y - 10}" ${stroke(ink)}/>`;
  if (kind === "surprised") return `<path d="M${L - 14} ${y - 12} Q${L} ${y - 24} ${L + 14} ${y - 12}" ${stroke(ink, 5)}/><path d="M${R - 14} ${y - 12} Q${R} ${y - 24} ${R + 14} ${y - 12}" ${stroke(ink, 5)}/>`;
  return "";
}
const eye = (x, y, r, ink, px = 0, py = 0, pr = 7) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r + 2}" fill="#fff" stroke="${ink}" stroke-width="4"/><circle cx="${x + px}" cy="${y + py}" r="${pr}" fill="${ink}"/><circle cx="${x + px + 2}" cy="${y + py - 2}" r="2.2" fill="#fff"/>`;
const heart = (x, y, k = 1) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 8 C-22 -8 -14 -26 0 -14 C14 -26 22 -8 0 8 Z" fill="#e11d48"/>`;

function eyes(cx, cy, s, ink, e, blink = false, look = 0) {
  const L = cx - s, R = cx + s;
  if (blink) return [L, R].map((x) => `<path class="blink" d="M${x - 14} ${cy} Q${x} ${cy + 9} ${x + 14} ${cy}" ${stroke(ink)}/>`).join("");
  const closedHappy = (x) => `<path d="M${x - 14} ${cy + 5} Q${x} ${cy - 15} ${x + 14} ${cy + 5}" ${stroke(ink)}/>`;
  switch (e) {
    case "happy": return closedHappy(L) + closedHappy(R);
    case "wink": return eye(L, cy, 15, ink, 2 + look, 1) + closedHappy(R);
    case "love": return heart(L, cy) + heart(R, cy);
    case "surprised": return eye(L, cy, 20, ink, 0 + look, 0, 5) + eye(R, cy, 20, ink, 0 + look, 0, 5);
    case "sad": return eye(L, cy, 15, ink, 0 + look, 6) + eye(R, cy, 15, ink, 0 + look, 6);
    case "angry": return eye(L, cy, 15, ink, 4 + look, 2) + eye(R, cy, 15, ink, -4 + look, 2);
    case "worried": return eye(L, cy, 14, ink, 0 + look, -2, 6) + eye(R, cy, 14, ink, 0 + look, -2, 6);
    default: return eye(L, cy, 16, ink, 2 + look, 1) + eye(R, cy, 16, ink, 2 + look, 1);
  }
}
function mouth(cx, y, ink, e, mouthOpen = 0) {
  const opening = Math.max(0, Math.min(1, Number(mouthOpen) || 0));
  if (opening > 0.04) {
    const h = 3 + opening * 25;
    const half = 13 + opening * 13;
    return `<path d="M${cx - 27} ${y - 3} Q${cx} ${y - 10 - h} ${cx + 27} ${y - 3} Q${cx} ${y + h + 9} ${cx - 27} ${y - 3} Z" fill="#7a1f2b" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/><path d="M${cx - half} ${y + h * 0.55} Q${cx} ${y + h + 3} ${cx + half} ${y + h * 0.55}" fill="none" stroke="#f87171" stroke-width="${Math.max(2, opening * 5)}" stroke-linecap="round"/>`;
  }
  switch (e) {
    case "happy": return `<path d="M${cx - 30} ${y - 8} Q${cx} ${y + 38} ${cx + 30} ${y - 8} Z" fill="#7a1f2b" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/><path d="M${cx - 16} ${y + 14} Q${cx} ${y + 24} ${cx + 16} ${y + 14}" fill="#f87171"/>`;
    case "sad": return `<path d="M${cx - 24} ${y + 12} Q${cx} ${y - 14} ${cx + 24} ${y + 12}" ${stroke(ink)}/>`;
    case "angry": return `<path d="M${cx - 22} ${y + 8} Q${cx} ${y - 8} ${cx + 22} ${y + 8}" ${stroke(ink)}/>`;
    case "surprised": return `<ellipse cx="${cx}" cy="${y + 6}" rx="13" ry="18" fill="#7a1f2b" stroke="${ink}" stroke-width="4"/>`;
    case "wink": return `<path d="M${cx - 22} ${y} Q${cx + 6} ${y + 24} ${cx + 28} ${y - 8}" ${stroke(ink)}/>`;
    case "love": return `<path d="M${cx - 24} ${y - 4} Q${cx} ${y + 28} ${cx + 24} ${y - 4}" ${stroke(ink)}/>`;
    case "worried": return `<path d="M${cx - 24} ${y + 4} Q${cx - 12} ${y - 8} ${cx} ${y + 4} T${cx + 24} ${y + 4}" ${stroke(ink, 5)}/>`;
    default: return `<path d="M${cx - 18} ${y} L${cx + 18} ${y}" ${stroke(ink)}/>`;
  }
}
function face(cx, cy, s, ink, e, k = 1, blink = false, look = 0, mouthOpen = 0) {
  const inner = faceInner(cx, cy, s, ink, e, blink, look, mouthOpen);
  return k === 1 ? inner : `<g transform="translate(${cx} ${cy}) scale(${k}) translate(${-cx} ${-cy})">${inner}</g>`;
}
function faceInner(cx, cy, s, ink, e, blink, look, mouthOpen = 0) {
  const blush = e === "happy" || e === "love" || e === "wink" ? `<circle cx="${cx - s - 18}" cy="${cy + 30}" r="13" fill="#fb7185" opacity=".45"/><circle cx="${cx + s + 18}" cy="${cy + 30}" r="13" fill="#fb7185" opacity=".45"/>` : "";
  return `${blush}${brows(cx, cy, s, ink, e)}${eyes(cx, cy, s, ink, e, blink, look)}${mouth(cx, cy + 62, ink, e, mouthOpen)}`;
}
function accessory(a, cx, cy, s, top, ink) {
  if (a === "glasses") return `<g ${stroke(ink, 5)}><circle cx="${cx - s}" cy="${cy}" r="26"/><circle cx="${cx + s}" cy="${cy}" r="26"/><path d="M${cx - s + 26} ${cy} L${cx + s - 26} ${cy}"/></g>`;
  if (a === "bow") return `<g transform="translate(${cx + 40} ${top + 8})"><path d="M0 0 L-38 -22 L-38 22 Z M0 0 L38 -22 L38 22 Z" fill="#ec4899" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/><circle r="9" fill="#be185d" stroke="${ink}" stroke-width="3"/></g>`;
  if (a === "cap") return `<g><path d="M${cx - 70} ${top + 30} Q${cx} ${top - 46} ${cx + 70} ${top + 30} Z" fill="#2563eb" stroke="${ink}" stroke-width="4"/><path d="M${cx + 20} ${top + 26} Q${cx + 80} ${top + 18} ${cx + 96} ${top + 38} L${cx + 20} ${top + 38} Z" fill="#1d4ed8" stroke="${ink}" stroke-width="4"/></g>`;
  return "";
}
function fruitTop(f, c) {
  const leaf = (x, y, rot) => `<ellipse cx="${x}" cy="${y}" rx="32" ry="14" transform="rotate(${rot} ${x} ${y})" fill="${c.accent}" stroke="#00000033" stroke-width="3"/>`;
  const stem = (x1, y1, x2, y2) => `<path d="M${x1} ${y1} Q${(x1 + x2) / 2 + 8} ${(y1 + y2) / 2 - 10} ${x2} ${y2}" stroke="#6d4c41" stroke-width="9" stroke-linecap="round" fill="none"/>`;
  switch (f) {
    case "apple": return stem(200, 182, 212, 132) + leaf(238, 140, -25);
    case "pear": return stem(200, 124, 206, 84) + leaf(232, 96, -20);
    case "orange": return stem(200, 158, 202, 138) + leaf(228, 142, -30);
    case "mango": return stem(205, 168, 214, 128) + leaf(242, 138, -25);
    case "lemon": return `<ellipse cx="58" cy="292" rx="14" ry="10" fill="${c.body}" stroke="#00000033" stroke-width="3"/><ellipse cx="342" cy="292" rx="14" ry="10" fill="${c.body}" stroke="#00000033" stroke-width="3"/>` + leaf(236, 160, -20);
    case "strawberry": return `<path d="M200 192 L158 160 L188 176 L200 142 L212 176 L242 160 Z" fill="${c.accent}" stroke="#00000033" stroke-width="3" stroke-linejoin="round"/>`;
    case "banana": return `<path d="M118 118 C124 100 150 96 160 108 L148 128 Z" fill="${c.accent}"/>`;
    default: return "";
  }
}
function fruitSeeds(f) {
  if (f !== "strawberry") return "";
  return [[150, 250], [250, 250], [130, 300], [270, 300], [170, 360], [230, 360], [200, 400], [200, 230]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="6" fill="#fde68a" opacity=".9"/>`).join("");
}

// Left and right edge of each fruit body, where the arms attach (unscaled body coordinates).
export const SIDES = { apple: [72, 328], pear: [100, 300], lemon: [66, 334], orange: [68, 332], strawberry: [90, 310], mango: [92, 320], banana: [112, 238] };
function limbs(a, pose) {
  const [l, r] = SIDES[a.fruit].map((x) => Math.round(x * 0.78 + 44));
  const L = l + 16, R = r - 16, y = 260;
  const line = (d) => `<path d="${d}" ${stroke(a.ink, 12)}/>`;
  const hand = (x, hy) => `<circle cx="${x}" cy="${hy}" r="17" fill="#fff" stroke="${a.ink}" stroke-width="5"/>`;
  const shoe = (x, sy, dir) => `<ellipse cx="${x + dir * 12}" cy="${sy}" rx="28" ry="15" fill="${a.accent}" stroke="${a.ink}" stroke-width="5"/>`;
  const down = (x, dir) => line(`M${x} ${y} Q${x + dir * 50} ${y + 20} ${x + dir * 46} ${y + 80}`) + hand(x + dir * 46, y + 80);
  const left = down(L, -1);
  const right = pose === "waving" ? line(`M${R} ${y} Q${R + 60} ${y} ${R + 56} ${y - 80}`) + hand(R + 56, y - 80)
    : pose === "pointing" ? line(`M${R} ${y} L${R + 72} ${y - 16}`) + hand(R + 72, y - 16) : down(R, 1);
  const legs = pose === "walking"
    ? line("M175 330 Q160 400 120 450") + shoe(120, 455, -1) + line("M225 330 Q255 395 270 462") + shoe(270, 468, 1)
    : line("M172 330 L164 462") + shoe(164, 468, -1) + line("M228 330 L236 462") + shoe(236, 468, 1);
  return legs + left + right;
}

/** A fruit's body, face and accessory without limbs, in the 400 x 500 design box. Shared by stills and the animation rig. */
export function fruitBody(a, e, { blink = false, look = 0, mouthOpen = 0 } = {}) {
  const sh = SHAPES[a.fruit];
  const body = `<path d="${sh.d}" fill="${a.body}" stroke="#00000040" stroke-width="5" stroke-linejoin="round"/><ellipse cx="${sh.face.x - sh.face.s - 18}" cy="${sh.face.y - 70}" rx="26" ry="14" fill="#fff" opacity=".28" transform="rotate(-30 ${sh.face.x - sh.face.s - 18} ${sh.face.y - 70})"/>`;
  return `<g transform="translate(44 30) scale(0.78)">${fruitTop(a.fruit, a)}${body}${fruitSeeds(a.fruit)}${face(sh.face.x, sh.face.y, sh.face.s, a.ink, e, 1.25, blink, look, mouthOpen)}${accessory(a.accessory, sh.face.x, sh.face.y, sh.face.s, a.fruit === "banana" ? 120 : 160, a.ink)}</g>`;
}
const fruitGroup = (a, e, pose, blink) => `${limbs(a, pose)}${fruitBody(a, e, { blink })}`;
function hairBack(a) {
  if (a.hair === "long") return `<path d="M92 235 Q80 120 200 112 Q320 120 308 235 L318 372 Q300 360 296 310 L104 310 Q100 360 82 372 Z" fill="${a.hairColor}"/>`;
  if (a.hair === "curly") return [[110, 170], [150, 128], [200, 112], [250, 128], [290, 170], [100, 225], [300, 225]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="44" fill="${a.hairColor}"/>`).join("");
  return "";
}
function hairFront(a) {
  if (a.hair === "short" || a.hair === "long") return `<path d="M100 220 Q96 118 200 118 Q304 118 300 220 Q272 168 200 168 Q128 168 100 220 Z" fill="${a.hairColor}"/>`;
  if (a.hair === "curly") return `<path d="M104 205 Q150 150 200 160 Q250 150 296 205 Q250 175 200 182 Q150 175 104 205 Z" fill="${a.hairColor}"/>`;
  return "";
}
/** Person head and torso for the jointed animation rig. Arms and legs are supplied by rig.js. */
export function personBody(a, e, { blink = false, look = 0, mouthOpen = 0 } = {}) {
  return `<g transform="translate(44 30) scale(0.78)">${hairBack(a)}
    <path d="M112 372 Q118 350 154 340 L246 340 Q282 350 288 372 L310 450 L90 450 Z" fill="${a.outfit}" stroke="#00000030" stroke-width="4"/>
    <rect x="176" y="308" width="48" height="58" rx="14" fill="${a.skin}" stroke="#00000030" stroke-width="3"/>
    <circle cx="102" cy="240" r="17" fill="${a.skin}" stroke="#00000030" stroke-width="3"/><circle cx="298" cy="240" r="17" fill="${a.skin}" stroke="#00000030" stroke-width="3"/>
    <circle cx="200" cy="236" r="100" fill="${a.skin}" stroke="#00000030" stroke-width="4"/>
    ${hairFront(a)}${face(200, 244, 42, a.ink, e, 1, blink, look, mouthOpen)}${accessory(a.accessory, 200, 244, 42, 126, a.ink)}</g>`;
}
function personGroup(a, e, blink) { return personBody(a, e, { blink }); }

/** A dedicated friendly humanoid robot with articulated limbs supplied by rig.js. */
export function robotBody(a, e, { blink = false, look = 0, mouthOpen = 0 } = {}) {
  const eyeY = 230, eye = (x) => blink ? `<path d="M${x-18} ${eyeY} H${x+18}" stroke="${a.eye}" stroke-width="9" stroke-linecap="round"/>` : `<ellipse cx="${x}" cy="${eyeY}" rx="17" ry="22" fill="${a.eye}"/><circle cx="${x+look}" cy="${eyeY}" r="7" fill="#10202d"/>`;
  return `<g><rect x="145" y="330" width="110" height="42" rx="14" fill="${a.accent}"/><rect x="105" y="340" width="190" height="125" rx="30" fill="${a.body}" stroke="${a.accent}" stroke-width="8"/><rect x="125" y="365" width="150" height="70" rx="15" fill="#263746"/><circle cx="200" cy="245" r="112" fill="${a.body}" stroke="${a.accent}" stroke-width="9"/><rect x="82" y="225" width="28" height="48" rx="12" fill="${a.accent}"/><rect x="290" y="225" width="28" height="48" rx="12" fill="${a.accent}"/>${eye(160)}${eye(240)}<path d="M170 300 Q200 ${300+mouthOpen*22} 230 300" fill="none" stroke="${a.eye}" stroke-width="8" stroke-linecap="round"/><circle cx="200" cy="110" r="12" fill="${a.accent}"/><path d="M200 110 V135" stroke="${a.accent}" stroke-width="8"/></g>`;
}

function silhouetteGroup(a, e) {
  const eyeShape = (x) => ({ angry: `<path d="M${x - 14} ${252} L${x + 12} ${262} L${x + 14} ${270} L${x - 12} ${264} Z" fill="#fff"/>`, surprised: `<ellipse cx="${x}" cy="262" rx="13" ry="16" fill="#fff"/>`, happy: `<path d="M${x - 13} 266 Q${x} 248 ${x + 13} 266" ${stroke("#fff", 5)}/>`, sad: `<ellipse cx="${x}" cy="266" rx="12" ry="8" fill="#fff"/>`, worried: `<ellipse cx="${x}" cy="262" rx="11" ry="13" fill="#fff"/>` }[e] || `<ellipse cx="${x}" cy="262" rx="12" ry="9" fill="#fff"/>`);
  return `<path d="M70 500 Q74 352 200 338 Q326 352 330 500 Z" fill="${a.coat}" stroke="${a.rim}" stroke-width="4"/>
    <path d="M150 346 L200 430 L250 346 Z" fill="#0a0b11"/>
    <circle cx="200" cy="250" r="90" fill="#0d0f17" stroke="${a.rim}" stroke-width="4"/>
    <ellipse cx="200" cy="168" rx="124" ry="22" fill="#12141d" stroke="${a.rim}" stroke-width="4"/><path d="M118 166 Q120 92 200 88 Q280 92 282 166 Z" fill="#12141d" stroke="${a.rim}" stroke-width="4"/><path d="M124 150 L276 150" stroke="${a.rim}" stroke-width="8" opacity=".7"/>
    ${eyeShape(160)}${eyeShape(240)}`;
}

/** An SVG fragment for one character at a position and scale. Safe to embed in any larger SVG. */
export function characterGroup(appearance, { expression = "neutral", pose = null, x = 0, y = 0, scale = 1, blink = false } = {}) {
  if (!EXPRESSIONS.includes(expression)) throw bad(`Expression must be one of: ${EXPRESSIONS.join(", ")}`);
  const a = validateAppearance(appearance);
  const move = POSES.includes(pose) ? pose : POSE_FOR[expression] || "standing";
  const inner = a.kind === "fruit" ? fruitGroup(a, expression, move, blink) : a.kind === "person" ? personGroup(a, expression, blink) : a.kind === "robot" ? robotBody(a, expression, { blink }) : silhouetteGroup(a, expression);
  return `<g transform="translate(${x} ${y}) scale(${scale})">${inner}</g>`;
}

export function characterSvg(appearance, { expression = "neutral", width = 400, height = 500, background = null } = {}) {
  const bg = background ? `<rect width="${width}" height="${height}" fill="${esc(background)}"/>` : "";
  const sx = width / 400, sy = height / 500, scale = Math.min(sx, sy);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bg}${characterGroup(appearance, { expression, x: (width - 400 * scale) / 2, y: (height - 500 * scale) / 2, scale })}</svg>`;
}

/** All eight expressions in one image: the character's "expression sheet". */
export function expressionSheetSvg(appearance, { name = "", background = "#0f172a" } = {}) {
  const cellW = 260, cellH = 360, cols = 4, W = cols * cellW, H = 2 * cellH + 90;
  const cells = EXPRESSIONS.map((ex, i) => {
    const cx = (i % cols) * cellW, cy = 90 + Math.floor(i / cols) * cellH;
    return `<g>${characterGroup(appearance, { expression: ex, x: cx + 25, y: cy, scale: 0.55 })}<text x="${cx + cellW / 2}" y="${cy + 335}" text-anchor="middle" font-family="${BRAND.font}" font-weight="700" font-size="22" fill="#cbd5e1">${esc(ex)}</text></g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${esc(background)}"/><text x="40" y="58" font-family="${BRAND.font}" font-weight="900" font-size="40" fill="#fff">${esc(name || "Expression sheet")}</text>${cells}</svg>`;
}
