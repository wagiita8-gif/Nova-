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

  const refresh = async () => {
    try {
      setStatus(await call("/api/status"));
      setQueue(await call("/api/queue"));
      setLog(await call("/api/log"));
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
        Auto-approve (Nova posts without asking)
      </label>

      <nav>
        {["queue", "chat", "log"].map((t) => (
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
              {i.results && Object.entries(i.results).map(([p, r]) => (
                <small key={p} style={{ display: "block" }}>{p}: {r.ok ? "ok" : r.note}</small>
              ))}
              {(i.status === "pending" || i.status === "failed") && (
                <div className="row">
                  <button className="go" onClick={async () => { await call(`/api/queue/${i.id}/approve`, "POST"); refresh(); }}>{i.status === "failed" ? "Retry" : "Approve"}</button>
                  <button onClick={async () => { await call(`/api/queue/${i.id}/reject`, "POST"); refresh(); }}>Reject</button>
                </div>
              )}
            </div>
          ))}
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
