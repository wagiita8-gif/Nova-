import { useEffect, useState } from "react";

const blank = () => ({
  type: "series", title: "", premise: "", tone: "", audience: "",
  visualStyle: "", productionNotes: "", characters: [], episodes: []
});

export function Studio({ call, setNotice }) {
  const [projects, setProjects] = useState([]);
  const [draft, setDraft] = useState(blank());
  const [selectedId, setSelectedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [character, setCharacter] = useState({ name: "", role: "", appearance: "", voice: "", personality: "", relationships: "" });
  const [episode, setEpisode] = useState({ title: "", synopsis: "", status: "idea", platform: "" });

  const selected = projects.find((p) => p.id === selectedId) || null;
  const current = selected || draft;
  const update = (patch) => selected
    ? setProjects((rows) => rows.map((p) => p.id === selected.id ? { ...p, ...patch } : p))
    : setDraft((p) => ({ ...p, ...patch }));

  const refresh = async (preferId = selectedId) => {
    const rows = await call("/api/studio/projects");
    setProjects(rows);
    if (preferId && rows.some((p) => p.id === preferId)) setSelectedId(preferId);
    else if (rows.length) setSelectedId(rows[0].id);
    else setSelectedId("");
  };

  useEffect(() => { refresh("").catch((e) => setNotice(e.message)); }, []);

  const save = async () => {
    if (!current.title.trim()) { setNotice("Give this project a title first."); return; }
    setBusy(true);
    try {
      const result = selected
        ? await call(`/api/studio/projects/${selected.id}`, "PATCH", current)
        : await call("/api/studio/projects", "POST", current);
      await refresh(result.id);
      setNotice("Studio project saved.");
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!selected || !window.confirm(`Delete "${selected.title}" from the Studio?`)) return;
    setBusy(true);
    try { await call(`/api/studio/projects/${selected.id}`, "DELETE"); await refresh(""); setDraft(blank()); setNotice("Project deleted."); }
    catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const addCharacter = () => {
    if (!character.name.trim()) return;
    update({ characters: [...(current.characters || []), { ...character, id: crypto.randomUUID() }] });
    setCharacter({ name: "", role: "", appearance: "", voice: "", personality: "", relationships: "" });
  };
  const addEpisode = () => {
    if (!episode.title.trim()) return;
    update({ episodes: [...(current.episodes || []), { ...episode, id: crypto.randomUUID() }] });
    setEpisode({ title: "", synopsis: "", status: "idea", platform: "" });
  };

  return <section className="studio">
    <div className="row spread"><div><h2>Creative Studio</h2><p>Develop series, campaigns, recurring characters and episode plans.</p></div><button onClick={() => { setSelectedId(""); setDraft(blank()); }}>New project</button></div>
    <div className="two-col">
      <div>
        <h3>Projects</h3>
        {projects.map((p) => <button key={p.id} className={`conversation ${selectedId === p.id ? "selected" : ""}`} onClick={() => setSelectedId(p.id)}>
          <b>{p.title}</b><small>{p.type.replace("_", " ")} · {(p.episodes || []).length} episodes · updated {new Date(p.updatedAt).toLocaleDateString()}</small>
        </button>)}
        {!projects.length && <p>No Studio projects yet. Create a series or campaign to start building.</p>}
      </div>
      <div>
        <div className="card">
          <h3>{selected ? "Edit project" : "New creative project"}</h3>
          <label>Project type<select value={current.type} onChange={(e) => update({ type: e.target.value })}><option value="series">Recurring series</option><option value="campaign">Campaign</option><option value="one_off">One-off production</option></select></label>
          <label>Title<input value={current.title} maxLength={160} onChange={(e) => update({ title: e.target.value })} placeholder="e.g. Fruit Drama" /></label>
          <label>Premise / concept<textarea rows="3" value={current.premise} onChange={(e) => update({ premise: e.target.value })} placeholder="What is this project about?" /></label>
          <div className="row"><label>Tone<input value={current.tone} onChange={(e) => update({ tone: e.target.value })} placeholder="Comedy, suspense…" /></label><label>Audience<input value={current.audience} onChange={(e) => update({ audience: e.target.value })} placeholder="Who is it for?" /></label></div>
          <label>Visual identity<input value={current.visualStyle} onChange={(e) => update({ visualStyle: e.target.value })} placeholder="Colour, camera, texture, character continuity…" /></label>
          <label>Production notes<textarea rows="3" value={current.productionNotes} onChange={(e) => update({ productionNotes: e.target.value })} placeholder="Provider constraints, voice notes, aspect ratios, licensing…" /></label>
          <div className="row"><button className="go" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save project"}</button>{selected && <button className="stop" disabled={busy} onClick={remove}>Delete</button>}</div>
        </div>
        <div className="card">
          <h3>Character bible</h3><p>Record consistent character details so future scripts and visual prompts have a reference.</p>
          {(current.characters || []).map((c) => <div className="comment-message" key={c.id}><b>{c.name}</b> · {c.role}<p>{c.appearance}</p><small>Voice: {c.voice || "Not defined"} · Personality: {c.personality || "Not defined"}</small><p>{c.relationships}</p><button onClick={() => update({ characters: current.characters.filter((x) => x.id !== c.id) })}>Remove</button></div>)}
          <label>Name<input value={character.name} onChange={(e) => setCharacter({ ...character, name: e.target.value })} placeholder="Character name" /></label>
          <label>Role<input value={character.role} onChange={(e) => setCharacter({ ...character, role: e.target.value })} placeholder="Lead, rival, narrator…" /></label>
          <label>Appearance<textarea rows="2" value={character.appearance} onChange={(e) => setCharacter({ ...character, appearance: e.target.value })} placeholder="Distinctive visual traits and continuity rules" /></label>
          <label>Voice<input value={character.voice} onChange={(e) => setCharacter({ ...character, voice: e.target.value })} placeholder="Voice style / delivery" /></label>
          <label>Personality<input value={character.personality} onChange={(e) => setCharacter({ ...character, personality: e.target.value })} /></label>
          <label>Relationships<input value={character.relationships} onChange={(e) => setCharacter({ ...character, relationships: e.target.value })} placeholder="Connections to other characters" /></label>
          <button onClick={addCharacter} disabled={!character.name.trim()}>Add character</button>
        </div>
        <div className="card">
          <h3>Episode planner</h3>
          {(current.episodes || []).map((ep, i) => <div className="comment-message" key={ep.id}><b>{i + 1}. {ep.title}</b><small> · {ep.status} {ep.platform && `· ${ep.platform}`}</small><p>{ep.synopsis}</p><button onClick={() => update({ episodes: current.episodes.filter((x) => x.id !== ep.id) })}>Remove</button></div>)}
          <label>Episode title<input value={episode.title} onChange={(e) => setEpisode({ ...episode, title: e.target.value })} placeholder="Episode title / hook" /></label>
          <label>Synopsis<textarea rows="3" value={episode.synopsis} onChange={(e) => setEpisode({ ...episode, synopsis: e.target.value })} placeholder="Story beats, reveal and cliffhanger…" /></label>
          <div className="row"><label>Status<select value={episode.status} onChange={(e) => setEpisode({ ...episode, status: e.target.value })}><option value="idea">Idea</option><option value="script">Script</option><option value="assets">Assets needed</option><option value="ready">Ready for review</option><option value="published">Published</option></select></label><label>Platform<input value={episode.platform} onChange={(e) => setEpisode({ ...episode, platform: e.target.value })} placeholder="Instagram, Facebook…" /></label></div>
          <button onClick={addEpisode} disabled={!episode.title.trim()}>Add episode</button>
        </div>
      </div>
    </div>
    <p className="studio-footnote">Production workspace only: this release stores creative plans and character continuity. It does not claim to generate animated footage or connect to a free video-generation API. Those providers must be verified before enabling generation.</p>
  </section>;
}
