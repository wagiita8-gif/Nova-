import { useEffect, useState } from "react";
import { frame, filmDuration, sceneEvents } from "./engine/film.js";
import { DEMO_FILM } from "./engine/demo-film.js";
import { call } from "./App.jsx";


export function Animation() {
  const [time, setTime] = useState(0), [playing, setPlaying] = useState(false);
  const [film, setFilm] = useState(DEMO_FILM), [prompt, setPrompt] = useState(""), [status, setStatus] = useState("");
  const total = filmDuration(film);
  const make = async () => {
    setStatus("Directing…");
    try { setFilm(await call("/api/animation/direct", "POST", { prompt })); setTime(0); setPlaying(false); setStatus(""); } catch (e) { setStatus(e.message); }
  };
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
  useEffect(() => { if (time >= total) setPlaying(false); }, [time]);
  const events = sceneEvents(film.scenes[0]);
  return (
    <div>
      <textarea aria-label="Story" placeholder="Describe your story" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <button className="go" disabled={!prompt.trim()} onClick={make}>Animate</button> <span>{status}</span>
      <h3>{film.title}</h3>
      <div className="film" dangerouslySetInnerHTML={{ __html: frame(film, time) }} />
      <div className="row">
        <button className="go" onClick={() => { if (time >= total) setTime(0); setPlaying(!playing); }}>{playing ? "Pause" : "Play"}</button>
        <button onClick={() => { setTime(0); setPlaying(false); }}>Restart</button>
        <span>{time.toFixed(1)}s of {total}s</span>
      </div>
      <input type="range" aria-label="Time" min="0" max={total} step="0.05" value={time} onChange={(e) => { setPlaying(false); setTime(+e.target.value); }} />
      {film.cast.map((c) => <div key={c.id}><small>{c.name}</small>
        <div className="track">{events.filter((e) => e.who === c.id && e.dur).map((e, i) => <button key={i} title={e.name || e.type}
          style={{ left: `${(e.at / total) * 100}%`, width: `${(e.dur / total) * 100}%` }} onClick={() => { setPlaying(false); setTime(e.at + e.dur / 2); }}>{e.name || e.type}</button>)}</div></div>)}
    </div>
  );
}
