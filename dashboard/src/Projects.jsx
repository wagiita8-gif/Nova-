import { useEffect, useState } from "react";
import { sceneIndex } from "./studioLogic.js";

const scene = () => ({ seconds: 5, background: "#1d3557", layers: [], narration: "", caption: "", visualPrompt: "", visualId: "", audioId: "", transition: "fade" });
const fresh = () => ({ title: "My video", doc: { format: "9:16", style: "", captions: true, music: "calm", musicVolume: 0.3, voice: "Kore", scenes: [scene()] } });
const layers = {
  character: { type: "character", fruit: "mango", expression: "happy", pose: "walking", scale: 0.8, from: { x: -250, y: 400 }, to: { x: 110, y: 400 } },
  text: { type: "text", text: "Hello", color: "#ffffff", scale: 1, from: { x: 60, y: 150 }, to: { x: 60, y: 200 } },
  image: { type: "image", assetId: "", scale: 1, from: { x: 70, y: 280 }, to: { x: 70, y: 280 } },
};
const options = {
  fruit: ["apple", "banana", "mango", "pear", "lemon", "strawberry", "orange"],
  expression: ["neutral", "happy", "sad", "angry", "surprised", "wink", "love", "worried"],
  pose: ["standing", "waving", "pointing", "walking"],
  accessory: ["none", "glasses", "bow", "cap"],
};
const CAST = { "Mia Mango": { fruit: "mango", accessory: "bow" }, "Benny Banana": { fruit: "banana", accessory: "none" }, "Ava Apple": { fruit: "apple", accessory: "glasses" }, "Leo Lemon": { fruit: "lemon", accessory: "cap" } };

const MAX_BYTES = 5 * 1024 * 1024;
const toBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1]);
  reader.onerror = () => reject(new Error("Could not read that file."));
  reader.readAsDataURL(file);
});

function MyImages({ images, call, setNotice, reload }) {
  const [busy, setBusy] = useState(false), [confirm, setConfirm] = useState("");
  const upload = async (e) => {
    const input = e.target, file = input.files[0];
    if (!file) return;
    if (file.size > MAX_BYTES) { setNotice("Choose an image of 5 MB or less."); input.value = ""; return; }
    setBusy(true);
    try {
      await call("/api/studio/my-images", "POST", { title: file.name.replace(/\.[^.]+$/, ""), mimeType: file.type, data: await toBase64(file) });
      await reload();
      setNotice("Image uploaded. Tap Add image to put it in a scene.");
    } catch (x) { setNotice(x.message); }
    setBusy(false); input.value = "";
  };
  const remove = (id) => call(`/api/studio/my-images/${id}`, "DELETE").then(reload).catch((e) => setNotice(e.message));
  return <div className="card">
    <label>My images (PNG, JPEG or WebP, up to 5 MB)<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={upload} /></label>
    {busy && <small>Uploading…</small>}
    <div className="row">{images.map((a) => <div key={a.id}><img src={a.thumb} alt={a.title} width="72" /><br />
      <button onClick={() => (confirm === a.id ? remove(a.id) : setConfirm(a.id))}>{confirm === a.id ? "Confirm" : "Delete"}</button></div>)}</div>
  </div>;
}

