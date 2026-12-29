import { getInstagramMediaUrl, getInstagramVideoUrl } from "../media.js";
import { countHashtags } from "../platform-rules.js";
import { addMetaAppSecretProof } from "./meta-auth.js";

const VERSION = process.env.FB_API_VERSION || "v27.0";
const graph = (path) => `https://graph.facebook.com/${VERSION}/${path}`;
const configured = () => process.env.INSTAGRAM_ENABLED === "true"
  && !!process.env.INSTAGRAM_ACCOUNT_ID
  && !!process.env.FB_PAGE_ID
  && !!process.env.FB_PAGE_TOKEN;

function captionFor(item) {
  const hashtags = (item.hashtags || []).map((tag) => {
    const clean = String(tag || "").trim().replace(/^#+/, "");
    return clean ? `#${clean}` : "";
  }).filter(Boolean).join(" ");
  return [String(item.caption || "").trim(), hashtags].filter(Boolean).join("\n\n").slice(0, 2200);
}

async function graphRequest(path, { method = "GET", body } = {}) {
  const url = addMetaAppSecretProof(new URL(graph(path)), process.env.FB_PAGE_TOKEN);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.FB_PAGE_TOKEN}`,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
    },
    body: body ? new URLSearchParams(body) : undefined,
    signal: AbortSignal.timeout(method === "GET" ? 20000 : 60000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Instagram Graph API request failed (${response.status})`);
    error.graph = data?.error || null;
    error.status = response.status;
    throw error;
  }
  return data;
}

