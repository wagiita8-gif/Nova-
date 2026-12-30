import { useState } from "react";

export function TikTokPublish({ item, call, setNotice }) {
  const [open, setOpen] = useState(false);
  const [creator, setCreator] = useState(null);
  const [privacy, setPrivacy] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const review = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await call("/api/platforms/tiktok/creator-info", "POST", {});
      if (!data.privacy_level_options?.length) throw new Error("TikTok did not return any privacy options.");
      setCreator(data);
      setPrivacy(data.privacy_level_options.includes("SELF_ONLY") ? "SELF_ONLY" : data.privacy_level_options[0]);
      setConsent(false);
      setStatus("");
      setOpen(true);
    } catch (err) {
      setError(err.message || "Could not load TikTok publishing options.");
      setNotice(err.message || "Could not load TikTok publishing options.");
    } finally { setBusy(false); }
  };

  const publish = async () => {
    if (!consent || !privacy || busy) return;
    setBusy(true);
    setError("");
    setStatus("Sending video to TikTok…");
    try {
      let result = await call(`/api/platforms/tiktok/publish/${encodeURIComponent(item.id)}`, "POST", {
        consent: true,
        privacyLevel: privacy,
        disableComment: !!creator.comment_disabled,
        disableDuet: !!creator.duet_disabled,
        disableStitch: !!creator.stitch_disabled
      });
      setStatus(`TikTok received the upload. Status: ${result.status || "PROCESSING"}`);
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
          throw new Error(`TikTok reported ${nextStatus}. Check the Activity log before trying again.`);
        }
      }
      setStatus("TikTok is still processing this video. Keep this panel open; NOVA has not sent a second upload.");
      setNotice("TikTok is still processing. Check the status here before retrying.");
    } catch (err) {
      setError(err.message || "TikTok publishing failed. Check the Activity log for details.");
      setNotice(err.message || "TikTok publishing failed.");
      setStatus("Publishing did not complete.");
    } finally { setBusy(false); }
  };

  return <>
    <button className="line" disabled={busy} onClick={review}>{busy ? "Loading TikTok…" : "Review & publish to TikTok"}</button>
    {open && creator && <div className="card">
      <h3>Review TikTok video</h3>
      <p>Account: @{creator.creator_username || creator.creator_nickname || "connected account"}</p>
      <b>{item.title}</b><p>{item.caption}</p>
      {item.status === "paused_quota" && <p className="line" role="alert">This video may be silent because narration hit its quota. You chose to publish it anyway; review it and confirm below.</p>}
      <label>Privacy setting
        <select value={privacy} disabled={busy} onChange={(event) => setPrivacy(event.target.value)}>
          {creator.privacy_level_options.map((option) => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <small className="line">TikTok's current account restrictions for comments, Duet and Stitch will be respected.</small>
      <label className="row"><input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} /> I reviewed this video and caption and authorize NOVA to send it to TikTok with the selected privacy setting.</label>
      <div className="row"><button className="go" disabled={!consent || !privacy || busy} onClick={publish}>{busy ? "Sending…" : "Confirm & publish"}</button><button disabled={busy} onClick={() => setOpen(false)}>Close</button></div>
      {status && <p className="line" role="status" aria-live="polite">{status}</p>}
      {error && <p className="line" role="alert">{error}</p>}
    </div>}
  </>;
}
