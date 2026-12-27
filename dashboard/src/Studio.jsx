import { useEffect, useState } from "react";
import { TEMPLATE_FIELDS, buildGraphicSpec } from "./studioLogic.js";
import { Projects } from "./Projects.jsx";
import { Videos } from "./Videos.jsx";
import { Animation } from "./Animation.jsx";

const METHOD_TONE = { template_graphic: "blue", ai_image: "purple", uploaded: "grey", puppet_animation: "green", assembled_video: "grey", ai_video: "purple", stock: "grey" };
const LICENSES = ["nova-original", "ai-provider-terms", "cc0", "cc-by", "pexels", "licensed", "unknown"];
const fileToBase64 = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1] || ""); r.onerror = () => reject(new Error("Could not read the file.")); r.readAsDataURL(file); });
const Badge = ({ tone = "grey", children }) => <span className={`badge ${tone}`}>{children}</span>;

/* ---------------- Overview: honest capabilities and the FFmpeg self-test ---------------- */
export function OverviewView({ caps, busy, onRunDiag }) {
  if (!caps) return <p>Loading studio status…</p>;
  const ff = caps.ffmpeg;
  return (
    <div>
      <p>Workspace: <b>{caps.workspace}</b> · Free launch. Provider allowances can change; none is guaranteed. Medium (ad-supported) and Premium are planned only: no payment or advertising code exists.</p>
      <h3>Features</h3>
      {caps.features.map((f) => <div className="row" key={f.feature}><Badge tone={f.enabled ? "green" : "grey"}>{f.enabled ? "on" : "off"}</Badge> <span><b>{f.label}</b> <small>({f.tier})</small>{!f.enabled && <small className="line">{f.reason}</small>}</span></div>)}
      <h3>How things are made</h3>
      {Object.entries(caps.methods).map(([k, m]) => <div className="row" key={k}><Badge tone={m.available ? METHOD_TONE[k] : "grey"}>{m.label}</Badge> <small>{m.available ? "available" : "not available yet"}</small></div>)}
      <h3>Providers</h3>
      {Object.entries(caps.providers).map(([group, list]) => list.map((p) => <div className="row" key={`${group}-${p.id}`}><Badge tone={p.available ? "green" : "grey"}>{p.available ? "ready" : "not ready"}</Badge> <span><b>{group.replace("_", " ")}</b>: {p.id} <small className="line">{p.available ? p.cost : p.reason}</small></span></div>))}
      <h3>Video rendering on this server</h3>
      <p>Video features stay locked until this test passes <b>on this server</b>. A test on another computer proves nothing about Render.</p>
      {ff ? <div className="card"><Badge tone={ff.verdict.status === "verified" ? "green" : "red"}>{ff.verdict.status}</Badge> <small>{new Date(ff.at).toLocaleString()} · FFmpeg {ff.version} ({ff.source})</small>
        {ff.verdict.reasons.map((r, i) => <small className="line" key={i}>{r}</small>)}
        <small className="line">Memory limit: {ff.limits?.memoryLimitMb ?? "unknown"} MB · CPU share: {ff.limits?.cpuCores ?? "unknown"} · Peak used in test: {ff.verdict.numbers.peakRssMb ?? "unknown"} MB</small></div> : <p>Not tested yet.</p>}
      <button disabled={busy} onClick={() => onRunDiag("quick")}>{busy ? "Testing…" : "Run FFmpeg self-test"}</button>
    </div>
  );
}
function Overview({ call, setNotice }) {
  const [caps, setCaps] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => call("/api/studio/capabilities").then(setCaps).catch((e) => setNotice(e.message));
  useEffect(() => { load(); }, []);
  const run = async (level) => { setBusy(true); try { await call("/api/studio/diagnostics/ffmpeg", "POST", { level }); await load(); setNotice("Self-test finished."); } catch (e) { setNotice(e.message); } finally { setBusy(false); } };
  return <OverviewView caps={caps} busy={busy} onRunDiag={run} />;
}

