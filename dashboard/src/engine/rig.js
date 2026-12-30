// Jointed fruit rig: legs, arms and body are separate parts that turn around pivot points. Pure functions only.
import { fruitBody, personBody, robotBody, validateAppearance, SIDES } from "./characterArt.js";

export const UPPER = 55, FORE = 55, THIGH = 62, SHIN = 62, HIP_Y = 345, SHOULDER_Y = 260;
const r = (n) => Math.round(n * 100) / 100;
const cos = (deg) => Math.cos((deg * Math.PI) / 180);

/** Arm angles in degrees: [shoulder, elbow], 0 = hanging down, positive = away from the body. */
export const REST_ARM = [32, -18];

/** How far the lowest foot is above the ground line. The whole body drops by this much, so nobody floats. */
export function legDrop(legs) {
  return THIGH + SHIN - Math.max(...legs.map(([hip, knee]) => THIGH * cos(hip) + SHIN * cos(hip + knee)));
}

export function rigGroup(appearance, pose = {}) {
  const a = validateAppearance(appearance);
  if (!["fruit", "person", "robot"].includes(a.kind)) throw new Error("Only fruit, person and robot characters have an animation rig so far.");
  const { expression = "neutral", blink = false, look = 0, mouthOpen = 0, lean = 0, hop = 0, facing = 1, left = REST_ARM, right = REST_ARM, legs = [[0, 0], [0, 0]] } = pose;
  const [l, rt] = a.kind === "fruit" ? SIDES[a.fruit].map((x) => x * 0.78 + 44) : [132, 268];
  const limbColor = a.kind === "person" ? a.skin : a.kind === "robot" ? a.body : a.ink;
  const shoeColor = a.kind === "person" ? a.ink : a.kind === "robot" ? a.body : a.accent;
  const bone = (len) => `<path d="M0 0 L0 ${len}" fill="none" stroke="${limbColor}" stroke-width="12" stroke-linecap="round"/>`;
  const limb = (x, y, up, low, len1, len2, end) =>
    `<g transform="translate(${r(x)} ${y}) rotate(${r(up)})">${bone(len1)}<g transform="translate(0 ${len1}) rotate(${r(low)})">${bone(len2)}${end}</g></g>`;
  const shoe = `<ellipse cx="${12 * facing}" cy="${SHIN}" rx="28" ry="15" fill="${shoeColor}" stroke="${a.ink}" stroke-width="5"/>`;
  const hand = `<circle cy="${FORE}" r="17" fill="${a.kind === "person" ? a.skin : "#fff"}" stroke="${a.ink}" stroke-width="5"/>`;
  const arm = (x, side, [s, e]) => limb(x, SHOULDER_Y, -side * s, -side * e, UPPER, FORE, hand);
  const drop = legDrop(legs) - hop;
  const body = a.kind === "fruit" ? fruitBody(a, expression, { blink, look, mouthOpen }) : a.kind === "person" ? personBody(a, expression, { blink, look, mouthOpen }) : robotBody(a, expression, { blink, look, mouthOpen });
  return `<g transform="translate(0 ${r(drop)})">` +
    legs.map(([hip, knee], i) => limb(i ? 228 : 172, HIP_Y, hip, knee, THIGH, SHIN, shoe)).join("") +
    `<g transform="rotate(${r(lean)} 200 ${HIP_Y})">${body}${arm(l + 16, -1, left)}${arm(rt - 16, 1, right)}</g></g>`;
}