export function Projects({ call, setNotice, member }) {
  const [list, setList] = useState([]), [assets, setAssets] = useState([]);
  const [p, setP] = useState(fresh);
  const [topic, setTopic] = useState(""), [length, setLength] = useState(30), [busy, setBusy] = useState(""), [can, setCan] = useState({});
  const [i, setI] = useState(0), [t, setT] = useState(0), [image, setImage] = useState("");
  const fail = (e) => setNotice(e.message);
  const refresh = () => call("/api/studio/projects").then(setList).catch(fail);
  const loadImages = () => (member ? call("/api/studio/my-images") : call("/api/studio/assets?limit=100").then((all) => all.filter((a) => a.status === "approved" || (a.status === "draft" && a.method === "ai_image")))).then(setAssets).catch(fail);
  useEffect(() => { refresh(); loadImages(); if (!member) call("/api/studio/creator/status").then(setCan).catch(fail); }, []);
  const ai = (name, body) => call(`/api/studio/creator/${name}`, "POST", body);
  const run = async (label, fn) => { setBusy(label); try { await fn(); } catch (e) { fail(e); } setBusy(""); };
  const patch = (n, values) => edit((a) => { Object.assign(a[n], values); });
  const attach = (n, asked, keys, values) => edit((a) => { const x = a[sceneIndex(a, n, asked, keys)]; if (x) Object.assign(x, values(x)); });
  const makeVisual = async (n, sc) => { const r = await ai("visual", { prompt: sc.visualPrompt, style: p.doc.style }); attach(n, sc, ["visualPrompt", "visualId"], () => ({ visualId: r.visualId })); await loadImages(); };
  const makeVoice = async (n, sc) => {
    const voice = p.doc.voice, r = await ai("narrate", { text: sc.narration, voice });
    attach(n, sc, ["narration", "audioId"], (x) => ({ audioId: r.audioId, audioSeconds: r.seconds, seconds: Math.min(15, Math.max(x.seconds, Math.ceil(r.seconds + 0.4))) }));
  };
  const plan = () => run("Writing the plan…", async () => {
    const r = await ai("plan", { topic, seconds: length, style: p.doc.style });
    setP((old) => ({ title: r.title, doc: { ...old.doc, scenes: r.scenes } })); setI(0); setNotice(r.concept || "Plan ready. Edit it, then make visuals and narration.");
  });
  // Fills only what is missing, one at a time, and keeps what succeeded if a quota runs out.
  const makeAll = () => run("Creating…", async () => {
    for (const [n, sc] of p.doc.scenes.entries()) {
      if (can.visuals && sc.visualPrompt && !sc.visualId) { setBusy(`Visual ${n + 1}…`); await makeVisual(n, sc); }
      if (can.narration && sc.narration && !sc.audioId) { setBusy(`Narration ${n + 1}…`); await makeVoice(n, sc); }
    }
    setNotice("Done. Check each scene, then Render video.");
  });
  const rewrite = () => run("Rewriting…", async () => { const r = await ai("rewrite", { title: p.title, scene: s }); attach(i, s, ["narration", "caption", "visualPrompt"], () => ({ ...r, visualId: "", audioId: "" })); });
  const duplicate = () => { edit((a) => a.splice(i + 1, 0, structuredClone(a[i]))); setI(i + 1); };
  const scenes = p.doc.scenes, s = scenes[i];
  const edit = (fn) => setP((old) => { const n = structuredClone(old); fn(n.doc.scenes, n); return n; });
  const move = (d) => { if (!scenes[i + d]) return; edit((a) => { [a[i], a[i + d]] = [a[i + d], a[i]]; }); setI(i + d); };
  const save = () => call("/api/studio/projects", "POST", p).then((r) => { setP(r); refresh(); setNotice("Project saved"); return r; });
  const preview = () => call("/api/studio/projects/preview", "POST", { doc: p.doc, t }).then((r) => setImage(r.image)).catch(fail);
  const render = () => save().then((r) => call(`/api/studio/projects/${r.id}/render`, "POST", {})).then(() => setNotice("Rendering. Find it under Videos.")).catch(fail);
  const open = (id) => id && call(`/api/studio/projects/${id}`).then((r) => { setP(r); setI(0); setImage(""); }).catch(fail);

  useEffect(() => { const wait = setTimeout(preview, 700); return () => clearTimeout(wait); }, [p.doc, t]);

  return (
    <div className="editor">
      <div className="stage">{image ? <img src={image} alt="Scene preview" /> : <p>Your preview appears here.</p>}
        <label>Time {t}s <input type="range" min="0" max={scenes.reduce((n, x) => n + x.seconds, 0)} step="0.25" value={t} onChange={(e) => setT(+e.target.value)} /></label></div>
      <div>
      <select value="" onChange={(e) => open(e.target.value)}><option value="">Open a project</option>{list.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>
      <button onClick={() => { setP(fresh()); setI(0); setImage(""); }}>New project</button>
      <label>Title <input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} /></label>
      <div className="row">
        {[["format", ["9:16", "1:1", "16:9"]], ["music", ["calm", "off"]], ["voice", ["Kore", "Puck"]]].map(([k, v]) => <label key={k}>{k} <select value={p.doc[k] || v[0]} onChange={(e) => setP({ ...p, doc: { ...p.doc, [k]: e.target.value, ...(k === "voice" ? { scenes: p.doc.scenes.map((x) => ({ ...x, audioId: "" })) } : {}) } })}>{v.map((o) => <option key={o}>{o}</option>)}</select></label>)}
        <label><input type="checkbox" checked={p.doc.captions !== false} onChange={(e) => setP({ ...p, doc: { ...p.doc, captions: e.target.checked } })} /> Captions</label></div>
      <label>Visual style <input value={p.doc.style || ""} placeholder="e.g. warm 3D cartoon" onChange={(e) => setP({ ...p, doc: { ...p.doc, style: e.target.value } })} /></label>
      {!member && <div className="card"><b>Create with AI</b>
        <textarea value={topic} placeholder="Topic or idea" onChange={(e) => setTopic(e.target.value)} />
        <div className="row"><label>Seconds <input type="number" min="10" max="60" value={length} onChange={(e) => setLength(+e.target.value)} /></label>
          <button disabled={!!busy || can.planning === false || topic.trim().length < 3} onClick={plan}>Plan video (replaces scenes)</button>
          <button disabled={!!busy || !(can.visuals || can.narration)} onClick={makeAll}>Make missing visuals + narration</button></div>
        {busy && <small role="status">{busy}</small>}
        {can.planning === false && <small> Planning needs your AI provider key and model.</small>}{can.visuals === false && <small> AI visuals need the Cloudflare keys.</small>}{can.narration === false && <small> Narration needs GEMINI_API_KEY.</small>}</div>}
      <div className="row">{scenes.map((_, n) => <button key={n} className={n === i ? "on" : ""} onClick={() => setI(n)}>Scene {n + 1}</button>)}
        <button onClick={() => { edit((a) => a.push(scene())); setI(scenes.length); }}>Add scene</button></div>
      <div className="row"><button onClick={duplicate}>Duplicate scene</button><button onClick={() => move(-1)}>Move earlier</button><button onClick={() => move(1)}>Move later</button>
        <button disabled={scenes.length < 2} onClick={() => { edit((a) => a.splice(i, 1)); setI(0); }}>Delete scene</button></div>
      <label>Seconds <input type="number" min="1" max="15" value={s.seconds} onChange={(e) => edit((a) => { a[i].seconds = +e.target.value; })} /></label>
      <label>Background <input type="color" value={s.background} onChange={(e) => edit((a) => { a[i].background = e.target.value; })} /></label>
      <label>Transition <select value={s.transition || "cut"} onChange={(e) => patch(i, { transition: e.target.value })}>{["cut", "fade", "slide"].map((o) => <option key={o}>{o}</option>)}</select></label>
      <label>Narration <textarea maxLength="250" value={s.narration || ""} onChange={(e) => patch(i, { narration: e.target.value, audioId: "" })} /></label>
      <label>Caption (blank = narration) <input maxLength="120" value={s.caption || ""} onChange={(e) => patch(i, { caption: e.target.value })} /></label>
      <label>Visual <select value={s.visualId || ""} onChange={(e) => patch(i, { visualId: e.target.value })}><option value="">Background colour only</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title || a.id}</option>)}{s.visualId && !assets.some((a) => a.id === s.visualId) && <option value={s.visualId}>AI image for this scene</option>}</select></label>
      <label><input type="checkbox" checked={!!s.zoom} onChange={(e) => patch(i, { zoom: e.target.checked })} /> Slow zoom (renders slower)</label>
      {!member && <><label>Visual prompt <textarea maxLength="500" value={s.visualPrompt || ""} onChange={(e) => patch(i, { visualPrompt: e.target.value })} /></label>
        <div className="row"><button disabled={!!busy || !can.visuals || !s.visualPrompt} onClick={() => run("Making visual…", () => makeVisual(i, s))}>{s.visualId ? "Regenerate" : "Generate"} visual</button>
          <button disabled={!!busy || !can.narration || !s.narration} onClick={() => run("Narrating…", () => makeVoice(i, s))}>{s.audioId ? "Redo narration ✓" : "Generate narration"}</button>
          <button disabled={!!busy} onClick={rewrite}>Rewrite scene</button></div></>}
      {s.layers.map((l, j) => {
        const set = (fn) => edit((a) => fn(a[i].layers[j]));
        return <div className="card" key={j}><b>{l.type}</b>
          {l.type === "text" && <input value={l.text} onChange={(e) => set((x) => { x.text = e.target.value; })} />}
          {l.type === "image" && <select value={l.assetId} onChange={(e) => set((x) => { x.assetId = e.target.value; })}><option value="">Choose image</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title || a.id}</option>)}</select>}
          {l.type === "character" && <><select value="" onChange={(e) => set((x) => { if (CAST[e.target.value]) { Object.assign(x, CAST[e.target.value]); delete x.body; delete x.accent; } })}><option value="">Pick a cast member</option>{Object.keys(CAST).map((n) => <option key={n}>{n}</option>)}</select>
            {[["body", "Body colour"], ["accent", "Accent colour"]].map(([k, label]) => <label key={k}>{label} <input type="color" value={l[k] || "#888888"} onChange={(e) => set((x) => { x[k] = e.target.value; })} /></label>)}</>}
          {l.type === "character" && Object.entries(options).map(([k, v]) => <select key={k} value={l[k]} onChange={(e) => set((x) => { x[k] = e.target.value; })}>{v.map((o) => <option key={o}>{o}</option>)}</select>)}
          {["from", "to"].map((end) => <div className="row" key={end}>{end === "from" ? "Start" : "End"}
            {["x", "y"].map((k) => <label key={k}>{k} <input type="number" value={l[end][k]} onChange={(e) => set((x) => { x[end][k] = +e.target.value; })} /></label>)}</div>)}
          <label>Size <input type="number" step="0.1" value={l.scale} onChange={(e) => set((x) => { x.scale = +e.target.value; })} /></label>
          <button onClick={() => edit((a) => a[i].layers.splice(j, 1))}>Remove</button></div>;
      })}
      <div className="row">{Object.keys(layers).map((k) => <button key={k} onClick={() => edit((a) => a[i].layers.push(structuredClone(layers[k])))}>Add {k}</button>)}</div>
      {member && <MyImages images={assets} call={call} setNotice={setNotice} reload={loadImages} />}
      <div className="row"><button onClick={() => save().catch(fail)}>Save project</button><button onClick={render}>Render video</button></div>
      </div>
    </div>
  );
}
