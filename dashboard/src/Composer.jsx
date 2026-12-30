import { useEffect, useMemo, useState } from "react";
import { parseTags, fullLength, buildTargets } from "./composerLogic.js";

const ORDER = ["facebook", "instagram", "tiktok"];
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime"];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const blankContent = () => ({ caption: "", hashtags: "", file: null, altText: "", assetId: "", assetTitle: "" });
const blankPlan = () => ({ scheduleMode: "slot", localAt: "", approve: true });

const readBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = () => reject(new Error("Could not read the image file."));
  reader.readAsDataURL(file);
});

function LibraryPicker({ call, onPick }) {
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState(null);
  useEffect(() => { if (open && !assets) call("/api/studio/assets?status=approved&limit=40").then(setAssets).catch(() => setAssets([])); }, [open]);
  return (
    <div>
      <button className="link" onClick={() => setOpen(!open)}>{open ? "Hide library" : "…or choose an approved image from the library"}</button>
      {open && !assets && <small className="line">Loading…</small>}
      {open && assets && !assets.length && <small className="line">No approved images yet. Create or upload one in Studio, then approve it.</small>}
      {open && assets && assets.length > 0 && <div className="grid">{assets.map((a) => <button key={a.id} className="card asset" onClick={() => { onPick(a); setOpen(false); }}>{a.thumb && <img src={a.thumb} alt={a.title || "image"} />}<small className="line">{a.title || "Untitled"} · {a.method.replace("_", " ")}</small></button>)}</div>}
    </div>
  );
}

function ContentEditor({ title, platform, content, onChange, limits, setNotice, call }) {
  const tags = parseTags(content.hashtags);
  const previewUrl = useMemo(() => content.file && content.file.type.startsWith("video/") ? URL.createObjectURL(content.file) : "", [content.file]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  return (
    <div className="compose-panel">
      <b>{title}</b>
      <textarea rows={5} value={content.caption} onChange={(e) => onChange({ ...content, caption: e.target.value })} placeholder="Write the caption…" />
      <input value={content.hashtags} onChange={(e) => onChange({ ...content, hashtags: e.target.value })} placeholder="Hashtags, separated by spaces (optional)" />
      <small className="line">{limits.map((l) => <span key={l.name} className={fullLength(content) > l.max || tags.length > l.maxTags ? "over" : ""}>{l.label}: {fullLength(content)}/{l.max} characters, {tags.length}/{l.maxTags} hashtags{limits.length > 1 ? " · " : ""}</span>)}</small>
      <label className="line">{platform === "tiktok" ? "TikTok video (MP4/MOV, up to 50 MB; images are not accepted)" : "Media (PNG/JPEG/WebP image up to 8 MB, or MP4/MOV video up to 50 MB)"}
        <input type="file" accept={(platform === "tiktok" ? VIDEO_TYPES : [...IMAGE_TYPES, ...VIDEO_TYPES]).join(",")} onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return onChange({ ...content, file: null });
          const image = IMAGE_TYPES.includes(file.type);
          const video = VIDEO_TYPES.includes(file.type);
          if (platform === "tiktok" && !video) { setNotice("TikTok accepts video only. Choose an MP4 or MOV."); e.target.value = ""; return; }
          if (!image && !video) { setNotice("Use a PNG, JPEG, WebP, MP4 or MOV file."); e.target.value = ""; return; }
          if (image && file.size > MAX_IMAGE_BYTES) { setNotice("That image is larger than 8 MB."); e.target.value = ""; return; }
          if (video && file.size > MAX_VIDEO_BYTES) { setNotice("That video is larger than 50 MB."); e.target.value = ""; return; }
          onChange({ ...content, file, assetId: "", assetTitle: "" });
        }} />
      </label>
      {platform !== "tiktok" && call && <LibraryPicker call={call} onPick={(a) => onChange({ ...content, assetId: a.id, assetTitle: a.title || "library image", file: null })} />}
      {content.assetId && <small className="line">Library image: {content.assetTitle} <button className="link" onClick={() => onChange({ ...content, assetId: "", assetTitle: "" })}>remove</button></small>}
      {content.file?.type.startsWith("video/") && <video className="compose-video-preview" src={previewUrl} controls playsInline preload="metadata" />}
      {content.file && content.file.type.startsWith("image/") && <input value={content.altText} onChange={(e) => onChange({ ...content, altText: e.target.value })} placeholder="Describe the image (alt text, optional)" />}
      {content.file && <small className="line">Attached: {content.file.name} · {(content.file.size / (1024 * 1024)).toFixed(1)} MB <button className="link" onClick={() => onChange({ ...content, file: null })}>remove</button></small>}
    </div>
  );
}

