import { useEffect, useState } from "react";

export function Videos({ call, setNotice, member }) {
  const [images, setImages] = useState([]);
  const [picked, setPicked] = useState([]);
  const [videos, setVideos] = useState([]);
  const [open, setOpen] = useState({});
  const [title, setTitle] = useState("");
  const [repairBusy, setRepairBusy] = useState(false);
  const fail = (e) => setNotice(e.message);
  const formatCreatedAt = (value) => {
    if (!value) return "Creation time unavailable";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Creation time unavailable";
    return new Intl.DateTimeFormat("en-KE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Nairobi"
    }).format(date) + " EAT";
  };
  const refresh = () => call("/api/studio/videos").then(setVideos).catch(fail);
  useEffect(() => { if (!member) call("/api/studio/assets?status=approved").then(setImages).catch(fail); refresh(); }, []);
  const rendering = videos.some((v) => v.status === "rendering");
  const repairing = videos.some((v) => v.status === "repairing");
  const repairable = videos.some((v) => v.status === "ready");
  useEffect(() => { if (!rendering && !repairing) return; const t = setInterval(refresh, 5000); return () => clearInterval(t); }, [rendering, repairing]);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(0, 8)));
  const make = () => call("/api/studio/videos", "POST", { assetIds: picked, title }).then(() => { setPicked([]); setTitle(""); refresh(); }).catch(fail);
  const repairExisting = async () => {
    setRepairBusy(true);
    try {
      const result = await call("/api/studio/videos/repair-frame-rate", "POST", {});
      setNotice(result.status === "complete" ? "All existing library videos are already repaired or there are none to repair." : `Repair started for ${result.total} existing library videos. NOVA will update each one as it finishes.`);
      refresh();
    } catch (e) { fail(e); }
    finally { setRepairBusy(false); }
  };
  const watch = (id) => call(`/api/studio/videos/${id}`).then((r) => setOpen((o) => ({ ...o, [id]: r.video }))).catch(fail);
  return (
    <div className="video-library">
      {!member && <section className="video-create-panel">
        <div className="video-library-heading">
          <div><span className="eyebrow">STUDIO / VIDEO BUILDER</span><h3>Create a video</h3><p>Choose up to eight approved images in sequence. NOVA assembles the selected assets into a video.</p></div>
          <span className="video-count">{picked.length} / 8 selected</span>
        </div>
        {images.length > 0 ? <div className="video-asset-picker">
          {images.map((a) => <button type="button" key={a.id} className={picked.includes(a.id) ? "video-asset-choice selected" : "video-asset-choice"} onClick={() => toggle(a.id)} aria-pressed={picked.includes(a.id)}>
            <img src={a.thumb} alt={a.title || "Approved image"} loading="lazy" />
            <span>{picked.includes(a.id) ? `Sequence ${picked.indexOf(a.id) + 1}` : (a.title || "Select image")}</span>
          </button>)}
        </div> : <p className="video-empty">No approved images available for this builder.</p>}
        <div className="video-create-actions"><input placeholder="Video title" value={title} onChange={(e) => setTitle(e.target.value)} /><button className="go" disabled={!picked.length || rendering} onClick={make}>{rendering ? "Rendering…" : "Create video"}</button></div>
      </section>}
      <div className="video-library-heading video-library-list-heading">
        <div><span className="eyebrow">YOUR STUDIO</span><h3>Video library</h3><p>Rendered videos and their current status.</p></div>
        <div className="video-card-actions"><span className="video-count">{videos.length} {videos.length === 1 ? "video" : "videos"}</span>{!member && <button type="button" disabled={!repairable || rendering || repairing || repairBusy} onClick={repairExisting}>{repairBusy || repairing ? "Repairing…" : "Repair existing videos · 30 FPS"}</button>}</div>
      </div>
      {videos.length ? <div className="video-library-grid">
        {videos.map((v) => <article className="card video-library-card" key={v.id}>
          <div className="video-card-heading"><div><b>{v.title || "Untitled video"}</b><small>{v.seconds ? `${v.seconds}s · ` : ""}{v.status}</small><small className="video-created-at">Created {formatCreatedAt(v.created_at || v.createdAt)}</small></div><span className={`video-status status-${v.status}`}>{v.status}</span></div>
          {v.status === "rendering" && <progress max="100" value={v.progress || 0}>{v.progress || 0}%</progress>}
          {v.error && <p className="video-error">{v.error}</p>}
          {open[v.id] ? <div className="video-library-player">
            <video className="studio-video-player" src={open[v.id]} controls playsInline preload="metadata" />
            <div className="video-card-actions"><a href={open[v.id]} download="nova-video.mp4">Download video</a><button type="button" onClick={() => setOpen((o) => { const next = { ...o }; delete next[v.id]; return next; })}>Close player</button></div>
          </div> : v.status === "ready" ? <button type="button" className="video-watch-button" onClick={() => watch(v.id)}>Watch video</button> : <span className="video-pending-note">{v.status === "rendering" ? "NOVA is rendering this video…" : v.status === "repairing" ? "NOVA is converting this existing video to constant 30 FPS…" : "This video is not ready to play yet."}</span>}
        </article>)}
      </div> : <p className="video-empty">No videos in the library yet.</p>}
    </div>
  );
}
