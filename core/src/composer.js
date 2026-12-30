import { randomUUID } from "node:crypto";
import { PLATFORM_RULES, rulesFor, validateTarget } from "./platform-rules.js";
import { checkImage } from "./media-validation.js";
import { MAX_VIDEO_BYTES, MAX_TOTAL_VIDEO_STORAGE_BYTES, ALLOWED_VIDEO_TYPES } from "./video-validation.js";
import { checkCaptionClaims } from "./studio/methods.js";

const MAX_TARGETS = 4;
const LOCKED_JOB_STATES = ["processing", "posted", "needs_review"];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const httpError = (statusCode, message, details) => Object.assign(new Error(message), { statusCode, ...(details ? { details } : {}) });

/**
 * Multi-platform composer. Every platform gets its OWN queue item (a "variant") with its own caption, media,
 * schedule, approval and publishing job. Variants made together share a groupId so the dashboard can show them together.
 * All dependencies are injected so the logic is unit-tested without a database.
 */
export function createComposer({ queue, platforms, scheduler, media, library = null, logEvent = async () => {}, now = () => new Date(), newId = randomUUID }) {
  async function rules() {
    const settings = await scheduler.getScheduleSettings();
    return {
      timezone: settings.timezone,
      platforms: Object.fromEntries(Object.entries(PLATFORM_RULES).map(([name, r]) => [name, {
        ...r, connected: !!platforms[name]?.enabled(), recurringSchedule: !!settings.platforms?.[name]?.enabled && !!settings.platforms?.[name]?.times?.length,
      }])),
      library: !!library,
      video: { supported: true, maxBytes: MAX_VIDEO_BYTES, maxStorageBytes: MAX_TOTAL_VIDEO_STORAGE_BYTES, mimeTypes: ALLOWED_VIDEO_TYPES, formats: { facebook: "Page video", instagram: "Reel", tiktok: "TikTok video" } },
    };
  }

  function decodeUpload(upload) {
    const mimeType = String(upload?.mimeType || "");
    const encoded = String(upload?.data || "");
    if (!encoded || !BASE64.test(encoded)) return { error: "The image data is missing or not valid base64." };
    const data = Buffer.from(encoded, "base64");
    const problem = checkImage(mimeType, data);
    return problem ? { error: problem } : { mimeType, data, altText: upload.altText ? String(upload.altText).slice(0, 300) : null };
  }

  async function createPosts(body = {}) {
    const targets = Array.isArray(body.targets) ? body.targets : [];
    if (!targets.length) throw httpError(400, "Choose at least one platform.");
    if (targets.length > MAX_TARGETS) throw httpError(400, `You can post to at most ${MAX_TARGETS} platforms at once.`);
    const settings = await scheduler.getScheduleSettings();

    // 1. Validate everything first. Nothing is created unless every platform is valid.
    const seen = new Set();
    const prepared = [];
    const details = [];
    for (const [index, target] of targets.entries()) {
      const platform = String(target?.platform || "");
      const errors = [];
      if (seen.has(platform)) errors.push("Each platform can appear only once per post. Create a second post for another version.");
      seen.add(platform);
      if (!platforms[platform]) errors.push(`${platform || "That platform"} is not supported.`);
      else if (!platforms[platform].enabled()) errors.push(`${platform} is not connected.`);

      let mediaPlan = null;
      const m = target?.media;
      if (m && typeof m === "object" && m.upload) {
        const decoded = decodeUpload({ ...m.upload, altText: m.upload.altText || target.altText });
        if (decoded.error) errors.push(decoded.error); else mediaPlan = { kind: "upload", ...decoded };
      } else if (m && typeof m === "object" && m.videoUploadId) {
        if (!media.hasVideoUpload || !(await media.hasVideoUpload(String(m.videoUploadId)))) errors.push("That video upload expired or was not found. Upload the video again.");
        else mediaPlan = { kind: "video-upload", uploadId: String(m.videoUploadId) };
      } else if (m && typeof m === "object" && m.assetId !== undefined) {
        // An image from the studio library. It must be approved, must have a known licence before auto-scheduling,
        // and the text may not claim more than the way it was made supports.
        if (!library) errors.push("The media library is not available.");
        else {
          const asset = await library.getForComposer(String(m.assetId));
          if (!asset) errors.push("That library image was not found.");
          else if (asset.kind !== "image") errors.push("Only images from the library can be used in posts.");
          else if (asset.status !== "approved") errors.push(`Approve "${asset.title || "this image"}" in the library before publishing it.`);
          else if (target.approve === true && (!asset.license || asset.license === "unknown")) errors.push("This image has no recorded licence. Record its licence in the library first, or save the post for review.");
          else { mediaPlan = { kind: "asset", asset }; errors.push(...checkCaptionClaims(target.caption, asset.method)); }
        }
      } else if (m && typeof m === "object" && m.sameAs !== undefined) {
        const source = targets[m.sameAs];
        if (!Number.isInteger(m.sameAs) || m.sameAs === index || !(source?.media?.upload || source?.media?.assetId !== undefined || source?.media?.videoUploadId)) errors.push("\"Same media\" must point to another platform in this post that has an uploaded image or video.");
        else mediaPlan = { kind: "copy", from: m.sameAs };
      } else if (m) errors.push("Unrecognised media. Use an image/video upload, library image or \"same media as\" another platform.");

      const resolveTargetMediaType = (candidate, seen = new Set()) => {
        if (!candidate || seen.has(candidate)) return null;
        seen.add(candidate);
        const candidateMedia = candidate.media;
        if (candidateMedia?.videoUploadId) return "video";
        if (candidateMedia?.upload || candidateMedia?.assetId !== undefined) return "image";
        if (candidateMedia?.sameAs !== undefined && Number.isInteger(candidateMedia.sameAs)) return resolveTargetMediaType(targets[candidateMedia.sameAs], seen);
        return null;
      };
      const mediaType = mediaPlan ? resolveTargetMediaType(target) : null;
      const v = validateTarget(target, { hasMedia: !!mediaPlan, mediaType, now: now(), scheduleSettings: settings, timezone: settings.timezone });
      errors.push(...v.errors);
      if (errors.length) details.push({ index, platform, errors });
      else prepared.push({ index, platform, value: v.value, mediaPlan, mediaType });
    }
    if (details.length) throw httpError(422, "Some platforms need fixing. Nothing was created.", details);

    // 2. Create one item per platform.
    const groupId = newId();
    const title = String(body.title || prepared[0].value.caption).replace(/\s+/g, " ").trim().slice(0, 80) || "Composer post";
    const created = new Map(); // target index -> item
    const rollback = async () => {
      for (const item of created.values()) {
        try { await scheduler.rejectItem(item.id); } catch { /* best effort */ }
        try { await media.deleteMedia(item.id); } catch { /* best effort */ }
      }
      await logEvent("composer_rolled_back", { groupId });
    };
    try {
      for (const p of prepared) {
        const item = await queue.add({
          title, caption: p.value.caption, hashtags: p.value.hashtags, platforms: [p.platform],
          groupId, source: "composer", approved: false, status: "pending",
          scheduleMode: p.value.scheduleMode, ...(p.value.scheduledFor ? { scheduledFor: p.value.scheduledFor } : {}),
        });
        created.set(p.index, item);
      }
      for (const p of prepared) { // library assets, then uploads, then copies, so "same image" always has its source
        if (p.mediaPlan?.kind !== "asset") continue;
        const item = created.get(p.index);
        const descriptor = await library.copyToItem(p.mediaPlan.asset.id, item.id, { platform: p.platform });
        await queue.update(item.id, { media: descriptor });
      }
      for (const p of prepared) {
        if (p.mediaPlan?.kind !== "upload") continue;
        const item = created.get(p.index);
        const asset = await media.saveMedia(item.id, { mimeType: p.mediaPlan.mimeType, data: p.mediaPlan.data, altText: p.mediaPlan.altText || title });
        await queue.update(item.id, { media: { type: "image", mimeType: asset.mimeType, altText: asset.altText } });
      }
      for (const p of prepared) {
        if (p.mediaPlan?.kind !== "video-upload") continue;
        const item = created.get(p.index);
        const asset = await media.consumeVideoUpload(p.mediaPlan.uploadId, item.id);
        await queue.update(item.id, { media: { type: "video", mimeType: asset.mimeType, filename: asset.filename, size: asset.size } });
      }
      for (const p of prepared) {
        if (p.mediaPlan?.kind !== "copy") continue;
        const item = created.get(p.index);
        const sourceItem = created.get(p.mediaPlan.from);
        const sourcePlan = prepared.find((x) => x.index === p.mediaPlan.from)?.mediaPlan;
        if (sourcePlan?.kind === "video-upload" || sourcePlan?.kind === "copy" && sourceItem?.media?.type === "video") {
          const copied = await media.copyVideoMedia(sourceItem.id, item.id);
          if (!copied) throw new Error("The video to copy was not found.");
          await queue.update(item.id, { media: { type: "video", mimeType: copied.mime_type, filename: copied.filename, size: copied.size } });
        } else {
          const copied = await media.copyMedia(sourceItem.id, item.id);
          if (!copied) throw new Error("The image to copy was not found.");
          await queue.update(item.id, { media: { type: "image", mimeType: copied.mime_type, altText: copied.alt_text } });
        }
      }
    } catch (error) {
      await rollback();
      throw error;
    }

    // 3. Approve and schedule where requested. A problem here is reported per platform and does not undo the others.
    const outcomes = [];
    for (const p of prepared) {
      const item = created.get(p.index);
      let error = null;
      if (p.value.approve && p.platform === "tiktok") {
        await queue.update(item.id, { approved: true, status: "awaiting_tiktok_confirmation", scheduling: [{ platform: "tiktok", note: "Video prepared. Review TikTok privacy settings and confirm this post before sending." }] });
      } else if (p.value.approve) {
        try { await scheduler.approveAndSchedule(item.id); } catch (e) { error = e.message; }
      }
      const fresh = (await queue.get(item.id)) || item;
      outcomes.push({
        id: item.id, platform: p.platform, status: fresh.status, scheduleMode: fresh.scheduleMode, scheduledFor: fresh.scheduledFor || null,
        scheduling: fresh.scheduling || null, hasMedia: !!fresh.media, approved: !!fresh.approved, ...(error ? { error } : {}),
      });
    }
    await logEvent("composer_post_created", { groupId, platforms: prepared.map((p) => p.platform), approved: prepared.filter((p) => p.value.approve).length });
    return { groupId, title, items: outcomes };
  }

  async function assertEditable(id) {
    const item = await queue.get(id);
    if (!item) throw httpError(404, "Queue item not found");
    const jobs = await scheduler.getJobsForItem(id);
    if (item.status === "posted" || jobs.some((j) => LOCKED_JOB_STATES.includes(j.status))) {
      throw httpError(409, "This post is being published, was published, or needs review on the platform, so it cannot be edited.");
    }
    return { item, jobs };
  }

  async function editItem(id, patch = {}) {
    const { item, jobs } = await assertEditable(id);
    const settings = await scheduler.getScheduleSettings();
    const scheduleChanged = patch.schedule !== undefined;
    const next = {
      caption: patch.caption !== undefined ? patch.caption : item.caption,
      hashtags: patch.hashtags !== undefined ? patch.hashtags : item.hashtags,
      title: patch.title !== undefined ? String(patch.title).trim().slice(0, 80) || item.title : item.title,
    };
    const schedule = scheduleChanged ? patch.schedule : { mode: "slot" }; // an unchanged schedule is not re-validated
    const problems = [];
    let valid = null;
    for (const platform of item.platforms || []) {
      const v = validateTarget({ platform, caption: next.caption, hashtags: next.hashtags, schedule, approve: scheduleChanged && item.approved === true }, { hasMedia: !!item.media, now: now(), scheduleSettings: settings, timezone: settings.timezone });
      if (!v.ok) problems.push({ platform, errors: v.errors }); else valid = valid || v.value;
    }
    if (problems.length) throw httpError(422, "The changes are not valid. Nothing was saved.", problems);
    await queue.update(id, {
      caption: valid.caption, hashtags: valid.hashtags, title: next.title,
      ...(scheduleChanged ? { scheduleMode: valid.scheduleMode, scheduledFor: valid.scheduledFor } : {}),
    });
    // A caption-only edit keeps the existing publish time. A schedule change (or a post with no active job) re-plans the job.
    if (item.approved && (scheduleChanged || !jobs.some((j) => j.status === "scheduled"))) await scheduler.approveAndSchedule(id);
    await logEvent("queue_item_edited", { id, fields: Object.keys(patch).filter((k) => ["caption", "hashtags", "title", "schedule"].includes(k)) });
    return queue.get(id);
  }

  async function removeMedia(id) {
    const { item } = await assertEditable(id);
    const needsMedia = (item.platforms || []).some((p) => rulesFor(p)?.mediaRequired);
    if (needsMedia && item.approved) throw httpError(409, "Instagram needs media. Upload a replacement instead, or reject the post.");
    await media.deleteMedia(id);
    await queue.update(id, { media: null });
    await logEvent("queue_media_removed", { id });
    return queue.get(id);
  }

  return { rules, createPosts, editItem, removeMedia };
}