/* ---------------- Library ---------------- */
export function AssetCard({ asset, methods = {}, busy, onStatus, onDelete, onSaveLicense }) {
  const [edit, setEdit] = useState(false);
  const [license, setLicense] = useState(asset.license);
  const [attribution, setAttribution] = useState(asset.attribution || "");
  return (
    <div className="card asset">
      {asset.thumb && <img src={asset.thumb} alt={asset.title || "asset"} />}
      <div><b>{asset.title || "Untitled"}</b></div>
      <div className="row"><Badge tone={METHOD_TONE[asset.method]}>{methods[asset.method]?.label || asset.method}</Badge><Badge tone={asset.status === "approved" ? "green" : asset.status === "rejected" ? "red" : "grey"}>{asset.status}</Badge></div>
      <small className="line">Licence: {asset.license}{asset.license === "unknown" ? " (record it before scheduling)" : ""}{asset.attribution ? ` · ${asset.attribution}` : ""}</small>
      {onStatus && <div className="row">
        {asset.status !== "approved" && <button className="go" disabled={busy} onClick={() => onStatus(asset, "approved")}>Approve</button>}
        {asset.status !== "rejected" && <button disabled={busy} onClick={() => onStatus(asset, "rejected")}>Reject</button>}
        {asset.status !== "archived" && <button disabled={busy} onClick={() => onStatus(asset, "archived")}>Archive</button>}
        <button disabled={busy} onClick={() => setEdit(!edit)}>Licence</button>
        <button disabled={busy} onClick={() => onDelete(asset)}>Delete</button>
      </div>}
      {edit && <div className="compose-panel"><select value={license} onChange={(e) => setLicense(e.target.value)}>{LICENSES.map((l) => <option key={l}>{l}</option>)}</select><input value={attribution} onChange={(e) => setAttribution(e.target.value)} placeholder="Attribution / credit (if required)" /><button className="go" onClick={() => { onSaveLicense(asset, license, attribution); setEdit(false); }}>Save</button></div>}
    </div>
  );
}
export function LibraryView({ assets, methods, busy, filter, onFilter, onStatus, onDelete, onSaveLicense, onUpload }) {
  const [file, setFile] = useState(null);
  const [meta, setMeta] = useState({ title: "", license: "unknown", attribution: "" });
  return (
    <div>
      <div className="row">{["", "draft", "approved", "rejected", "archived"].map((s) => <button key={s || "all"} className={filter === s ? "on" : ""} onClick={() => onFilter(s)}>{s || "all"}</button>)}</div>
      <div className="compose-panel"><b>Upload an image you have the rights to use</b>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <input value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="Title" />
        <select value={meta.license} onChange={(e) => setMeta({ ...meta, license: e.target.value })}>{LICENSES.map((l) => <option key={l}>{l}</option>)}</select>
        <input value={meta.attribution} onChange={(e) => setMeta({ ...meta, attribution: e.target.value })} placeholder="Attribution (if the licence requires it)" />
        <button className="go" disabled={busy || !file} onClick={() => onUpload(file, meta, () => setFile(null))}>Upload</button></div>
      {!assets.length && <p>No assets{filter ? ` with status "${filter}"` : ""} yet. Create some in the Create tab.</p>}
      <div className="grid">{assets.map((a) => <AssetCard key={a.id} asset={a} methods={methods} busy={busy} onStatus={onStatus} onDelete={onDelete} onSaveLicense={onSaveLicense} />)}</div>
    </div>
  );
}
function Library({ call, setNotice }) {
  const [assets, setAssets] = useState([]);
  const [methods, setMethods] = useState({});
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const load = (f = filter) => call(`/api/studio/assets${f ? `?status=${f}` : ""}`).then(setAssets).catch((e) => setNotice(e.message));
  useEffect(() => { call("/api/studio/capabilities").then((c) => setMethods(c.methods)).catch(() => {}); }, []);
  useEffect(() => { load(filter); }, [filter]);
  const act = async (fn, ok) => { setBusy(true); try { await fn(); if (ok) setNotice(ok); await load(); } catch (e) { setNotice(e.message); } finally { setBusy(false); } };
  return <LibraryView assets={assets} methods={methods} busy={busy} filter={filter} onFilter={setFilter}
    onStatus={(a, status) => act(() => call(`/api/studio/assets/${a.id}`, "PATCH", { status }), `Marked ${status}.`)}
    onDelete={(a) => { if (window.confirm("Delete this asset from the library? Posts already created keep their own copy.")) act(() => call(`/api/studio/assets/${a.id}`, "DELETE"), "Deleted."); }}
    onSaveLicense={(a, license, attribution) => act(() => call(`/api/studio/assets/${a.id}`, "PATCH", { license, attribution }), "Licence saved.")}
    onUpload={(file, meta, done) => act(async () => { await call("/api/studio/assets/upload", "POST", { mimeType: file.type, data: await fileToBase64(file), ...meta }); done(); }, "Uploaded as a draft. Approve it to use it in posts.")} />;
}

