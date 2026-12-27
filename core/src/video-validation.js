export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_TOTAL_VIDEO_STORAGE_BYTES = 250 * 1024 * 1024;
export const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];

/** Validate the container signature and bounded upload size before persisting a video. */
export function checkVideo(mimeType, data) {
  if (!Buffer.isBuffer(data) || !data.length) return "A valid video file is required.";
  if (!ALLOWED_VIDEO_TYPES.includes(mimeType)) return "Use an MP4 or MOV video.";
  if (data.length > MAX_VIDEO_BYTES) return "Video exceeds NOVA's 50 MB upload limit.";
  // MP4 and QuickTime files use an ISO Base Media File Format 'ftyp' box near the start.
  if (data.length < 12 || data.toString("ascii", 4, 8) !== "ftyp") return "The file does not appear to be a valid MP4/MOV video.";
  return null;
}
