import { useEffect, useState } from "react";

const scene = () => ({ seconds: 3, background: "#1d3557", layers: [] });
const layers = {
  character: { type: "character", fruit: "mango", expression: "happy", pose: "walking", scale: 0.8, from: { x: -250, y: 400 }, to: { x: 110, y: 400 } },
  text: { type: "text", text: "Hello", color: "#ffffff", scale: 1, from: { x: 60, y: 150 }, to: { x: 60, y: 200 } },
  image: { type: "image", assetId: "", scale: 1, from: { x: 70, y: 280 }, to: { x: 70, y: 280 } },
};
const options = {
  fruit: ["apple", "banana", "mango", "pear", "lemon", "strawberry", "orange"],
  expression: ["neutral", "happy", "sad", "angry", "surprised", "wink", "love", "worried"],
  pose: ["standing", "waving", "pointing", "walking"],
};

export function Projects({ call, setNotice, member }) {
  const [list, setList] = useState([]), [assets, setAssets] = useState([]);
  const [p, setP] = useState({ title: "My video", doc: { scenes: [scene()] } });
  const [i, setI] = useState(0), [t, setT] = useState(0), [image, setImage] = useState("");
  const fail = (e) => setNotice(e.message);
  const refresh = () => call("/api/studio/projects").then(setList).catch(fail);
  useEffect(() => { refresh(); if (!member) call("/api/studio/assets?status=approved").then(setAssets).catch(fail); }, []);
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
      <input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} />
      <div className="row">{scenes.map((_, n) => <button key={n} className={n === i ? "on" : ""} onClick={() => setI(n)}>Scene {n + 1}</button>)}
        <button onClick={() => { edit((a) => a.push(scene())); setI(scenes.length); }}>Add scene</button></div>
      <div className="row"><button onClick={() => move(-1)}>Move earlier</button><button onClick={() => move(1)}>Move later</button>
        <button disabled={scenes.length < 2} onClick={() => { edit((a) => a.splice(i, 1)); setI(0); }}>Delete scene</button></div>
      <label>Seconds <input type="number" min="1" max="10" value={s.seconds} onChange={(e) => edit((a) => { a[i].seconds = +e.target.value; })} /></label>
      <label>Background <input type="color" value={s.background} onChange={(e) => edit((a) => { a[i].background = e.target.value; })} /></label>
      {s.layers.map((l, j) => {
        const set = (fn) => edit((a) => fn(a[i].layers[j]));
        return <div className="card" key={j}><b>{l.type}</b>
          {l.type === "text" && <input value={l.text} onChange={(e) => set((x) => { x.text = e.target.value; })} />}
          {l.type === "image" && <select value={l.assetId} onChange={(e) => set((x) => { x.assetId = e.target.value; })}><option value="">Choose image</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title || a.id}</option>)}</select>}
          {l.type === "character" && Object.entries(options).map(([k, v]) => <select key={k} value={l[k]} onChange={(e) => set((x) => { x[k] = e.target.value; })}>{v.map((o) => <option key={o}>{o}</option>)}</select>)}
          {["from", "to"].map((end) => <div className="row" key={end}>{end === "from" ? "Start" : "End"}
            {["x", "y"].map((k) => <label key={k}>{k} <input type="number" value={l[end][k]} onChange={(e) => set((x) => { x[end][k] = +e.target.value; })} /></label>)}</div>)}
          <label>Size <input type="number" step="0.1" value={l.scale} onChange={(e) => set((x) => { x.scale = +e.target.value; })} /></label>
          <button onClick={() => edit((a) => a[i].layers.splice(j, 1))}>Remove</button></div>;
      })}
      <div className="row">{Object.keys(layers).filter((k) => !member || k !== "image").map((k) => <button key={k} onClick={() => edit((a) => a[i].layers.push(structuredClone(layers[k])))}>Add {k}</button>)}</div>
      <div className="row"><button onClick={() => save().catch(fail)}>Save project</button><button onClick={render}>Render video</button></div>
      </div>
    </div>
  );
}