async function verifyLinkedAccount() {
  const page = await graphRequest(`${encodeURIComponent(process.env.FB_PAGE_ID)}?fields=id,name,instagram_business_account{id,username}`);
  const linked = page.instagram_business_account;
  if (!linked?.id) throw new Error("The configured Facebook Page has no linked Instagram professional account.");
  if (String(linked.id) !== String(process.env.INSTAGRAM_ACCOUNT_ID)) {
    throw new Error(`The Page is linked to Instagram account ${linked.username || linked.id}, but INSTAGRAM_ACCOUNT_ID is set to a different account.`);
  }
  const account = await graphRequest(`${encodeURIComponent(process.env.INSTAGRAM_ACCOUNT_ID)}?fields=id,username,media_count`);
  return { page: { id: page.id, name: page.name }, account: { id: account.id, username: account.username, mediaCount: account.media_count } };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default {
  name: "instagram",
  mode: "api",
  unavailableReason: "Instagram requires INSTAGRAM_ENABLED=true, INSTAGRAM_ACCOUNT_ID, FB_PAGE_ID and the existing FB_PAGE_TOKEN.",
  enabled: configured,
  async check() {
    if (!this.enabled()) return { ok: false, note: this.unavailableReason };
    try {
      const result = await verifyLinkedAccount();
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, note: error.message };
    }
  },
  async post(item) {
    if (!this.enabled()) return { ok: false, permanent: true, note: this.unavailableReason };
    if (!item?.id) return { ok: false, permanent: true, note: "Instagram publishing requires a valid NOVA queue item." };
    if (item.media?.type !== "video") {
      return { ok: false, permanent: true, note: "NOVA's Instagram publishing is video-only. Attach a finished MP4 Reel before scheduling; image-only posts are not published." };
    }

    const caption = captionFor(item);
    const tagCount = countHashtags(caption);
    if (tagCount > 30) return { ok: false, permanent: true, note: `Instagram allows at most 30 hashtags; this post has ${tagCount}. Edit it and try again.` };

    if (item.media?.type === "video") {
      let videoUrl;
      try { videoUrl = await getInstagramVideoUrl(item.id); }
      catch (error) { return { ok: false, permanent: true, note: error.message }; }
      if (!videoUrl) return { ok: false, permanent: true, note: "Instagram Reels publishing requires an attached MP4 or MOV video." };
      let container;
      try {
        container = await graphRequest(`${encodeURIComponent(process.env.INSTAGRAM_ACCOUNT_ID)}/media`, {
          method: "POST", body: { media_type: "REELS", video_url: videoUrl, caption, share_to_feed: "true" }
        });
      } catch (error) { return { ok: false, note: error.message, permanent: error.status >= 400 && error.status < 500 }; }
      if (!container.id) return { ok: false, permanent: true, note: "Instagram did not return a Reel container ID." };
      // Reels are processed asynchronously. Poll at a conservative interval, staying below NOVA's 5-minute stale-job guard.
      let ready = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt > 0) await wait(55_000);
        let status;
        try { status = await graphRequest(`${encodeURIComponent(container.id)}?fields=status_code,status`); }
        catch (error) { return { ok: false, permanent: false, note: `Could not check Instagram Reel processing status (${error.message}). Nothing was published; it will be retried.` }; }
        if (status.status_code === "FINISHED") { ready = true; break; }
        if (status.status_code === "ERROR" || status.status_code === "EXPIRED") return { ok: false, permanent: true, note: `Instagram could not process this Reel (${status.status_code}).` };
      }
      if (!ready) return { ok: false, permanent: false, note: "Instagram is still processing this Reel. It was not published; NOVA will retry later." };
      try {
        const published = await graphRequest(`${encodeURIComponent(process.env.INSTAGRAM_ACCOUNT_ID)}/media_publish`, { method: "POST", body: { creation_id: container.id } });
        if (!published.id) return { ok: false, note: "Instagram did not confirm a published Reel ID.", uncertain: true };
        return { ok: true, id: published.id, containerId: container.id, note: "Reel published to the connected Instagram account." };
      } catch (error) { return { ok: false, note: error.message, uncertain: true }; }
    }

    let imageUrl;
    try { imageUrl = await getInstagramMediaUrl(item.id); }
    catch (error) { return { ok: false, permanent: true, note: error.message }; }
    if (!imageUrl) return { ok: false, permanent: true, note: "Instagram Feed publishing requires an image or Reel video." };

    let container;
    try {
      container = await graphRequest(`${encodeURIComponent(process.env.INSTAGRAM_ACCOUNT_ID)}/media`, {
        method: "POST",
        body: { image_url: imageUrl, caption, ...(item.media?.altText ? { alt_text: String(item.media.altText).slice(0, 1000) } : {}) }
      });
    } catch (error) {
      return { ok: false, note: error.message, permanent: error.status >= 400 && error.status < 500 };
    }
    if (!container.id) return { ok: false, note: "Instagram did not return a media container ID.", permanent: true };

    // Meta processes the image after container creation. Confirm it is ready before publishing.
    let ready = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      let status;
      try { status = await graphRequest(`${encodeURIComponent(container.id)}?fields=status_code`); }
      catch (error) {
        // Nothing has been published yet, so a failed status check is safe to retry (it is not an uncertain outcome).
        return { ok: false, permanent: false, note: `Could not check Instagram's processing status (${error.message}). Nothing was published; it will be retried.` };
      }
      if (status.status_code === "FINISHED") { ready = true; break; }
      if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
        return { ok: false, note: `Instagram could not process the image (${status.status_code}).`, permanent: true };
      }
      if (attempt < 5) await wait(2000);
    }
    if (!ready) return { ok: false, note: "Instagram is still processing the image. The post was not published; try again after checking the queue.", permanent: false };

    // If this request times out after Meta receives it, the scheduler must mark the result for review, not blindly retry.
    const published = await graphRequest(`${encodeURIComponent(process.env.INSTAGRAM_ACCOUNT_ID)}/media_publish`, {
      method: "POST", body: { creation_id: container.id }
    });
    if (!published.id) return { ok: false, note: "Instagram did not confirm a published media ID.", uncertain: true };
    return { ok: true, id: published.id, containerId: container.id, note: "Image post published to the connected Instagram account." };
  }
};