function PlanEditor({ platform, rules, plan, onChange }) {
  const info = rules.platforms[platform];
  if (platform === "tiktok") return <div className="compose-panel"><b>TikTok: final confirmation required</b><p>NOVA prepares the video and places it in the queue. TikTok requires a fresh privacy review and your confirmation before each post, so this Composer will not schedule it for unattended publishing.</p></div>;
  return (
    <div className="compose-panel">
      <b>{info.label}: when to publish</b>
      <label className="row"><input type="radio" checked={plan.scheduleMode === "slot"} onChange={() => onChange({ ...plan, scheduleMode: "slot" })} /> Next recurring slot {info.recurringSchedule ? "" : "(no recurring schedule is enabled for this platform)"}</label>
      <label className="row"><input type="radio" checked={plan.scheduleMode === "at"} onChange={() => onChange({ ...plan, scheduleMode: "at" })} /> Exact date and time</label>
      {plan.scheduleMode === "at" && <input type="datetime-local" value={plan.localAt} onChange={(e) => onChange({ ...plan, localAt: e.target.value })} />}
      {plan.scheduleMode === "at" && <small className="line">Times use {rules.timezone}.</small>}
      {platform === "tiktok" && <small className="line">NOVA can prepare the video, but TikTok requires you to review privacy settings and confirm each post before it is sent.</small>}
      <label className="line">After I press Create
        <select value={plan.approve ? "schedule" : "review"} onChange={(e) => onChange({ ...plan, approve: e.target.value === "schedule" })}>
          <option value="schedule">{platform === "tiktok" ? "Prepare it for TikTok confirmation" : "Approve and schedule it"}</option>
          <option value="review">Save it for review (nothing is scheduled)</option>
        </select>
      </label>
    </div>
  );
}

export function Composer(props) {
  const [rules, setRules] = useState(null);
  useEffect(() => { props.call("/api/composer/rules").then(setRules).catch((e) => props.setNotice(e.message)); }, []);
  if (!rules) return <p>Loading composer…</p>;
  return <ComposerForm {...props} rules={rules} />;
}

