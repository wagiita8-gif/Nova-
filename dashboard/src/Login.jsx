import { useEffect, useState } from "react";
import App, { call } from "./App.jsx";
import { Projects } from "./Projects.jsx";
import { Videos } from "./Videos.jsx";
import { MemberHelp } from "./MemberHelp.jsx";
import { MemberQueue } from "./MemberQueue.jsx";
import { MemberConnections } from "./MemberConnections.jsx";

const signedIn = () => sessionStorage.getItem("nova_api_key") ? "owner" : localStorage.getItem("nova_token") ? "member" : "";
const signOut = () => { sessionStorage.removeItem("nova_api_key"); localStorage.removeItem("nova_token"); location.reload(); };
const MODES = { login: "Sign in", register: "Use invite", owner: "Owner key" };

export function Invite({ call, setNotice }) {
  const [email, setEmail] = useState(""), [code, setCode] = useState("");
  return <div>
    <label>Invite someone to Studio scenes<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their email" /></label>
    <div className="row"><button onClick={() => call("/api/auth/invite", "POST", { email }).then((r) => setCode(r.invite)).catch((e) => setNotice(e.message))}>Create invite</button>
      <button onClick={signOut}>Sign out</button></div>
    {code && <label>Send them this code (valid 3 days)<textarea readOnly value={code} onFocus={(e) => e.target.select()} /></label>}
  </div>;
}

function Member() {
  const [tab, setTab] = useState("Scenes"), [notice, setNotice] = useState("");
  const [preferences, setPreferences] = useState(null), [savingPreferences, setSavingPreferences] = useState(false);
  useEffect(() => { call("/api/member/settings").then(setPreferences).catch((e) => setNotice(e.message)); }, []);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("member_oauth") || ["facebook", "instagram", "tiktok", "youtube"].some((platform) => params.get("member_" + platform) === "connected")) setTab("Connections");
  }, []);
  const changeAutoApprove = async (value) => {
    setSavingPreferences(true);
    try { setPreferences(await call("/api/member/settings", "PUT", { autoApprove: value })); setNotice(value ? "Auto-approve is on. Eligible posts can be approved automatically." : "Auto-approve is off. New posts will wait for your approval."); }
    catch (e) { setNotice(e.message); }
    finally { setSavingPreferences(false); }
  };
  return <div className="app">
    <header><h1>NOVA Studio</h1><button onClick={signOut}>Sign out</button></header>
    <MemberHelp />
    <section className="member-preferences" aria-label="Publishing preferences"><h2>Publishing preferences</h2><label className="member-auto-approve"><input type="checkbox" checked={preferences?.autoApprove ?? true} disabled={!preferences || savingPreferences} onChange={(e) => changeAutoApprove(e.target.checked)} /><span><strong>Auto-approve</strong><small>{preferences ? (preferences.autoApprove ? "On — eligible future posts can be approved automatically." : "Off — new posts wait for your approval.") : "Loading your private settings…"}</small></span></label><p className="muted">This preference belongs to your account and does not affect the NOVA owner or other invitees. Posts already approved or scheduled are not cancelled when you turn this off.</p></section>
    {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}
    <nav>{["Scenes", "Videos", "My drafts", "Connections"].map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</nav>
    {tab === "Scenes" ? <Projects call={call} setNotice={setNotice} member /> : tab === "Videos" ? <Videos call={call} setNotice={setNotice} member /> : tab === "My drafts" ? <MemberQueue call={call} setNotice={setNotice} /> : <MemberConnections call={call} setNotice={setNotice} />}
  </div>;
}

export default function Root() {
  const [who, setWho] = useState(signedIn), [mode, setMode] = useState("login"), [f, setF] = useState({}), [error, setError] = useState("");
  if (who) return who === "owner" ? <App /> : <Member />;
  const field = (k, label, type) => <label>{label}<input type={type} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  const submit = async (e) => {
    e.preventDefault(); setError("");
    if (mode === "owner") { sessionStorage.setItem("nova_api_key", f.key || ""); return setWho("owner"); }
    try { const r = await call(`/api/auth/${mode}`, "POST", f); localStorage.setItem("nova_token", r.token); setWho("member"); }
    catch (x) { setError(x.message); }
  };
  return <form className="login" onSubmit={submit}>
    <h1>NOVA</h1><p>Make scenes, render videos.</p>
    <div className="row">{Object.entries(MODES).map(([k, label]) => <button type="button" key={k} className={mode === k ? "on" : ""} onClick={() => { setMode(k); setError(""); }}>{label}</button>)}</div>
    {mode === "login" && <>{field("email", "Email", "email")}{field("password", "Password", "password")}</>}
    {mode === "register" && <>{field("invite", "Invite code", "text")}{field("password", "Choose a password (10+ characters)", "password")}</>}
    {mode === "owner" && field("key", "NOVA_API_KEY", "password")}
    {error && <p className="problems" role="alert">{error}</p>}
    <button className="go">{MODES[mode]}</button>
  </form>;
}
