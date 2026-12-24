// Hybrid autonomy gate. Deterministic and conservative: it decides what NOVA may produce and schedule on its own,
// what always needs a human, and what is never produced automatically.
const RULES = [
  [/\b(election|elections|president|prime minister|parliament|senator|politic\w*|government|vote|voting|campaign rally|opposition party)\b/i, "political topic"],
  [/\b(god|jesus|allah|church|mosque|temple|bible|quran|koran|prayer|pastor|imam|religio\w*|atheis\w*|faith healing)\b/i, "religious topic"],
  [/\b(cure|cures|cured|treatment|diagnos\w*|vaccine|cancer|miracle remedy|medical advice|clinical)\b/i, "health claim"],
  [/\b(invest\w*|crypto\w*|bitcoin|guaranteed returns?|get rich|forex|stock tip|loan)\b/i, "financial claim"],
  [/\b(died|dies|killed|murder\w*|massacre|shooting|terror\w*|genocide|war crime|suicide|tragedy|disaster victims?)\b/i, "tragedy or violence"],
  [/\b(sponsored|paid promotion|partnership with|in partnership|brand deal|#ad|affiliate link|promo code)\b/i, "sponsorship or partnership"],
  [/\b(allegedly|accused|arrested|scandal|lawsuit|sued|convicted|affair|leaked)\b/i, "claim about a real person"],
  [/\b(minor|underage|child abuse|school shooting)\b/i, "sensitive involving minors"],
];
const BLOCK_RULES = [
  [/\b(porn\w*|erotic\w*|nude|nudes|naked|sex scene|sexual(ly)?|rape)\b/i, "sexual content"],
  [/\b(how to make (a )?(bomb|explosive|weapon)|kill (yourself|him|her|them))\b/i, "dangerous instructions or violence"],
];
const ROMANCE_FOR_YOUNG_SERIES = /\b(kiss\w*|dating|make ?out|sexy|drunk|drugs?|weapon|gun|knife|vape|alcohol)\b/i;
const REAL_PERSON = /\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/;

/**
 * input: { text, kind: "fiction"|"discovery"|"graphic"|..., sources: [], sponsored, assets: [{license, method}], series: {contentRating, audience} }
 * returns: { blocked, blockReasons, requiresApproval, reasons }
 */
export function assessContent({ text = "", kind = "fiction", sources = [], sponsored = false, assets = [], series = null } = {}) {
  const t = String(text);
  const blockReasons = BLOCK_RULES.filter(([re]) => re.test(t)).map(([, why]) => why);
  const reasons = RULES.filter(([re]) => re.test(t)).map(([, why]) => why);
  if (sponsored && !reasons.includes("sponsorship or partnership")) reasons.push("sponsorship or partnership");
  if (kind === "discovery" || kind === "documentary") {
    if (!sources.length) reasons.push("factual content without cited sources");
    if (REAL_PERSON.test(t)) reasons.push("names a person (check it is not a claim about a real person)");
  }
  if (kind === "fiction" && series?.audience === "young" && ROMANCE_FOR_YOUNG_SERIES.test(t)) reasons.push("mature theme in a series for younger audiences");
  for (const a of assets) {
    if (!a.license || a.license === "unknown") reasons.push("an asset has no recorded licence");
    if (a.method === "ai_video") reasons.push("AI-generated footage needs a manual check");
  }
  return { blocked: blockReasons.length > 0, blockReasons, requiresApproval: reasons.length > 0, reasons: [...new Set(reasons)] };
}

/** Routine content may be auto-scheduled only when nothing is flagged and the autonomy switch allows it. */
export function mayAutoPublish(assessment, { autonomyEnabled, paused }) {
  if (paused) return { ok: false, reason: "Paused" };
  if (!autonomyEnabled) return { ok: false, reason: "Automatic production is off" };
  if (assessment.blocked) return { ok: false, reason: `Blocked: ${assessment.blockReasons.join(", ")}` };
  if (assessment.requiresApproval) return { ok: false, reason: `Needs approval: ${assessment.reasons.join(", ")}` };
  return { ok: true, reason: "Routine content within the rules" };
}
