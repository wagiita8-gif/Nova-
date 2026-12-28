import { useEffect, useRef, useState } from "react";

const OPTIONS = ["facebook", "instagram", "tiktok", "youtube"];

export function MemberQueue({ call, setNotice }) {
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [selected, setSelected] = useState(["tiktok"]);
  const [videoFile, setVideoFile] = useState(null);
  const [uploadId, setUploadId] = useState("");
    const [consent, setConsent] = useState({});
  const [busy, setBusy] = useState(false);
  const videoInputRef = useRef(null);

  const refresh = () => call("/api/member/queue").then(setItems).catch((error) => setNotice(error.message));
  useEffect(() => { refresh(); }, []);

  const togglePlatform = (platform) => {
    if (selected.includes(platform)) {
      setSelected((current) => current.filter((item) => item !== platform));
      if (platform === "tiktok" && uploadId) {
        setVideoFile(null); setUploadId("");
        if (videoInputRef.current) videoInputRef.current.value = "";
        setNotice("TikTok was removed, so its uploaded video was detached from this draft.");
      }
    } else setSelected((current) => [...current, platform]);
  };

  const chooseVideo = async (file) => {
    setVideoFile(file || null);
    setUploadId("");
    if (!file) return;
    if (!["video/mp4", "video/quicktime"].includes(file.type)) { setNotice("Choose an MP4 or MOV video."); setVideoFile(null); return; }
    if (file.size > 50 * 1024 * 1024) { setNotice("Video uploads are limited to 50 MB."); setVideoFile(null); return; }
    setBusy(true);
    try {
      const result = await call("/api/member/queue/video-upload", "POST", file);
      setUploadId(result.uploadId);
      setNotice("Video uploaded privately. Save it with your draft to continue.");
    } catch (error) { setVideoFile(null); setNotice(error.message); }
    finally { setBusy(false); }
  };

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await call("/api/member/queue", "POST", { title, caption, platforms: selected, ...(uploadId ? { videoUploadId: uploadId } : {}) });
      setTitle(""); setCaption(""); setVideoFile(null); setUploadId("");
      await refresh();
      setNotice("Your draft is saved in your private workspace.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const approve = async (id) => {
    setBusy(true);
    try { await call("/api/member/queue/" + id + "/approve", "POST", {}); await refresh(); setNotice("Draft approved. It has not been published."); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const checkTikTokStatus = async (item) => {
    setBusy(true);
    try {
      const result = await call("/api/member/queue/" + item.id + "/publish/tiktok/status", "POST", {});
      await refresh();
      setNotice(result.result?.note || "TikTok status refreshed.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const publishTikTok = async (item) => {
    if (!consent[item.id]) { setNotice("Confirm that you reviewed this video and caption before uploading."); return; }
    if (!window.confirm("Send this video draft to the TikTok account connected to your workspace?")) return;
    setBusy(true);
    try {
      const result = await call("/api/member/queue/" + item.id + "/publish/tiktok", "POST", { consent: true });
      await refresh();
      setNotice(result.result?.note || "TikTok accepted the upload request. Check the status before retrying.");
    } catch (error) { setNotice(error.message); await refresh(); }
    finally { setBusy(false); }
  };

  return <section className="member-queue">
    <div className="member-queue-heading"><div><h2>My drafts</h2><p>Private to your account · independent from the owner's queue</p></div><button type="button" onClick={refresh}>Refresh</button></div>
    <form className="member-draft-form" onSubmit={create}>
      <label>Post title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required placeholder="Give your draft a title" /></label>
      <label>Caption<textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={5000} required placeholder="Write your post caption…" rows={4} /></label>
      <fieldset><legend>Intended platforms</legend>{OPTIONS.map((platform) => <label key={platform}><input type="checkbox" checked={selected.includes(platform)} onChange={() => togglePlatform(platform)} />{platform === "tiktok" ? "TikTok (video required)" : platform}</label>)}</fieldset>
      <small>Member TikTok drafts currently support video uploads only. Attach an MP4 or MOV whenever TikTok is selected.</small>
      <label>TikTok video attachment (MP4 or MOV, up to 50 MB)<input ref={videoInputRef} type="file" accept="video/mp4,video/quicktime" disabled={!selected.includes("tiktok") || busy} onChange={(event) => chooseVideo(event.target.files?.[0])} /></label>
      {videoFile && <small>{videoFile.name} · {uploadId ? "Uploaded privately" : "Uploading…"}</small>}
      <button type="submit" disabled={busy || !selected.length || !!videoFile && !uploadId}>{busy ? "Working…" : "Save private draft"}</button>
    </form>
    <div className="member-draft-list">
      {!items.length && <p>No drafts yet. Your saved drafts will appear here.</p>}
      {items.map((item) => <article className="member-draft-card" key={item.id}>
        <div className="member-draft-meta"><strong>{item.payload.title}</strong><span>{item.status === "needs_approval" ? "Awaiting your approval" : item.status === "approved" ? "Approved · not published" : item.status === "publishing" ? "Sending to TikTok…" : item.status === "published" ? "Published from TikTok" : item.status === "uploaded_to_inbox" ? "Draft sent to TikTok inbox" : item.status === "processing" ? "TikTok processing · verify before retrying" : item.status === "failed" ? "Upload failed" : item.status}</span></div>
        <p>{item.payload.caption}</p>
        <small>{(item.payload.platforms || []).join(" · ")}{item.payload.media?.type === "video" ? " · Video attached" : ""}</small>
        {item.status === "needs_approval" && <button type="button" disabled={busy} onClick={() => approve(item.id)}>Approve draft</button>}
        {item.status === "approved" && item.payload.media?.type === "video" && (item.payload.platforms || []).includes("tiktok") && <div className="member-publish-controls">

          <label className="member-publish-consent"><input type="checkbox" checked={!!consent[item.id]} onChange={(event) => setConsent((current) => ({ ...current, [item.id]: event.target.checked }))} />I reviewed this video and caption, and authorize sending this draft to my TikTok inbox.</label>
          <button type="button" disabled={busy || !consent[item.id]} onClick={() => publishTikTok(item)}>Send draft to TikTok inbox</button>
        </div>}
        {["processing", "uploaded_to_inbox"].includes(item.status) && item.publish_result?.publishId && <button type="button" disabled={busy} onClick={() => checkTikTokStatus(item)}>Check TikTok status</button>}
        {item.publish_result?.note && <small>{item.publish_result.note}</small>}
      </article>)}
    </div>
    <p className="member-queue-disclaimer">Auto-approve controls draft approval only. Publishing is a separate action and requires your explicit confirmation. TikTok draft uploads are available; Facebook, Instagram and YouTube member publishing are still being built. Scheduling is not enabled yet.</p>
  </section>;
}
