// Pure logic behind the composer form. No React, no browser APIs, so it is unit-tested with `node --test`.
export const parseTags = (text) => [...new Set(String(text || "").split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean))];

export const fullLength = (content) => {
  const tags = parseTags(content.hashtags);
  return (content.caption.trim() + (tags.length ? `\n\n${tags.map((t) => `#${t}`).join(" ")}` : "")).length;
};

/**
 * Build the /api/composer/posts request.
 * In shared mode the first image is uploaded once and the other platforms point at it with { sameAs: index }.
 */
export async function buildTargets({ chosen, sharedMode, shared, custom, plans, readBase64, uploadVideo }) {
  const targets = [];
  let firstUpload = -1;
  for (const [index, platform] of chosen.entries()) {
    const content = sharedMode ? shared : custom[platform] || { caption: "", hashtags: "", file: null, altText: "", assetId: "" };
    const plan = plans[platform] || { scheduleMode: "slot", localAt: "", approve: true };
    const target = {
      platform, caption: content.caption, hashtags: content.hashtags, approve: plan.approve,
      schedule: plan.scheduleMode === "at" ? { mode: "at", localAt: plan.localAt } : { mode: "slot" },
    };
    if (content.assetId) {
      if (platform === "tiktok") throw new Error("TikTok accepts video only. Choose an MP4 or MOV video.");
      target.media = { assetId: content.assetId }; // an approved image from the studio library
    } else if (content.file) {
      if (platform === "tiktok" && !content.file.type.startsWith("video/")) throw new Error("TikTok accepts video only. Choose an MP4 or MOV video.");
      if (sharedMode && firstUpload >= 0) target.media = { sameAs: firstUpload };
      else if (content.file.type.startsWith("video/")) {
        if (!uploadVideo) throw new Error("Video upload is not available in this dashboard build.");
        const uploaded = await uploadVideo(content.file);
        target.media = { videoUploadId: uploaded.uploadId };
        if (sharedMode) firstUpload = index;
      } else {
        target.media = { upload: { mimeType: content.file.type, data: await readBase64(content.file), altText: content.altText || undefined } };
        if (sharedMode) firstUpload = index;
      }
    }
    targets.push(target);
  }
  return targets;
}
