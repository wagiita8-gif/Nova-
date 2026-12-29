import { useEffect, useState } from "react";

export function Videos({ call, setNotice, member }) {
  const [images, setImages] = useState([]);
  const [picked, setPicked] = useState([]);
  const [videos, setVideos] = useState([]);
  const [open, setOpen] = useState({});
  const [title, setTitle] = useState("");
  const fail = (e) => setNotice(e.message);
  const refresh = () => call("/api/studio/videos").then(setVideos).catch(fail);
  useEffect(() => { if (!member) call("/api/studio/assets?status=approved").then(setImages).catch(fail); refresh(); }, []);
  const rendering = videos.some((v) => v.status === "rendering");
  useEffect(() => { if (!rendering) return; const t = setInterval(refresh, 5000); return () => clearInterval(t); }, [rendering]);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(0, 8)));
  const make = () => call("/api/studio/videos", "POST", { assetIds: picked, title }).then(() => { setPicked([]); refresh(); }).catch(fail);
  const watch = (id) => call(`/api/studio/videos/${id}`).then((r) => setOpen((o) => ({ ...o, [id]: r.video }))).catch(fail);
  return (
    <div className="video-library">
      {!member && <>
      <p>Tap approved images in the order you want (up to 8, 3 seconds each). NOVA adds its own music.</p>
      <div className="row">{images.map((a) => <button key={a.id} className={picked.includes(a.id) ? "on" : ""} onClick={() => toggle(a.id)}>
        <img src={a.thumb} alt={a.title || "image"} width="80" /><br />{picked.includes(a.id) ? picked.indexOf(a.id) + 1 : ""}</button>)}</div>
      <input placeholder="Video title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button disabled={!picked.length || rendering} onClick={make}>{rendering ? "Rendering…" : "Make video"}</button>
      </>}
      {videos.map((v) => <div className="card video-library-card" key={v.id}>
        <div className="video-library-meta"><b>{v.title}</b><small>{v.status} · {v.seconds}s {v.error || ""}</small></div>
        {v.status === "rendering" && <progress max="100" value={v.progress || 0}>{v.progress || 0}%</progress>}
        {v.status === "ready" && !open[v.id] && <button onClick={() => watch(v.id)}>Watch</button>}
        {open[v.id] && <div className="video-library-player">
          <video className="studio-video-player" src={open[v.id]} controls playsInline preload="metadata" />
          <a href={open[v.id]} download="nova-video.mp4">Download video</a>
        </div>}
      </div>)}
    </div>
  );
}
