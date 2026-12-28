import { useEffect, useState } from "react";

const OPTIONS = ["facebook", "instagram", "tiktok", "youtube"];

export function MemberQueue({ call, setNotice }) {
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [selected, setSelected] = useState(["facebook"]);
  const [busy, setBusy] = useState(false);

  const refresh = () => call("/api/member/queue").then(setItems).catch((error) => setNotice(error.message));
  useEffect(() => { refresh(); }, []);

  const togglePlatform = (platform) => setSelected((current) =>
    current.includes(platform) ? current.filter((item) => item !== platform) : [...current, platform]
  );

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await call("/api/member/queue", "POST", { title, caption, platforms: selected });
      setTitle(""); setCaption("");
      await refresh();
      setNotice("Your draft is saved in your private workspace.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const approve = async (id) => {
    setBusy(true);
    try { await call("/api/member/queue/" + id + "/approve", "POST", {}); await refresh(); setNotice("Draft approved in your workspace. Publishing is not enabled yet."); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  return <section className="member-queue">
    <div className="member-queue-heading"><div><h2>My drafts</h2><p>Private to your account · not published</p></div><button type="button" onClick={refresh}>Refresh</button></div>
    <form className="member-draft-form" onSubmit={create}>
      <label>Post title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required placeholder="Give your draft a title" /></label>
      <label>Caption<textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={5000} required placeholder="Write your post caption…" rows={4} /></label>
      <fieldset><legend>Intended platforms</legend>{OPTIONS.map((platform) => <label key={platform}><input type="checkbox" checked={selected.includes(platform)} onChange={() => togglePlatform(platform)} />{platform}</label>)}</fieldset>
      <button type="submit" disabled={busy || !selected.length}>{busy ? "Saving…" : "Save private draft"}</button>
    </form>
    <div className="member-draft-list">
      {!items.length && <p>No drafts yet. Your saved drafts will appear here.</p>}
      {items.map((item) => <article className="member-draft-card" key={item.id}>
        <div className="member-draft-meta"><strong>{item.payload.title}</strong><span>{item.status === "needs_approval" ? "Awaiting your approval" : "Approved · not published"}</span></div>
        <p>{item.payload.caption}</p>
        <small>{(item.payload.platforms || []).join(" · ")}</small>
        {item.status === "needs_approval" && <button type="button" disabled={busy} onClick={() => approve(item.id)}>Approve draft</button>}
      </article>)}
    </div>
    <p className="member-queue-disclaimer">This is an isolated draft and approval workspace. Social account connections, scheduling and actual publishing are still being built.</p>
  </section>;
}