/* ---------------- Create: designed graphics and AI images ---------------- */
function Create({ call, setNotice, caps }) {
  const [options, setOptions] = useState(null);
  const [seriesList, setSeriesList] = useState([]);
  const [bible, setBible] = useState(null);
  const [f, setF] = useState({ template: "quote_card", size: "ig_feed", genre: "entertainment", title: "", subtitle: "", quote: "", author: "", logline: "", episodeNumber: "", lines: "", characterIds: [], expression: "happy" });
  const [previews, setPreviews] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState({ prompt: "", variations: 1, genre: "entertainment" });
  const [aiResult, setAiResult] = useState(null);
  useEffect(() => { call("/api/studio/options").then(setOptions).catch((e) => setNotice(e.message)); call("/api/studio/series").then(setSeriesList).catch(() => {}); }, []);
  const pickSeries = async (id) => { setBible(id ? await call(`/api/studio/series/${id}`) : null); setF((x) => ({ ...x, characterIds: [] })); };
  if (!options) return <p>Loading…</p>;
  const fields = TEMPLATE_FIELDS[f.template] || [];
  const render = async (save) => {
    setBusy(true);
    try {
      const r = await call("/api/studio/graphics/render", "POST", { template: f.template, size: f.size, genre: f.genre, save, title: f.title || undefined, seriesId: bible?.series.id, spec: buildGraphicSpec(f.template, f, bible?.series) });
      if (save) { setNotice(`Saved ${r.results.length} image(s) to the library as drafts.`); setPreviews([]); } else setPreviews(r.results);
    } catch (e) { setNotice(e.message); } finally { setBusy(false); }
  };
  const generate = async () => {
    setBusy(true); setAiResult(null);
    try { setAiResult(await call("/api/studio/images/generate", "POST", { ...ai, seriesId: bible?.series.id })); } catch (e) { setNotice(e.message); setAiResult({ error: e.message }); } finally { setBusy(false); }
  };
  const imageProvider = caps?.providers.image.find((p) => p.usedFor === "ai_image");
  return (
    <div>
      <h3>Designed graphics (free, made by NOVA)</h3>
      <div className="compose-panel">
        <select value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })}>{options.templates.map((t) => <option key={t}>{t}</option>)}</select>
        <select value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })}>{Object.entries(options.sizes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={f.genre} onChange={(e) => setF({ ...f, genre: e.target.value })}>{Object.entries(options.genres).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        {fields.includes("title") && <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Title" />}
        {fields.includes("subtitle") && <input value={f.subtitle} onChange={(e) => setF({ ...f, subtitle: e.target.value })} placeholder="Subtitle" />}
        {fields.includes("quote") && <textarea rows={3} value={f.quote} onChange={(e) => setF({ ...f, quote: e.target.value })} placeholder="Quote" />}
        {fields.includes("author") && <input value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} placeholder="Who said it" />}
        {fields.includes("logline") && <input value={f.logline} onChange={(e) => setF({ ...f, logline: e.target.value })} placeholder="One-line summary" />}
        {fields.includes("episodeNumber") && <input value={f.episodeNumber} onChange={(e) => setF({ ...f, episodeNumber: e.target.value })} placeholder="Episode number" />}
        {(fields.includes("stats") || fields.includes("slides")) && <textarea rows={4} value={f.lines} onChange={(e) => setF({ ...f, lines: e.target.value })} placeholder={fields.includes("stats") ? "One per line: value | label" : "One slide per line: title | text"} />}
        {(fields.includes("characters") || fields.includes("character")) && <div>
          <select value={bible?.series.id || ""} onChange={(e) => pickSeries(e.target.value)}><option value="">Choose a series for characters…</option>{seriesList.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
          {bible?.characters.map((c) => <label className="row" key={c.id}><input type="checkbox" checked={f.characterIds.includes(c.id)} onChange={(e) => setF({ ...f, characterIds: e.target.checked ? [...f.characterIds, c.id].slice(0, 3) : f.characterIds.filter((x) => x !== c.id) })} /> {c.name}</label>)}
          <select value={f.expression} onChange={(e) => setF({ ...f, expression: e.target.value })}>{options.expressions.map((x) => <option key={x}>{x}</option>)}</select></div>}
        <div className="row"><button disabled={busy} onClick={() => render(false)}>Preview</button><button className="go" disabled={busy} onClick={() => render(true)}>Save to library</button></div>
        {previews.map((p, i) => <img key={i} className="preview" src={p.preview} alt="preview" />)}
      </div>
      <h3>AI images</h3>
      {!imageProvider?.available ? <div className="card"><Badge tone="grey">not configured</Badge> <small className="line">{imageProvider?.reason || "Checking…"}. Meanwhile use designed graphics above, or upload your own image in the Library tab. NOVA never switches to a paid provider.</small></div> : (
        <div className="compose-panel">
          <textarea rows={3} value={ai.prompt} onChange={(e) => setAi({ ...ai, prompt: e.target.value })} placeholder="Describe the picture (no text inside the image)" />
          <select value={ai.genre} onChange={(e) => setAi({ ...ai, genre: e.target.value })}>{Object.entries(options.genres).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select value={ai.variations} onChange={(e) => setAi({ ...ai, variations: Number(e.target.value) })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} variation{n > 1 ? "s" : ""}</option>)}</select>
          <small className="line">Uses your free Cloudflare allowance, with NOVA's own daily cap. A used slot is not refunded if a generation fails. Results are drafts until you approve them in the Library.</small>
          <button className="go" disabled={busy || ai.prompt.trim().length < 5} onClick={generate}>{busy ? "Generating…" : "Generate"}</button>
          {aiResult && <div>{aiResult.stopped && <small className="line problems">{aiResult.stopped}</small>}{aiResult.error && <small className="line problems">{aiResult.error}</small>}<div className="grid">{(aiResult.assets || []).map((a) => <AssetCard key={a.id} asset={a} methods={caps?.methods} />)}</div></div>}
        </div>)}
    </div>
  );
}

/* ---------------- Series, characters and episodes ---------------- */
export function ScriptView({ script, flags }) {
  if (!script) return null;
  return (
    <div className="compose-panel">
      <b>Script ({script.totalSeconds}s)</b>
      {flags?.requiresApproval && <small className="line problems">Needs your approval before anything is produced or published: {flags.reasons.join(", ")}</small>}
      {script.scenes.map((s) => <div key={s.number}><b>Scene {s.number}</b> <small>{s.setting} · {s.durationSec}s{s.musicMood ? ` · music: ${s.musicMood}` : ""}</small>
        {s.lines.map((l, i) => <small className="line" key={i}><b>{l.character}</b> ({l.emotion}): {l.text}</small>)}</div>)}
    </div>
  );
}
export function SeriesView({ bible, art = {}, busy, onSuggest, onPropose, onScript, onBuildVideo, onSaveArt, suggestions, onAddSuggestion, scripts = {} }) {
  const nameOf = (id) => bible.characters.find((c) => c.id === id)?.name || "?";
  return (
    <div>
      <p><b>{bible.series.title}</b> · {bible.series.genre} · audience: {bible.series.audience} · rated {bible.series.contentRating}<small className="line">{bible.series.premise}</small></p>
      <h3>Cast</h3>
      <div className="grid">{bible.characters.map((c) => <div className="card" key={c.id}>
        {art[c.id] && <img className="preview" src={art[c.id]} alt={c.name} />}
        <b>{c.name}</b><small className="line">{c.role}</small><small className="line">{(c.personality?.traits || []).join(", ")}</small>
        <button disabled={busy} onClick={() => onSaveArt(c, true)}>Save expression sheet to library</button></div>)}</div>
      <div className="row"><button disabled={busy} onClick={onSuggest}>Suggest new characters (AI)</button></div>
      {suggestions?.map((s) => <div className="card" key={s.name}><b>{s.name}</b> · {s.role}<small className="line">{s.personality.traits.join(", ")}</small><button className="go" disabled={busy} onClick={() => onAddSuggestion(s)}>Add to cast</button></div>)}
      <h3>Relationships</h3>
      {!bible.relationships.length && <small className="line">None yet.</small>}
      {bible.relationships.map((r) => <small className="line" key={r.id}>{nameOf(r.aId)} → {r.kind.replace("_", " ")} → {nameOf(r.bId)}{r.description ? `: ${r.description}` : ""}</small>)}
      <h3>Episodes</h3>
      <div className="row"><button className="go" disabled={busy || bible.characters.length < 2} onClick={onPropose}>Propose next episode (AI)</button></div>
      {bible.episodes.map((e) => <div className="card" key={e.id}><b>#{e.number} {e.title}</b> <Badge>{e.status}</Badge><small className="line">{e.logline}</small>
        {e.outline?.beats?.map((b, i) => <small className="line" key={i}>{i + 1}. {b.summary}</small>)}
        <button disabled={busy} onClick={() => onScript(e)}>{e.script ? "Redraft script" : "Draft script (AI)"}</button>
        {e.script && <button className="go" disabled={busy} onClick={() => onBuildVideo(e)}>Build editable video project</button>}
        <ScriptView script={scripts[e.id]?.script || e.script} flags={scripts[e.id]?.flags || e.flags} /></div>)}
      {bible.events.length > 0 && <div><h3>Story so far</h3>{bible.events.slice(0, 8).map((ev) => <small className="line" key={ev.id}>{ev.text}</small>)}</div>}
    </div>
  );
}
function Series({ call, setNotice, onOpenScenes }) {
  const [list, setList] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [bible, setBible] = useState(null);
  const [art, setArt] = useState({});
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState(null);
  const [scripts, setScripts] = useState({});
  const loadList = () => call("/api/studio/series").then(setList).catch((e) => setNotice(e.message));
  useEffect(() => { loadList(); call("/api/studio/series-templates").then(setTemplates).catch(() => {}); }, []);
  const open = async (id) => {
    try {
      const b = await call(`/api/studio/series/${id}`); setBible(b); setArt({}); setSuggestions(null);
      for (const c of b.characters) call("/api/studio/character-art/preview", "POST", { appearance: c.appearance, expression: "happy" }).then((r) => setArt((a) => ({ ...a, [c.id]: r.image }))).catch(() => {});
    } catch (e) { setNotice(e.message); }
  };
  const act = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (ok) setNotice(ok); return r; } catch (e) { setNotice(e.message); } finally { setBusy(false); } };
  if (bible) return <div><button onClick={() => { setBible(null); loadList(); }}>← All series</button>
    <SeriesView bible={bible} art={art} busy={busy} suggestions={suggestions} scripts={scripts}
      onSuggest={() => act(async () => setSuggestions((await call(`/api/studio/series/${bible.series.id}/suggest-cast`, "POST", {})).suggestions))}
      onAddSuggestion={(s) => act(async () => { await call(`/api/studio/series/${bible.series.id}/characters`, "POST", s); setSuggestions((x) => x.filter((y) => y.name !== s.name)); await open(bible.series.id); }, `${s.name} joined the cast.`)}
      onPropose={() => act(async () => { await call(`/api/studio/series/${bible.series.id}/episodes/propose`, "POST", {}); await open(bible.series.id); }, "Episode outline saved.")}
      onScript={(e) => act(async () => { const r = await call(`/api/studio/episodes/${e.id}/script`, "POST", {}); setScripts((x) => ({ ...x, [e.id]: r })); await open(bible.series.id); }, "Script drafted.")}
      onBuildVideo={(e) => act(async () => { const r = await call(`/api/studio/episodes/${e.id}/project`, "POST", {}); setNotice(r.note); onOpenScenes(); }, "Editable video project created.")}
      onSaveArt={(c, sheet) => act(() => call(`/api/studio/characters/${c.id}/art`, "POST", { sheet }), "Saved to the library as a draft.")} /></div>;
  return (
    <div>
      <h3>Your series</h3>
      {!list.length && <p>No series yet. Start from a template below; everything in it is editable.</p>}
      {list.map((s) => <div className="card" key={s.id}><b>{s.title}</b> <small>{s.genre}</small><small className="line">{s.premise}</small><button onClick={() => open(s.id)}>Open</button></div>)}
      <h3>Start from a template</h3>
      {templates.map((t) => <div className="card" key={t.key}><b>{t.title}</b> <small>{t.audience === "young" ? "for younger audiences" : "general"}</small><small className="line">{t.premise}</small><small className="line">Starter cast: {t.cast.join(", ")}</small>
        <button className="go" disabled={busy} onClick={() => act(async () => { const r = await call("/api/studio/series/from-template", "POST", { template: t.key }); await loadList(); await open(r.series.id); }, `${t.title} created.`)}>Create</button></div>)}
    </div>
  );
}

