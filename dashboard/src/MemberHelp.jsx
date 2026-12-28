import { useState } from "react";

const GUIDE = [
  { id: "start", title: "Getting started", status: "Available", steps: ["Use the invite code sent to your email to create your account.", "Choose a password with at least 10 characters.", "Sign in with the same email and password whenever you return."] },
  { id: "scenes", title: "Create a scene", status: "Available", steps: ["Open Scenes from the workspace navigation.", "Start a project and describe the scene you want to create.", "Review your scene and make changes before rendering."] },
  { id: "videos", title: "Your videos", status: "Available", steps: ["Open Videos to see your rendered projects.", "Choose a video to review it.", "Keep your own project work in your account."] },
  { id: "approval", title: "Auto-approve & publishing", status: "Partly available", steps: ["Your personal Auto-approve switch is available in Publishing preferences. It starts ON by default.", "Turn it OFF when you want future posts to wait for your approval. This setting affects only your account.", "Turning it off does not cancel posts already approved or scheduled. Invitee social publishing is still being built."] },
  { id: "connect", title: "Connect social platforms", status: "Coming soon", steps: ["You'll connect your own social accounts through each platform's official authorization screen.", "NOVA will only publish to accounts you connect and authorize.", "You can disconnect an account whenever you choose."] },
  { id: "schedule", title: "Queue & schedule", status: "Coming soon", steps: ["Your queue will show drafts, items awaiting approval and scheduled posts.", "Check the platform, date, time and attached media before approving.", "Scheduled publishing depends on NOVA's backend being available and your platform authorization remaining valid."] },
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
        <article><span className={selected.status === "Available" ? "guide-status available" : "guide-status"}>{selected.status}</span><h3>{selected.title}</h3><ol>{selected.steps.map((step) => <li key={step}>{step}</li>)}</ol>{selected.status !== "Available" && <p className="guide-note">{selected.status === "Partly available" ? "The preference control works now; creating, connecting and publishing social posts from invitee workspaces is not enabled yet." : "This guide previews a feature being built. It is not available in your workspace yet."}</p>}</article>
      </div>
    </section>}
  </>;
}
