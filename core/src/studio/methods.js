// Production methods. Every asset and video carries exactly one, and claims are checked against it.
export const METHODS = {
  template_graphic: { label: "Designed by NOVA", aiImage: false, animated: false, aiFootage: false, available: true },
  ai_image: { label: "AI-generated image", aiImage: true, animated: false, aiFootage: false, available: true },
  puppet_animation: { label: "Animated scene (NOVA characters)", aiImage: false, animated: true, aiFootage: false, available: false },
  assembled_video: { label: "Assembled video (edited)", aiImage: false, animated: false, aiFootage: false, available: false },
  ai_video: { label: "AI-generated video footage", aiImage: false, animated: true, aiFootage: true, available: false },
  uploaded: { label: "Uploaded", aiImage: false, animated: false, aiFootage: false, available: true },
  stock: { label: "Licensed stock", aiImage: false, animated: false, aiFootage: false, available: false },
};
export const isKnownMethod = (m) => Object.prototype.hasOwnProperty.call(METHODS, m);
export const methodLabel = (m) => METHODS[m]?.label || "Unknown method";

const AI_FOOTAGE_CLAIM = /\b(ai|a\.i\.)[- ]?(generated|made|created)\s+(video|footage|film|clip)s?\b|\b(video|footage|clip)s?\s+(generated|made|created)\s+(by|with|using)\s+(an\s+)?ai\b/i;
const AI_IMAGE_CLAIM = /\b(ai|a\.i\.)[- ]?(generated|made|created)\s+(image|art|picture|illustration|photo)s?\b/i;
const ANIMATION_CLAIM = /\banimated\b|\banimation\b/i;

/** Text NOVA publishes must not claim more than the production method supports. */
export function checkCaptionClaims(text, method) {
  const problems = [];
  const t = String(text || "");
  const m = METHODS[method];
  if (AI_FOOTAGE_CLAIM.test(t) && !m?.aiFootage) problems.push(`The text says the video is AI-generated footage, but this was made as "${methodLabel(method)}". Remove the claim.`);
  if (AI_IMAGE_CLAIM.test(t) && !m?.aiImage) problems.push(`The text says the image is AI-generated, but this was made as "${methodLabel(method)}". Remove the claim.`);
  if (ANIMATION_CLAIM.test(t) && !m?.animated) problems.push(`The text calls this animated, but it is "${methodLabel(method)}". Remove the claim.`);
  return problems;
}

/** A method that is not built yet can never be selected, so nothing can be mislabelled by choosing it. */
export function assertMethodAvailable(method) {
  if (!isKnownMethod(method)) throw Object.assign(new Error(`Unknown production method "${method}"`), { statusCode: 400 });
  if (!METHODS[method].available) throw Object.assign(new Error(`"${methodLabel(method)}" is not available in this version yet.`), { statusCode: 400 });
}
