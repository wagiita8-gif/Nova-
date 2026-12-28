import { useState } from "react";

const GUIDE = [
  { id: "start", title: "Getting started", status: "Available", steps: ["Use the invite code sent to your email to create your account.", "Choose a password with at least 10 characters.", "Sign in with the same email and password whenever you return."] },
  { id: "scenes", title: "Create a scene", status: "Available", steps: ["Open Scenes from the workspace navigation.", "Start a project and describe the scene you want to create.", "Review your scene and make changes before rendering."] },
  { id: "videos", title: "Your videos", status: "Available", steps: ["Open Videos to see your rendered projects.", "Choose a video to review it.", "Keep your own project work in your account."] },
  { id: "approval", title: "Auto-approve & publishing", status: "Partly available", steps: ["Your personal Auto-approve switch starts ON by default.", "Turn it OFF when you want future drafts to wait for your approval. This setting affects only your account.", "Approval never publishes automatically. TikTok video drafts can be sent to your inbox; you finish and publish them in TikTok."] },
  { id: "connect", title: "Connect social platforms", status: "Available", steps: ["Open Connections and choose Facebook Page, Instagram, TikTok or YouTube.", "Authorize NOVA on the platform official screen. Each connection is saved privately to your account.", "Facebook requires a Page you manage. Instagram requires a Business or Creator account linked to a Facebook Page. YouTube uses the Google account that owns your channel. You can disconnect any account here."] },
  { id: "schedule", title: "Your drafts & publishing", status: "Partly available", steps: ["Open My drafts to save a post privately. Attach an MP4 or MOV video and select TikTok to prepare a video draft.", "Auto-approve ON marks a new draft approved; OFF waits for your approval. Approval never publishes automatically.", "Review the video and caption, authorize sending the draft to your TikTok inbox, then open the TikTok notification to finish and publish it there."] },
];

export function MemberHelp() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("start");
  const selected = GUIDE.find((item) => item.id === active) || GUIDE[0];
  return <>
    <button className="member-help-fab" type="button" aria-label="Open NOVA guides" aria-expanded={open} onClick={() => setOpen((value) => !value)}> <span aria-hidden="true">?</span><span>Guides</span></button>
    {open && <section className="member-help-panel" role="dialog" aria-modal="false" aria-labelledby="member-help-title">
      <header className="member-help-header"><div><small>NOVA HELP CENTRE</small><h2 id="member-help-title">Quick guides</h2></div><button type="button" aria-label="Close guides" onClick={() => setOpen(false)}>×</button></header>
      <div className="member-help-layout">
        <nav aria-label="Guide topics">{GUIDE.map((item) => <button type="button" key={item.id} className={active === item.id ? "active" : ""} onClick={() => setActive(item.id)}>{item.title}<small>{item.status}</small></button>)}</nav>
        <article><span className={selected.status === "Available" ? "guide-status available" : "guide-status"}>{selected.status}</span><h3>{selected.title}</h3><ol>{selected.steps.map((step) => <li key={step}>{step}</li>)}</ol>{selected.status !== "Available" && <p className="guide-note">{selected.id === "schedule" ? "Private drafts and approvals are available. TikTok can receive video drafts; users must finish publishing in TikTok. Facebook, Instagram and YouTube member publishing and automatic scheduling are not enabled yet." : selected.id === "approval" ? "The preference control works now. It controls draft approval only, not automatic publishing." : "Member features depend on the platform OAuth credentials being configured on the backend."}</p>}</article>
      </div>
    </section>}
  </>;
}
