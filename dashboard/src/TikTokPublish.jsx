import { useState } from "react";

export function TikTokPublish({ item, call, setNotice }) {
  const [open, setOpen] = useState(false);
  const [draftConsent, setDraftConsent] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
  const [draftError, setDraftError] = useState("");
  const [creator, setCreator] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [videoDuration, setVideoDuration] = useState(null);
  const [privacy, setPrivacy] = useState("");
  const [title, setTitle] = useState("");
  const [consent, setConsent] = useState(false);
  const [musicConfirmed, setMusicConfirmed] = useState(false);
  const [allowComment, setAllowComment] = useState(false);
  const [allowDuet, setAllowDuet] = useState(false);
  const [allowStitch, setAllowStitch] = useState(false);
  const [commercialContent, setCommercialContent] = useState(false);
  const [yourBrand, setYourBrand] = useState(false);
  const [brandedContent, setBrandedContent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [existingPublishId, setExistingPublishId] = useState("");
  const [existingStatus, setExistingStatus] = useState(null);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [existingError, setExistingError] = useState("");

  const checkExistingPublish = async () => {
    const publishId = existingPublishId.trim();
    if (!publishId || checkingExisting) return;
    setCheckingExisting(true);
    setExistingError("");
    setExistingStatus(null);
    try {
      const result = await call("/api/platforms/tiktok/publish-status", "POST", { publishId });
      setExistingStatus(result);
    } catch (err) {
      setExistingError(err.message || "Could not retrieve TikTok publish status.");
    } finally {
      setCheckingExisting(false);
    }
  };

  const sendDraftToInbox = async () => {
    if (!draftConsent || draftBusy || item.tiktokDraft?.publishId) return;
    setDraftBusy(true);
    setDraftError("");
    setDraftStatus("Sending the finished video to your TikTok inbox…");
    try {
      const result = await call(`/api/platforms/tiktok/upload-draft/${encodeURIComponent(item.id)}`, "POST", { consent: true });
      setDraftStatus(result.note || `TikTok draft status: ${result.status || "PROCESSING"}`);
      setNotice(result.note || "TikTok received the draft request.");
    } catch (err) {
      setDraftError(err.message || "Could not send the video to your TikTok inbox.");
      setDraftStatus("");
      setNotice(err.message || "TikTok inbox upload failed.");
    } finally {
      setDraftBusy(false);
    }
  };

  const review = async () => {
    setBusy(true);
    setError("");
    try {
      const [data, preview] = await Promise.all([
        call("/api/platforms/tiktok/creator-info", "POST", {}),
        call(`/api/platforms/tiktok/preview/${encodeURIComponent(item.id)}`, "POST", {})
      ]);
      if (!data.privacy_level_options?.length) throw new Error("TikTok did not return any privacy options.");
      if (!preview.url) throw new Error("NOVA could not prepare a video preview.");
      setCreator(data);
      setPreviewUrl(preview.url);
      setVideoDuration(null);
      // TikTok requires the creator to make an explicit privacy selection; never preselect one.
      setPrivacy("");
      const tags = Array.isArray(item.hashtags)
        ? item.hashtags.map((tag) => String(tag).startsWith("#") ? String(tag) : `#${tag}`).join(" ")
        : "";
      setTitle([item.caption || item.title || "", tags].filter(Boolean).join(" ").slice(0, 2200));
      setConsent(false);
      setMusicConfirmed(false);
      setAllowComment(false);
      setAllowDuet(false);
      setAllowStitch(false);
      setCommercialContent(false);
      setYourBrand(false);
      setBrandedContent(false);
      setStatus("");
      setOpen(true);
    } catch (err) {
      setError(err.message || "Could not load TikTok publishing options.");
      setNotice(err.message || "Could not load TikTok publishing options.");
    } finally { setBusy(false); }
  };

  const publish = async () => {
    if (!consent || !musicConfirmed || !privacy || busy || !title.trim()) return;
    if (commercialContent && !yourBrand && !brandedContent) return;
    if (privacy === "SELF_ONLY" && brandedContent) return;
    setBusy(true);
    setError("");
    setStatus("Sending video URL to TikTok…");
    try {
      let result = await call(`/api/platforms/tiktok/publish/${encodeURIComponent(item.id)}`, "POST", {
        consent: true,
        privacyLevel: privacy,
        title: title.trim(),
        disableComment: !allowComment || !!creator.comment_disabled,
        disableDuet: !allowDuet || !!creator.duet_disabled,
        disableStitch: !allowStitch || !!creator.stitch_disabled,
        brandOrganicToggle: commercialContent && yourBrand,
        brandContentToggle: commercialContent && brandedContent
      });
      setStatus(`TikTok received the video URL. Status: ${result.status || "PROCESSING"}`);
      if (result.status === "PUBLISH_COMPLETE") {
        setStatus("Published — TikTok confirmed this video is live.");
        setNotice("TikTok confirmed the video was published.");
        setBusy(false);
        return;
      }
      if (!result.publishId) {
        setStatus(result.note || "TikTok accepted the request, but did not return a publish ID.");
        setBusy(false);
        return;
      }
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const latest = await call("/api/platforms/tiktok/publish-status", "POST", { publishId: result.publishId });
        const nextStatus = latest.status || "PROCESSING";
        setStatus(`TikTok processing: ${nextStatus}`);
        if (nextStatus === "PUBLISH_COMPLETE") {
          setStatus("Published — TikTok confirmed this video is live.");
          setNotice("TikTok confirmed the video was published.");
          setBusy(false);
          return;
        }
        if (["FAILED", "SEND_TO_USER_INBOX_FAILED"].includes(nextStatus)) {
          const reason = latest.fail_reason || latest.error_message || latest.error_code || "TikTok did not provide a failure reason.";
          throw new Error(`TikTok reported ${nextStatus}: ${reason} (publish ID: ${result.publishId}). Check Activity → TikTok status checks for the full response.`);
        }
      }
      setStatus("TikTok is still processing this video. Keep this panel open; NOVA has not sent a second request.");
      setNotice("TikTok is still processing. Check the status here before retrying.");
    } catch (err) {
      setError(err.message || "TikTok publishing failed. Check the Activity log for details.");
      setNotice(err.message || "TikTok publishing failed.");
      setStatus("Publishing did not complete.");
    } finally { setBusy(false); }
  };

  const durationLimit = Number(creator?.max_video_post_duration_sec || 0);
  const durationAllowed = durationLimit > 0 && videoDuration !== null && videoDuration <= durationLimit;
  const canPublish = consent && musicConfirmed && !!privacy && !!title.trim() && durationAllowed
    && (!commercialContent || yourBrand || brandedContent)
    && !(privacy === "SELF_ONLY" && brandedContent) && !busy;

  return <>
    <div className="card">
      <h3>Check an existing TikTok attempt</h3>
      <p>Enter a publish ID from an earlier attempt. This checks TikTok's status only; it does not upload or publish again.</p>
      <label> TikTok publish ID
        <input value={existingPublishId} onChange={(event) => setExistingPublishId(event.target.value)} placeholder="v_pub_url~v2-…" disabled={checkingExisting} />
      </label>
      <button className="line" disabled={!existingPublishId.trim() || checkingExisting} onClick={checkExistingPublish}>
        {checkingExisting ? "Checking TikTok…" : "Check status only"}
      </button>
      {existingError && <p role="alert">{existingError}</p>}
      {existingStatus && <div className="line" role="status">
        <b>Status: {existingStatus.status || "Unknown"}</b>
        {existingStatus.fail_reason && <p>Failure reason: {existingStatus.fail_reason}</p>}
        {existingStatus.error_code && <p>Error code: {existingStatus.error_code}</p>}
        {existingStatus.publicaly_available_post_id && <p>Post ID: {existingStatus.publicaly_available_post_id}</p>}
      </div>}
    </div>
    <div className="card">
      <h3>Send to TikTok inbox as a draft</h3>
      <p><b>{item.title}</b></p>
      <p>{item.caption}</p>
      <p>NOVA can send the finished video to your TikTok inbox. You will receive an inbox notification and finish the caption, privacy and final publishing inside TikTok. This does not publish the video automatically.</p>
      {item.tiktokDraft?.publishId
        ? <p role="status">Draft request already submitted · {item.tiktokDraft.status || "Status unknown"} · NOVA will not send a duplicate.</p>
        : <>
            <label className="row"><input type="checkbox" checked={draftConsent} disabled={draftBusy} onChange={(event) => setDraftConsent(event.target.checked)} /> I reviewed this video and authorize NOVA to send it to my TikTok inbox as a draft. I will finish publishing in TikTok.</label>
            <button className="go" disabled={!draftConsent || draftBusy} onClick={sendDraftToInbox}>{draftBusy ? "Sending draft…" : "Send video to TikTok inbox"}</button>
          </>}
      {draftStatus && <p role="status" aria-live="polite">{draftStatus}</p>}
      {draftError && <p role="alert">{draftError}</p>}
    </div>
    <button className="line" disabled={busy} onClick={review}>{busy ? "Loading TikTok…" : "Review & publish to TikTok"}</button>
    {open && creator && <div className="card">
      <h3>Review TikTok video</h3>
      <p>Account: @{creator.creator_username || creator.creator_nickname || "connected account"}</p>
      <b>Video preview</b>
      <p>{item.title}</p>
      {previewUrl && <video controls playsInline preload="metadata" src={previewUrl} onLoadedMetadata={(event) => setVideoDuration(event.currentTarget.duration)} style={{ width: "100%", maxHeight: 360 }} />}
      {videoDuration === null && <small>Loading video details… publishing unlocks after TikTok's duration limit can be checked.</small>}
      {videoDuration !== null && durationLimit > 0 && videoDuration > durationLimit && <p role="alert">This video is {Math.ceil(videoDuration)} seconds; TikTok allows up to {durationLimit} seconds for this account. Replace it with a shorter video before publishing.</p>}
      <label>Post title, caption and hashtags
        <textarea rows={4} maxLength={2200} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label>Privacy setting
        <select value={privacy} disabled={busy} onChange={(event) => setPrivacy(event.target.value)}>
          <option value="">Choose a privacy setting…</option>
          {creator.privacy_level_options.map((option) => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <fieldset className="line">
        <legend>Allow interactions (off by default)</legend>
        <label><input type="checkbox" checked={allowComment} disabled={busy || !!creator.comment_disabled} onChange={(event) => setAllowComment(event.target.checked)} /> Allow comments</label>
        <label><input type="checkbox" checked={allowDuet} disabled={busy || !!creator.duet_disabled} onChange={(event) => setAllowDuet(event.target.checked)} /> Allow Duet</label>
        <label><input type="checkbox" checked={allowStitch} disabled={busy || !!creator.stitch_disabled} onChange={(event) => setAllowStitch(event.target.checked)} /> Allow Stitch</label>
      </fieldset>
      <fieldset className="line">
        <legend>Commercial content disclosure</legend>
        <label><input type="checkbox" checked={commercialContent} disabled={busy} onChange={(event) => { setCommercialContent(event.target.checked); if (!event.target.checked) { setYourBrand(false); setBrandedContent(false); } }} /> This post promotes myself, a brand, product or service</label>
        {commercialContent && <>
          <label><input type="checkbox" checked={yourBrand} disabled={busy} onChange={(event) => setYourBrand(event.target.checked)} /> Your brand / my own business</label>
          <label><input type="checkbox" checked={brandedContent} disabled={busy || privacy === "SELF_ONLY"} onChange={(event) => setBrandedContent(event.target.checked)} /> Branded content / another brand</label>
          {privacy === "SELF_ONLY" && <small>Branded content cannot use the private “Only me” setting. Choose a public/friends option if that disclosure applies.</small>}
        </>}
      </fieldset>
      <label className="row"><input type="checkbox" checked={musicConfirmed} disabled={busy} onChange={(event) => setMusicConfirmed(event.target.checked)} /> By posting, I agree to TikTok's Music Usage Confirmation.</label>
      <label className="row"><input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} /> I reviewed this video and caption and authorize NOVA to send it to TikTok with the selected settings.</label>
      <small>TikTok may take a few minutes to process the video after upload.</small>
      <div className="row"><button className="go" disabled={!canPublish} onClick={publish}>{busy ? "Sending…" : "Confirm & publish"}</button><button disabled={busy} onClick={() => setOpen(false)}>Close</button></div>
      {status && <p className="line" role="status" aria-live="polite">{status}</p>}
      {error && <p className="line" role="alert">{error}</p>}
    </div>}
  </>;
}