/* ---------------- Studio shell ---------------- */
export function Studio({ call, setNotice }) {
  const [part, setPart] = useState("overview");
  const [animationMode, setAnimationMode] = useState("scenes");
  const [caps, setCaps] = useState(null);
  useEffect(() => { call("/api/studio/capabilities").then(setCaps).catch(() => {}); }, [part]);
  return (
    <div className="studio">
      <h2>Studio</h2>
      <div className="row">{[["overview", "Overview"], ["create", "Create"], ["library", "Library"], ["series", "Series"], ["videos", "Videos"], ["animation", "Animation Studio"]].map(([k, label]) => <button key={k} className={part === k ? "on" : ""} onClick={() => setPart(k)}>{label}</button>)}</div>
      {part === "overview" && <Overview call={call} setNotice={setNotice} />}
      {part === "create" && <Create call={call} setNotice={setNotice} caps={caps} />}
      {part === "library" && <Library call={call} setNotice={setNotice} />}
      {part === "animation" && <div className="animation-workspace">
        <div className="row" role="tablist" aria-label="Animation workflow">
          <button className={animationMode === "scenes" ? "on" : ""} onClick={() => setAnimationMode("scenes")}>AI scene builder</button>
          <button className={animationMode === "director" ? "on" : ""} onClick={() => setAnimationMode("director")}>Character director</button>
        </div>
        {animationMode === "scenes" ? <Projects call={call} setNotice={setNotice} /> : <Animation />}
      </div>}
      {part === "videos" && <Videos call={call} setNotice={setNotice} />}
      {part === "series" && <Series call={call} setNotice={setNotice} onOpenScenes={() => { setPart("animation"); setAnimationMode("scenes"); }} />}
    </div>
  );
}
