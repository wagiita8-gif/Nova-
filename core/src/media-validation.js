// Pure image checks and sizing. No database, no native packages, so they are unit-tested anywhere.
export const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export function matchesImageSignature(mimeType, data) {
  if (mimeType === "image/png") return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === "image/jpeg") return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mimeType === "image/webp") return data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
  return false;
}

/** Returns an error message, or null when the image is acceptable. */
export function checkImage(mimeType, data) {
  if (!Buffer.isBuffer(data) || !data.length) return "A valid item ID and image buffer are required";
  if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) return "Unsupported image type";
  if (data.length > MAX_MEDIA_BYTES) return "Image exceeds the 8 MB storage limit";
  if (!matchesImageSignature(mimeType, data)) return "Image content does not match its declared file type";
  return null;
}

const IG_MIN_RATIO = 4 / 5;
const IG_MAX_RATIO = 1.91;

/**
 * Canvas size for the Instagram copy of an image. Instagram accepts aspect ratios from 4:5 to 1.91:1.
 * Inside that range the original shape is kept (no white bars); outside it the image is padded only as far as needed.
 */
export function instagramTargetSize(width, height) {
  if (!(width > 0) || !(height > 0)) return { width: 1080, height: 1080 };
  const ratio = width / height;
  if (ratio >= IG_MIN_RATIO && ratio <= IG_MAX_RATIO) {
    const w = Math.min(1080, width);
    return { width: w, height: Math.max(1, Math.round(w / ratio)) };
  }
  if (ratio < IG_MIN_RATIO) { // too tall: pad the sides to 4:5
    const h = Math.min(1350, height);
    return { width: Math.round(h * IG_MIN_RATIO), height: h };
  }
  const w = Math.min(1080, width); // too wide: pad top and bottom to 1.91:1
  return { width: w, height: Math.round(w / IG_MAX_RATIO) };
}
