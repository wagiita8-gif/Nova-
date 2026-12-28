import { useEffect, useRef, useState } from "react";
import { frame, filmDuration, VOICE_NAMES, ensureDistinctVoices } from "./engine/film.js";
import { DEMO_FILM } from "./engine/demo-film.js";
import { call } from "./App.jsx";

const EXPRESSIONS = ["neutral", "happy", "sad", "angry", "surprised", "wink", "love", "worried"];
const GESTURES = ["wave", "point", "shrug", "cheer", "hips", "startle"];

export function Animation() {
  const [time, setTime] = useState(0), [playing, setPlaying] = useState(false);
  const [film, setFilm] = useState(() => ensureDistinctVoices(structuredClone(DEMO_FILM))), [prompt, setPrompt] = useState(""), [status, setStatus] = useState("");
  const [filmId, setFilmId] = useState(""), [busy, setBusy] = useState(false);
  const [renderId, setRenderId] = useState(""), [renderState, setRenderState] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const previewClips = useRef([]);
  const previewTimers = useRef([]);
  const previewAudioContext = useRef(null);
  const previewKey = useRef("");
  const [includeVoices, setIncludeVoices] = useState(true);
  const [savedFilms, setSavedFilms] = useState([]);
  const [selectedSaved, setSelectedSaved] = useState("");
  const [selectedScene, setSelectedScene] = useState(0);
  const [selectedShot, setSelectedShot] = useState(0);
  const [selectedCharacter, setSelectedCharacter] = useState("");
  const [selectedEvent, setSelectedEvent] = useState(null);
  const total = filmDuration(film);
  const scene = film.scenes[selectedScene] || film.scenes[0];
  const sceneDuration = scene.shots.reduce((sum, shot) => sum + shot.seconds, 0);
  const sceneOffset = film.scenes.slice(0, selectedScene).reduce((sum, item) => sum + item.shots.reduce((n, shot) => n + shot.seconds, 0), 0);
  let shotOffset = 0;
  const timelineItems = scene.shots.flatMap((shot, shotIndex) => {
    const items = shot.events.map((event, eventIndex) => ({ ...event, sceneAt: event.at + shotOffset, shotIndex, eventIndex }));
    shotOffset += shot.seconds;
    return items;
  }).sort((a, b) => a.sceneAt - b.sceneAt);
  const charactersInScene = film.cast.filter((c) => scene.start[c.id]);
  const characterId = charactersInScene.some((c) => c.id === selectedCharacter) ? selectedCharacter : charactersInScene[0]?.id || "";
  const selected = selectedEvent ? film.scenes[selectedEvent.sceneIndex]?.shots[selectedEvent.shotIndex]?.events[selectedEvent.eventIndex] : null;
  const selectedShotData = selectedEvent ? film.scenes[selectedEvent.sceneIndex]?.shots[selectedEvent.shotIndex] : null;

  useEffect(() => {
    call("/api/animation/films").then(setSavedFilms).catch((e) => setStatus(e.message));
  }, []);

  const stopPreviewAudio = () => {
    previewTimers.current.forEach(clearTimeout);
    previewTimers.current = [];
    previewClips.current.forEach((clip) => { try { clip.source?.stop(); } catch {} clip.source = null; });
  };

  const preparePreviewAudio = async () => {
    const AudioContextType = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextType) throw new Error("This browser does not support audio preview.");
    if (!previewAudioContext.current) previewAudioContext.current = new AudioContextType();
    await previewAudioContext.current.resume();
    const events = [];
    let sceneOffset = 0;
    for (const s of film.scenes) {
      let shotOffset = 0;
      for (const shot of s.shots) {
        for (const event of shot.events || []) {
          if (event.type === "say" && String(event.text || "").trim()) {
            const character = film.cast.find((item) => item.id === event.who);
            events.push({ who: event.who, text: event.text, voice: character?.voice || "Kore", at: sceneOffset + shotOffset + event.at });
          }
        }
        shotOffset += shot.seconds;
      }
      sceneOffset += shotOffset;
    }
    const key = JSON.stringify(events);
    if (key === previewKey.current && previewClips.current.length === events.length) return;
    const clips = [];
    for (const event of events) {
      const generated = await call("/api/studio/creator/narrate", "POST", { text: event.text, voice: event.voice });
      const audioData = await call(`/api/studio/creator/audio/${encodeURIComponent(generated.audioId)}`);
      const wav = Uint8Array.from(atob(audioData.audio), (char) => char.charCodeAt(0)).buffer;
      const buffer = await previewAudioContext.current.decodeAudioData(wav);
      const raw = atob(audioData.pcm), samples = raw.length / 2, windowSize = Math.max(1, Math.round(audioData.rate / 30)), envelope = [];
      for (let start = 0; start < samples; start += windowSize) {
        const end = Math.min(samples, start + windowSize);
        let sum = 0;
        for (let i = start; i < end; i++) {
          let value = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
          if (value > 32767) value -= 65536;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / Math.max(1, end - start));
        envelope.push(Math.pow(Math.max(0, Math.min(1, (rms - 220) / 3300)), 0.72));
      }
      clips.push({ ...event, seconds: generated.seconds, rate: audioData.rate, envelope, buffer, source: null });
    }
    previewClips.current = clips;
    previewKey.current = key;
    if (!clips.length) throw new Error("Add dialogue before playing a voiced preview.");
  };

  const startPreviewAudio = (fromTime = 0) => {
    stopPreviewAudio();
    const context = previewAudioContext.current;
    if (!context) return;
    for (const clip of previewClips.current) {
      const offset = Math.max(0, fromTime - clip.at);
      if (offset >= clip.buffer.duration) continue;
      const source = context.createBufferSource();
      source.buffer = clip.buffer;
      source.connect(context.destination);
      clip.source = source;
      source.start(context.currentTime + Math.max(0, clip.at - fromTime), offset);
    }
  };

  const playPreview = async () => {
    if (playing) {
      stopPreviewAudio(); setPlaying(false); return;
    }
    const startAt = time >= total ? 0 : time;
    if (includeVoices) {
      try {
        setStatus("Preparing character voices for preview…");
        await preparePreviewAudio();
      } catch (e) { setStatus(e.message); return; }
    } else {
      previewClips.current = [];
      previewKey.current = "";
    }
    setTime(startAt);
    if (includeVoices) startPreviewAudio(startAt);
    setStatus(includeVoices ? "Playing animation with character voices and captions." : "Playing silent animation preview.");
    setPlaying(true);
  };

  const loadSaved = async (id) => {
    if (!id) return;
    setBusy(true); setStatus("Loading saved film…");
    try {
      const result = await call(`/api/animation/films/${encodeURIComponent(id)}`);
      setFilm(result.film); setFilmId(id); setSelectedSaved(id);
      setTime(0); setPlaying(false); setRenderId(""); setRenderState(""); setVideoUrl("");
      setSelectedScene(0); setSelectedShot(0); setSelectedEvent(null); setSelectedCharacter(result.film.cast[0]?.id || "");
      setStatus("Saved editable film loaded.");
    } catch (e) { setStatus(e.message); }
    finally { setBusy(false); }
  };

  const make = async () => {
    setBusy(true); setStatus("Directing…"); setFilmId(""); setSelectedSaved(""); setRenderId(""); setRenderState(""); setVideoUrl("");
    try {
      const next = await call("/api/animation/direct", "POST", { prompt });
      setFilm(next); setTime(0); setPlaying(false); setSelectedScene(0); setSelectedShot(0); setSelectedEvent(null);
      setSelectedCharacter(next.cast[0]?.id || "");
      setStatus("Film directed. Review the scenes, edit actions, then save or export.");
    } catch (e) { setStatus(e.message); }
    finally { setBusy(false); }
  };

  const save = async () => {
    setBusy(true); setStatus("Saving editable film…");
    try {
      const result = filmId
        ? await call(`/api/animation/films/${encodeURIComponent(filmId)}`, "PUT", { film })
        : await call("/api/animation/films", "POST", { film });
      setFilmId(result.id); setSelectedSaved(result.id);
      setSavedFilms((rows) => [{ id: result.id, title: film.title || "Untitled" }, ...rows.filter((x) => x.id !== result.id)]);
      setStatus("Editable film saved.");
      return result.id;
    } catch (e) { setStatus(e.message); throw e; }
    finally { setBusy(false); }
  };

  const exportFilm = async () => {
    setBusy(true); setStatus("Saving changes and preparing MP4…"); setVideoUrl(""); setRenderId(""); setRenderState("Starting");
    try {
      const id = await save();
      const job = await call(`/api/animation/films/${encodeURIComponent(id)}/render`, "POST", { includeVoices });
      setRenderId(job.id); setRenderState("Rendering"); setStatus("MP4 rendering started. Keep NOVA available while the server renders.");
    } catch (e) { setStatus(e.message); setRenderState("Failed"); }
    finally { setBusy(false); }
  };

  const updateEvent = (patch) => {
    if (!selectedEvent) return;
    setFilm((current) => {
      const next = structuredClone(current);
      Object.assign(next.scenes[selectedEvent.sceneIndex].shots[selectedEvent.shotIndex].events[selectedEvent.eventIndex], patch);
      return next;
    });
    setVideoUrl("");
  };

  const updateCharacterVoice = (characterId, voice) => {
    setFilm((current) => {
      const next = structuredClone(current);
      const character = next.cast.find((item) => item.id === characterId);
      if (!character) return current;
      character.voice = voice;
      return next;
    });
    setVideoUrl("");
  };

  const removeEvent = () => {
    if (!selectedEvent) return;
    setFilm((current) => {
      const next = structuredClone(current);
      next.scenes[selectedEvent.sceneIndex].shots[selectedEvent.shotIndex].events.splice(selectedEvent.eventIndex, 1);
      return next;
    });
    setSelectedEvent(null); setVideoUrl("");
  };

  const addEvent = (type) => {
    const shot = scene.shots[selectedShot];
    if (!shot || !characterId) return;
    const at = Math.min(0.5, Math.max(0, shot.seconds - 0.2));
    const dur = Math.max(0.2, Math.min(1.5, shot.seconds - at));
    const event = type === "say"
      ? { who: characterId, type, at, dur, text: "Hello there!" }
      : type === "gesture"
        ? { who: characterId, type, at, dur, name: "wave" }
        : type === "expression"
          ? { who: characterId, type, at, value: "happy" }
          : { who: characterId, type: "walk", at, dur, to: Math.min(1400, (scene.start[characterId]?.x || 480) + 180) };
    const eventIndex = shot.events.length;
    setFilm((current) => {
      const next = structuredClone(current);
      next.scenes[selectedScene].shots[selectedShot].events.push(event);
      return next;
    });
    setSelectedEvent({ sceneIndex: selectedScene, shotIndex: selectedShot, eventIndex });
    const shotStart = scene.shots.slice(0, selectedShot).reduce((n, item) => n + item.seconds, 0);
    setTime(sceneOffset + shotStart + at);
    setVideoUrl("");
  };

  useEffect(() => {
    if (!renderId || videoUrl || renderState === "Failed") return;
    let active = true;
    const check = async () => {
      try {
        const rows = await call("/api/studio/videos");
        const job = rows.find((v) => v.id === renderId);
        if (!active || !job) return;
        if (job.status === "failed") { setRenderState("Failed"); setStatus(job.error || "MP4 rendering failed."); return; }
        if (job.status === "ready") {
          const result = await call(`/api/studio/videos/${encodeURIComponent(renderId)}`);
          if (!active) return;
          setVideoUrl(result.video); setRenderState("Ready"); setStatus("MP4 export is ready.");
        } else {
          setRenderState(`Rendering${Number.isFinite(job.progress) ? ` · ${job.progress}%` : "…"}`);
        }
      } catch (e) { if (active) setStatus(e.message); }
    };
    check();
    const timer = setInterval(check, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [renderId, videoUrl, renderState]);

  useEffect(() => {
    if (!playing) return;
    let id, last = performance.now();
    const tick = (now) => {
      const step = Math.max(0, now - last) / 1000;
      last = now;
      setTime((t) => Math.min(total, t + step));
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, total]);
  useEffect(() => { if (time >= total) { stopPreviewAudio(); setPlaying(false); } }, [time, total]);

  return (
    <div>
      <div className="row">
        <textarea aria-label="Story" placeholder="Describe your story" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button className="go" disabled={!prompt.trim() || busy || renderState === "Rendering"} onClick={make}>Animate</button>
      </div>
      <div className="row">
        <select aria-label="Saved films" value={selectedSaved} disabled={busy || !savedFilms.length} onChange={(e) => loadSaved(e.target.value)}>
          <option value="">Open a saved film…</option>
          {savedFilms.map((item) => <option key={item.id} value={item.id}>{item.title || "Untitled"}</option>)}
        </select>
        <select aria-label="Scene" value={selectedScene} onChange={(e) => { setSelectedScene(Number(e.target.value)); setSelectedShot(0); setSelectedEvent(null); }}>
          {film.scenes.map((item, i) => <option key={i} value={i}>Scene {i + 1}</option>)}
        </select>
      </div>
      <span>{status}</span>
      <h3>{film.title}</h3>
      <small>Press Play to hear each character speak in their assigned Gemini voice while the animation runs. Captions and mouth movement are shown during the preview. Export MP4 to save the finished voiced animation.</small>
      <div className="film" dangerouslySetInnerHTML={{ __html: frame(film, time, { audioClips: previewClips.current }) }} />
      <div className="row">
        <button className="go" onClick={playPreview} disabled={busy}>{playing ? "Pause preview" : "Play with voices"}</button>
        <button onClick={() => { stopPreviewAudio(); setTime(0); setPlaying(false); }}>Restart</button>
        <span>{time.toFixed(1)}s of {total}s</span>
      </div>
      <input type="range" aria-label="Time" min="0" max={total} step="0.05" value={time} onChange={(e) => { stopPreviewAudio(); setPlaying(false); setTime(+e.target.value); }} />

      <h3>Scene timeline</h3>
      <div className="row">
        <select value={selectedShot} onChange={(e) => setSelectedShot(Number(e.target.value))}>
          {scene.shots.map((shot, i) => <option key={i} value={i}>Shot {i + 1} · {shot.seconds}s</option>)}
        </select>
        <select value={characterId} onChange={(e) => setSelectedCharacter(e.target.value)}>
          {charactersInScene.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
        </select>
      </div>
      <section className="card" aria-label="Character voice assignments">
        <h3>Character voices</h3>
        <p>Each character keeps their own Gemini voice. Dialogue is generated with that character’s selected voice on every export.</p>
        {film.cast.map((c) => <label key={`voice-${c.id}`}>
          {c.name || c.id} voice
          <select aria-label={`${c.name || c.id} voice`} value={c.voice || "Kore"} onChange={(e) => updateCharacterVoice(c.id, e.target.value)}>
            {VOICE_NAMES.filter((voice) => voice === c.voice || !film.cast.some((other) => other.id !== c.id && other.voice === voice)).map((voice) => <option key={voice} value={voice}>{voice}</option>)}
          </select>
          <small>Unique voice assignment · saved with this film</small>
        </label>)}
      </section>
      {film.cast.map((c) => {
        const trackEvents = timelineItems.filter((e) => e.who === c.id && e.dur !== undefined);
        return <div key={c.id}><small>{c.name}</small><div className="track">
          {trackEvents.map((e) => <button key={`${e.shotIndex}-${e.eventIndex}`} title={e.name || e.text || e.type}
            style={{ left: `${(e.sceneAt / sceneDuration) * 100}%`, width: `${(e.dur / sceneDuration) * 100}%` }}
            onClick={() => { setPlaying(false); setTime(sceneOffset + e.sceneAt + e.dur / 2); setSelectedEvent({ sceneIndex: selectedScene, shotIndex: e.shotIndex, eventIndex: e.eventIndex }); }}>{e.name || e.type}</button>)}
        </div></div>;
      })}
      <div className="row" style={{ flexWrap: "wrap" }}>
        {timelineItems.map((e) => <button key={`${e.shotIndex}-${e.eventIndex}`} className={selectedEvent?.shotIndex === e.shotIndex && selectedEvent?.eventIndex === e.eventIndex ? "on" : ""}
          onClick={() => { setSelectedEvent({ sceneIndex: selectedScene, shotIndex: e.shotIndex, eventIndex: e.eventIndex }); setTime(sceneOffset + e.sceneAt); setPlaying(false); }}>
          {e.type} · {e.who} · {e.sceneAt.toFixed(1)}s
        </button>)}
      </div>
      <div className="row">
        <button onClick={() => addEvent("say")} disabled={!characterId || busy || renderState === "Rendering"}>Add dialogue</button>
        <button onClick={() => addEvent("gesture")} disabled={!characterId || busy || renderState === "Rendering"}>Add gesture</button>
        <button onClick={() => addEvent("expression")} disabled={!characterId || busy || renderState === "Rendering"}>Add expression</button>
        <button onClick={() => addEvent("walk")} disabled={!characterId || busy || renderState === "Rendering"}>Add walk</button>
      </div>
      {selected && <div className="card">
        <div className="row spread"><b>Edit action · {selected.type}</b><button onClick={removeEvent}>Remove action</button></div>
        <label>Character
          <select value={selected.who} onChange={(e) => updateEvent({ who: e.target.value })}>
            {film.cast.filter((c) => film.scenes[selectedEvent.sceneIndex].start[c.id]).map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
          </select>
        </label>
        <label>Start time in shot (seconds)
          <input type="number" min="0" max={Math.max(0, selectedShotData.seconds - (selected.dur || 0))} step="0.1" value={selected.at} onChange={(e) => updateEvent({ at: Number(e.target.value) })} />
        </label>
        {selected.dur !== undefined && <label>Duration (seconds)
          <input type="number" min="0.2" max={Math.max(0.2, selectedShotData.seconds - selected.at)} step="0.1" value={selected.dur} onChange={(e) => updateEvent({ dur: Number(e.target.value) })} />
        </label>}
        {selected.type === "say" && <label>Dialogue
          <input maxLength="90" value={selected.text} onChange={(e) => updateEvent({ text: e.target.value })} />
        </label>}
        {selected.type === "gesture" && <label>Gesture
          <select value={selected.name} onChange={(e) => updateEvent({ name: e.target.value })}>{GESTURES.map((v) => <option key={v} value={v}>{v}</option>)}</select>
        </label>}
        {selected.type === "expression" && <label>Expression
          <select value={selected.value} onChange={(e) => updateEvent({ value: e.target.value })}>{EXPRESSIONS.map((v) => <option key={v} value={v}>{v}</option>)}</select>
        </label>}
        {["walk", "enter", "exit"].includes(selected.type) && <label>Target X
          <input type="number" min="-500" max="1460" step="1" value={selected.to} onChange={(e) => updateEvent({ to: Number(e.target.value) })} />
        </label>}
      </div>}

      <div className="row" style={{ marginTop: 16 }}>
        <label><input type="checkbox" checked={includeVoices} onChange={(e) => setIncludeVoices(e.target.checked)} /> Generate character voices (Gemini TTS)</label>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button disabled={busy || renderState === "Rendering"} onClick={save}>Save editable film</button>
        <button className="go" disabled={busy || renderState === "Rendering"} onClick={exportFilm}>Export MP4</button>
        {filmId && <small>Saved film: {filmId.slice(0, 8)}</small>}
        {renderState && <small>{renderState}</small>}
      </div>
      {videoUrl && <div>
        <h3>Finished animation</h3>
        <video controls playsInline src={videoUrl} style={{ width: "100%", maxWidth: 560, borderRadius: 12 }} />
        <p><a href={videoUrl} download={`${(film.title || "nova-animation").replace(/[^a-z0-9-_]+/gi, "-")}.mp4`}>Download MP4</a></p>
      </div>}
    </div>
  );
}
