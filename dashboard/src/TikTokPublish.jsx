import { useState } from "react";

export function TikTokPublish({ item, call, setNotice }) {
  const [open, setOpen] = useState(false);
  const [creator, setCreator] = useState(null);
  const [privacy, setPrivacy] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const review = async () => {
    setBusy(true);
    try {
      const data = await call("/api/platforms/tiktok/creator-info", "POST", {});
      if (!data.privacy_level_options?.length) throw new Error("TikTok did not return any privacy options.");
      setCreator(data);
      setPrivacy(data.privacy_level_options.includes("SELF_ONLY") ? "SELF_ONLY" : data.privacy_level_options[0]);
      setConsent(false);
      setStatus("");
      setOpen(true);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const publish = async () => {
    if (!consent || !privacy) return;
    setBusy(true);
    try {
      let result = await call(`/api/platforms/tiktok/publish/${encodeURIComponent(item.id)}`, "POST", {
        consent: true,
        privacyLevel: privacy,
        disableComment: !!creator.comment_disabled,
        disableDuet: !!creator.duet_disabled,
        disableStitch: !!creator.stitch_disabled
      });
      setStatus(result.status || "PROCESSING");
      for (let attempt = 0; result.publishId && result.status !== "PUBLISH_COMPLETE" && attempt < 10; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const latest = await call("/api/platforms/tiktok/publish-status", "POST", { publishId: result.publishId });
        result.status = latest.status || result.status;
        setStatus(result.status);
        if (result.status === "PUBLISH_COMPLETE") { result.ok = true; break; }
        if (["FAILED", "SEND_TO_USER_INBOX_FAILED"].includes(result.status)) break;
      }
      setNotice(result.ok ? "TikTok confirmed the video was published." : `TikTok status: ${result.status}. Check the TikTok account before retrying.`);
      setOpen(false);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  return <>
    <button className="line" disabled={busy} onClick={review}>{busy ? "Loading TikTok…" : "Review & publish to TikTok"}</button>
    {open && creator && <div className="card">
      <h3>Review TikTok video</h3>
      <p>Account: @{creator.creator_username || creator.creator_nickname || "connected account"}</p>
      <b>{item.title}</b><p>{item.caption}</p>
      {item.status === "paused_quota" && <p className="line" role="alert">This video may be silent because narration hit its quota. You chose to publish it anyway; review it and confirm below.</p>}
      <label>Privacy setting
        <select value={privacy} onChange={(event) => setPrivacy(event.target.value)}>
          {creator.privacy_level_options.map((option) => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <small className="line">TikTok's current account restrictions for comments, Duet and Stitch will be respected.</small>
      <label className="row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> I reviewed this video and caption and authorize NOVA to send it to TikTok with the selected privacy setting.</label>
      <div className="row"><button className="go" disabled={!consent || !privacy || busy} onClick={publish}>{busy ? "Sending…" : "Confirm & publish"}</button><button disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
      {status && <small className="line">TikTok processing status: {status}</small>}
    </div>}
  </>;
}
