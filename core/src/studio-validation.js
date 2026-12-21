const TYPES = new Set(["series", "campaign", "one_off"]);

function cleanText(value, max, field, required = false) {
  const text = String(value ?? "").trim();
  if (required && !text) {
    const error = new Error(`${field} is required.`);
    error.statusCode = 400;
    throw error;
  }
  if (text.length > max) {
    const error = new Error(`${field} must be ${max} characters or fewer.`);
    error.statusCode = 400;
    throw error;
  }
  return text;
}

function cleanList(value, field, maxItems = 30) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > maxItems) {
    const error = new Error(`${field} must be a list with at most ${maxItems} entries.`);
    error.statusCode = 400;
    throw error;
  }
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      const error = new Error(`${field}[${index}] must be an object.`);
      error.statusCode = 400;
      throw error;
    }
    const result = {};
    for (const [key, max] of Object.entries({ name: 100, title: 160, synopsis: 1800, description: 1200, role: 100, appearance: 500, voice: 300, personality: 500, relationships: 800, title: 160, synopsis: 1800, status: 40, notes: 1800, platform: 40 })) {
      if (entry[key] !== undefined) result[key] = cleanText(entry[key], max, `${field}[${index}].${key}`);
    }
    if (entry.id) result.id = cleanText(entry.id, 80, `${field}[${index}].id`);
    return result;
  });
}

export function validateStudioInput(input, { partial = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    const error = new Error("A project object is required.");
    error.statusCode = 400;
    throw error;
  }
  const out = {};
  if (!partial || input.type !== undefined) {
    const type = cleanText(input.type ?? "series", 20, "type");
    if (!TYPES.has(type)) {
      const error = new Error("type must be series, campaign or one_off.");
      error.statusCode = 400;
      throw error;
    }
    out.type = type;
  }
  if (!partial || input.title !== undefined) out.title = cleanText(input.title, 160, "title", true);
  for (const [key, max] of Object.entries({ premise: 2400, tone: 300, audience: 300, visualStyle: 500, productionNotes: 2400 })) {
    if (!partial || input[key] !== undefined) out[key] = cleanText(input[key], max, key);
  }
  for (const key of ["characters", "episodes"]) {
    if (input[key] !== undefined) out[key] = cleanList(input[key], key, key === "characters" ? 40 : 100);
    else if (!partial) out[key] = [];
  }
  return out;
}

