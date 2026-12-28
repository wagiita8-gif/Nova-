import { useState } from "react";
import App, { call } from "./App.jsx";
import { Projects } from "./Projects.jsx";
import { Videos } from "./Videos.jsx";
import { MemberHelp } from "./MemberHelp.jsx";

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
  return <div className="app">
    <header><h1>NOVA Studio</h1><button onClick={signOut}>Sign out</button></header>
    <MemberHelp />
    {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}
    <nav>{["Scenes", "Videos"].map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</nav>
    {tab === "Scenes" ? <Projects call={call} setNotice={setNotice} member /> : <Videos call={call} setNotice={setNotice} member />}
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