export function ComposerForm({ rules, call, setNotice, onCreated, initialSelected = {} }) {
  const [selected, setSelected] = useState(initialSelected);
  const [same, setSame] = useState(true);
  const [shared, setShared] = useState(blankContent());
  const [custom, setCustom] = useState({});
  const [plans, setPlans] = useState({});
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const [result, setResult] = useState(null);

  const chosen = useMemo(() => (rules ? ORDER.filter((p) => selected[p] && rules.platforms[p]?.connected) : []), [rules, selected]);
  const sharedMode = same || chosen.length <= 1;
  const contentFor = (p) => (sharedMode ? shared : custom[p] || blankContent());
  const limits = (list) => list.map((p) => ({ name: p, label: rules.platforms[p].label, max: rules.platforms[p].maxCaption, maxTags: rules.platforms[p].maxHashtags }));

  const submit = async () => {
    setBusy(true); setProblems([]); setResult(null);
    try {
      const uploadVideo = (file) => call("/api/composer/video-upload", "POST", file);
      const targets = await buildTargets({ chosen, sharedMode, shared, custom, plans, readBase64, uploadVideo });
      const created = await call("/api/composer/posts", "POST", { targets });
      setResult(created);
      setNotice(`Created ${created.items.length} post${created.items.length === 1 ? "" : "s"}.`);
      setShared(blankContent()); setCustom({});
      onCreated?.();
    } catch (e) {
      if (e.details) setProblems(e.details);
      setNotice(e.message);
    } finally { setBusy(false); }
  };

  const connected = ORDER.filter((p) => rules.platforms[p]?.connected);
  return (
    <div className="compose">
      <h2>Compose</h2>
      <p>Write once, or write a different post for each platform. Every platform gets its own independent post with its own caption, media and schedule.</p>
      <div className="chips">
        {ORDER.map((p) => {
          const info = rules.platforms[p];
          return <label key={p} className={`chip ${selected[p] ? "on" : ""}`}><input type="checkbox" disabled={!info.connected} checked={!!selected[p] && info.connected} onChange={(e) => setSelected((s) => ({ ...s, [p]: e.target.checked }))} /> {info.label}{info.connected ? "" : " (not connected)"}</label>;
        })}
      </div>
      {!connected.length && <p className="notice-line">No publishing platform is connected yet.</p>}
      {chosen.length > 1 && <label className="row"><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} /> Same content on every platform</label>}
      {chosen.length > 0 && (sharedMode
        ? <ContentEditor title={chosen.length > 1 ? "Content for all platforms" : "Content"} platform={chosen.length === 1 ? chosen[0] : "shared"} content={shared} onChange={setShared} limits={limits(chosen)} setNotice={setNotice} call={call} />
        : chosen.map((p) => <ContentEditor key={p} title={`${rules.platforms[p].label} content`} platform={p} content={custom[p] || blankContent()} onChange={(c) => setCustom((s) => ({ ...s, [p]: c }))} limits={limits([p])} setNotice={setNotice} call={call} />))}
      {chosen.map((p) => <PlanEditor key={p} platform={p} rules={rules} plan={plans[p] || blankPlan()} onChange={(pl) => setPlans((s) => ({ ...s, [p]: pl }))} />)}
      {chosen.includes("instagram") && !contentFor("instagram").file && !contentFor("instagram").assetId && <p className="notice-line">Instagram needs an image or video. Attach one before creating the post.</p>}
      {chosen.includes("tiktok") && !contentFor("tiktok").file?.type.startsWith("video/") && <p className="notice-line">TikTok is video-only. Attach an MP4/MOV video; approved image-library assets cannot be used.</p>}
      {chosen.includes("tiktok") && <p><small>TikTok posts are prepared in the queue and require a final privacy review and confirmation. NOVA will not publish them unattended.</small></p>}
      <p><small>Videos publish as Facebook Page videos, Instagram Reels or TikTok videos. Instagram accepts images or videos; TikTok accepts videos only.</small></p>
      <button className="go" disabled={busy || !chosen.length} onClick={submit}>{busy ? "Creating…" : `Create ${chosen.length > 1 ? "posts" : "post"}`}</button>
      {problems.length > 0 && <div className="card problems"><b>Nothing was created. Please fix:</b>{problems.map((p, i) => <div key={i}><b>{p.platform}</b><ul>{p.errors.map((e, n) => <li key={n}>{e}</li>)}</ul></div>)}</div>}
      {result && <div className="card"><b>Created</b>{result.items.map((it) => <small className="line" key={it.id}>{it.platform}: {it.error ? `created, but scheduling failed: ${it.error}` : it.approved ? (it.scheduling?.[0]?.scheduled_at ? `scheduled for ${new Date(it.scheduling[0].scheduled_at).toLocaleString()}` : it.scheduling?.[0]?.note || it.status) : "saved for review in the queue"}</small>)}</div>}
    </div>
  );
}

/** Inline editor for one queued post. The server refuses edits once publishing has started. */
export function EditPost({ item, call, timezone, setNotice, onSaved }) {
  const [caption, setCaption] = useState(item.caption || "");
  const [hashtags, setHashtags] = useState((item.hashtags || []).join(" "));
  const [changeTime, setChangeTime] = useState(false);
  const [localAt, setLocalAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);

  const save = async () => {
    setBusy(true); setProblems([]);
    try {
      const patch = { caption, hashtags: parseTags(hashtags) };
      if (changeTime) patch.schedule = { mode: "at", localAt };
      await call(`/api/queue/${item.id}`, "PATCH", patch);
      setNotice("Post updated."); onSaved?.();
    } catch (e) { if (e.details) setProblems(e.details); setNotice(e.message); }
    finally { setBusy(false); }
  };
  const removeImage = async () => {
    setBusy(true);
    try { await call(`/api/queue/${item.id}/media`, "DELETE"); setNotice("Image removed."); onSaved?.(); }
    catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="compose-panel">
      <textarea rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} />
      <input value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="Hashtags" />
      <label className="row"><input type="checkbox" checked={changeTime} onChange={(e) => setChangeTime(e.target.checked)} /> Change the publish time</label>
      {changeTime && <input type="datetime-local" value={localAt} onChange={(e) => setLocalAt(e.target.value)} />}
      {changeTime && <small className="line">Times use {timezone}. Changing the time only affects this post.</small>}
      <div className="row"><button className="go" disabled={busy} onClick={save}>Save changes</button>{item.media && <button disabled={busy} onClick={removeImage}>Remove media</button>}</div>
      {problems.map((p, i) => <ul key={i} className="problems">{p.errors.map((e, n) => <li key={n}>{e}</li>)}</ul>)}
    </div>
  );
}
