import { useEffect, useState } from "react";
import { frame, filmDuration, sceneEvents } from "./engine/film.js";
import { DEMO_FILM } from "./engine/demo-film.js";

const total = filmDuration(DEMO_FILM);

export function Animation() {
  const [time, setTime] = useState(0), [playing, setPlaying] = useState(false);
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
  }, [playing]);
  useEffect(() => { if (time >= total) setPlaying(false); }, [time]);
  const events = sceneEvents(DEMO_FILM.scenes[0]);
  return (
    <div>
      <h3>{DEMO_FILM.title}</h3>
      <div className="film" dangerouslySetInnerHTML={{ __html: frame(DEMO_FILM, time) }} />
      <div className="row">
        <button className="go" onClick={() => { if (time >= total) setTime(0); setPlaying(!playing); }}>{playing ? "Pause" : "Play"}</button>
        <button onClick={() => { setTime(0); setPlaying(false); }}>Restart</button>
        <span>{time.toFixed(1)}s of {total}s</span>
      </div>
      <input type="range" aria-label="Time" min="0" max={total} step="0.05" value={time} onChange={(e) => { setPlaying(false); setTime(+e.target.value); }} />
      {DEMO_FILM.cast.map((c) => <div key={c.id}><small>{c.name}</small>
        <div className="track">{events.filter((e) => e.who === c.id && e.dur).map((e, i) => <button key={i} title={e.name || e.type}
          style={{ left: `${(e.at / total) * 100}%`, width: `${(e.dur / total) * 100}%` }} onClick={() => { setPlaying(false); setTime(e.at + e.dur / 2); }}>{e.name || e.type}</button>)}</div></div>)}
    </div>
  );
}
