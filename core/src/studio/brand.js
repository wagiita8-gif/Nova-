// One consistent NOVA identity; the visual style flexes by genre. "Flexible visual identity, consistent brand identity."
export const BRAND = Object.freeze({
  name: "NOVA Media",
  font: "Inter",
  ink: "#ffffff",
  quality: "Clean layout, generous margins, large legible type, one clear message per image.",
});

export const GENRES = Object.freeze({
  technology: { label: "Technology and AI", bg: ["#070b1f", "#10245a"], accent: "#38bdf8", accent2: "#818cf8", mood: "futuristic, digital, clean" },
  mystery: { label: "Mystery", bg: ["#0b0b10", "#2a1a2e"], accent: "#f59e0b", accent2: "#a78bfa", mood: "atmospheric, suspenseful, noir" },
  entertainment: { label: "Entertainment", bg: ["#ff7a18", "#e11d74"], accent: "#fde047", accent2: "#ffffff", mood: "colourful, energetic, playful" },
  human_story: { label: "Human stories", bg: ["#2b1d16", "#8a5a3c"], accent: "#fcd9b6", accent2: "#ffffff", mood: "warm, authentic, emotional" },
  culture: { label: "Culture and trends", bg: ["#3b0764", "#be185d"], accent: "#f9a8d4", accent2: "#fde68a", mood: "contemporary, expressive, bold" },
  documentary: { label: "Documentary", bg: ["#101820", "#2f4858"], accent: "#e2e8f0", accent2: "#94a3b8", mood: "realistic, editorial, restrained" },
});
export const genreStyle = (g) => GENRES[g] || GENRES.entertainment;
export const escapeXml = (s) => String(s ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));

/** The NOVA mark: a four-point star with an orbit, plus the wordmark. Drawn at (x, y) with the given height. */
export function logoSvg({ x = 0, y = 0, height = 56, color = BRAND.ink, accent = "#38bdf8" } = {}) {
  const s = height / 56;
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="none">
    <path d="M28 4 L33 23 L52 28 L33 33 L28 52 L23 33 L4 28 L23 23 Z" fill="${accent}"/>
    <ellipse cx="28" cy="28" rx="26" ry="9" stroke="${color}" stroke-width="2" opacity="0.55" transform="rotate(-25 28 28)"/>
    <text x="66" y="40" font-family="${BRAND.font}" font-weight="900" font-size="38" letter-spacing="3" fill="${color}">NOVA</text>
  </g>`;
}
