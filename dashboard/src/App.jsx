import { useEffect, useState } from "react";

const API = import.meta.env.VITE_API || "http://localhost:3001";
const call = (path, method = "GET", body) =>
  fetch(API + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).then((r) => r.json());

export default function App() {
  const [tab, setTab] = useState("queue");
  const [status, setStatus] = useState({ paused: false, autoApprove: false });
  const [queue, setQueue] = useState([]);
  const [log, setLog] = useState([]);
  const [topic, setTopic] = useState("");
  const [msg, setMsg] = useState("");
  const [chat, setChat] = useState([]);
  const [busy, setBusy] = useState(false);
  const [schedule, setSchedule] = useState({ timezone: "Africa/Nairobi", platforms: {} });
  const [jobs, setJobs] = useState([]);
  const [platformStatus, setPlatformStatus] = useState({});
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [recommendations, setRecommendations] = useState(null);

  const refresh = async () => {
    try {
      setStatus(await call("/api/status"));
      setQueue(await call("/api/queue"));
      setLog(await call("/api/log"));
      const [s, j, p] = await Promise.all([call("/api/schedule"), call("/api/schedule/jobs"), call("/api/platforms")]);
      setSchedule(s); setJobs(j); setPlatformStatus(p);
    } catch {}
  };
  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, []);

  const generate = async () => {
    setBusy(true);
    await call("/api/ideas/generate", "POST", { topic });
    setBusy(false);
    refresh();
  };
  const send = async () => {
    if (!msg.trim()) return;
    const mine = msg; setMsg("");
    setChat((c) => [...c, { from: "you", text: mine }]);
    const r = await call("/api/chat", "POST", { message: mine });
    setChat((c) => [...c, { from: "nova", text: r.reply || r.error }]);
  };

  return (
    <div className="app">
      <header>
        <h1>Nova</h1>
        <button className={status.paused ? "go" : "stop"}
          onClick={async () => { await call(status.paused ? "/api/resume" : "/api/pause", "POST"); refresh(); }}>
          {status.paused ? "Resume" : "Pause"}
        </button>
      </header>

      <label className="row">
        <input type="checkbox" checked={status.autoApprove}
          onChange={async (e) => { await call("/api/auto-approve", "POST", { value: e.target.checked }); refresh(); }} />
        Auto-approve generated posts (publishes at scheduled time)
      </label>

      <nav>
        {["queue", "schedule", "chat", "log"].map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>

      {tab === "queue" && (
        <section>
          <div className="row">
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic (optional)" />
            <button onClick={generate} disabled={busy}>{busy ? "Thinking..." : "New idea"}</button>
          </div>
          {queue.map((i) => (
            <div className="card" key={i.id}>
              <b>{i.title}</b>
              <p>{i.caption}</p>
              <small>{(i.hashtags || []).join(" ")} · {i.status}</small>
              {i.scheduling && i.scheduling.map((entry, index) => (
                <small key={entry.platform || index} style={{ display: "block" }}>
                  {entry.platform}: {entry.scheduled_at ? new Date(entry.scheduled_at).toLocaleString() + " · " + entry.status : entry.note}
                </small>
              ))}
              {i.results && Object.entries(i.results).map(([p, r]) => (
                <small key={p} style={{ display: "block" }}>{p}: {r.ok ? "ok" : r.note}</small>
              ))}
              {(i.status === "pending" || i.status === "failed" || i.status === "approved_waiting_schedule") && (
                <div className="row">
                  <button className="go" onClick={async () => { await call(`/api/queue/${i.id}/approve`, "POST"); refresh(); }}>{i.status === "failed" ? "Retry" : i.status === "approved_waiting_schedule" ? "Schedule" : "Approve"}</button>
                  <button onClick={async () => { await call(`/api/queue/${i.id}/reject`, "POST"); refresh(); }}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {tab === "schedule" && (
        <section>
          <h2>Independent platform schedules</h2>
          <p>Timezone: Africa/Nairobi. Configure each platform separately. NOVA prepares the next day's posts automatically.</p>
          <button disabled={scheduleBusy} onClick={async () => {
            setScheduleBusy(true);
            const r = await call("/api/schedule/recommend", "POST", {});
            setRecommendations(r);
            setScheduleBusy(false);
          }}>{scheduleBusy ? "Analysing..." : "Ask NOVA for AI time recommendations"}</button>
          {recommendations && <div className="card">
            <b>AI suggestions — estimates, not proven best times</b>
            <p>{recommendations.disclaimer}</p>
            {Object.entries(recommendations.platforms || {}).map(([name, cfg]) => (
              <div key={name}>
                <b>{name}</b>: days {(cfg.days || []).join(", ")} · {(cfg.times || []).join(", ")}
                <small style={{display:"block"}}>{cfg.reason}</small>
                <button onClick={() => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], days: cfg.days || [], times: cfg.times || [] } } }))}>Use these times</button>
              </div>
            ))}
          </div>}
          {Object.entries(schedule.platforms || {}).map(([name, cfg]) => (
            <div className="card" key={name}>
              <label className="row">
                <input type="checkbox" checked={!!cfg.enabled} disabled={!platformStatus[name]?.available}
                  onChange={(e) => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], enabled: e.target.checked } } }))} />
                <b>{name}</b>
              </label>
              <small>{platformStatus[name]?.available ? "Publishing adapter connected" : "Not connected yet — scheduling is disabled until publishing is implemented/configured."}</small>
              <small>Days (1=Mon … 7=Sun), comma separated</small>
              <input value={(cfg.days || []).join(",")} onChange={(e) => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], days: e.target.value.split(",").map(Number).filter((n) => n >= 1 && n <= 7) } } }))} />
              <small>Posting times, 24-hour format, comma separated</small>
              <input value={(cfg.times || []).join(",")} onChange={(e) => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], times: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) } } }))} placeholder="09:00,18:30" />
            </div>
          ))}
          <button className="go" disabled={scheduleBusy} onClick={async () => {
            setScheduleBusy(true);
            const result = await call("/api/schedule", "PUT", schedule);
            setSchedule(result);
            setScheduleBusy(false);
            refresh();
          }}>{scheduleBusy ? "Saving..." : "Save schedules"}</button>
          <h3>Upcoming publishing jobs</h3>
          {jobs.map((j) => <div className="card" key={j.id}>
            <b>{j.platform}</b> · {j.status}
            <small style={{display:"block"}}>{new Date(j.scheduled_at).toLocaleString()}</small>
            <small>Item: {j.item_id} · Attempts: {j.attempts}</small>
          </div>)}
          {!jobs.length && <p>No publishing jobs scheduled yet.</p>}
        </section>
      )}

      {tab === "chat" && (
        <section>
          {chat.map((c, i) => <div key={i} className={"bubble " + c.from}>{c.text}</div>)}
          <div className="row">
            <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Talk to Nova" />
            <button onClick={send}>Send</button>
          </div>
        </section>
      )}

      {tab === "log" && (
        <section>
          {log.map((l, i) => (
            <div className="card" key={i}>
              <b>{l.type}</b> <small>{new Date(l.time).toLocaleString()}</small>
              <pre>{JSON.stringify(l.details)}</pre>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
