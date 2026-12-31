import { useEffect, useMemo, useRef, useState } from "react";
import { Composer, EditPost } from "./Composer.jsx";
import { Invite } from "./Login.jsx";
import { Studio } from "./Studio.jsx";
import { TikTokConnect } from "./TikTokConnect.jsx";
import { TikTokPublish } from "./TikTokPublish.jsx";

const formatScheduleLabel = (item, timezone = "Africa/Nairobi") => {
  const slot = item?.scheduleSlot;
  const raw = item?.scheduledFor
    || (typeof slot === "string" ? slot : slot?.scheduledFor || slot?.scheduled_at || slot?.datetime || slot?.dateTime);
  if (!raw) return typeof slot === "object" ? [slot?.date, slot?.time].filter(Boolean).join(" · ") || "Time not specified" : "Time not specified";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(raw);
  try {
    return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(date);
  } catch {
    return date.toLocaleString();
  }
};

const API = import.meta.env.VITE_API || "http://localhost:3001";
export const call = async (path, method = "GET", body) => {
  const key = sessionStorage.getItem("nova_api_key") || localStorage.getItem("nova_token") || "";
  const isBinary = typeof Blob !== "undefined" && body instanceof Blob;
  const headers = { ...(isBinary ? { "Content-Type": body.type || "application/octet-stream", "X-File-Name": encodeURIComponent(body.name || "nova-video.mp4") } : body === undefined ? {} : { "Content-Type": "application/json" }), ...(key ? { Authorization: `Bearer ${key}` } : {}) };
  const response = await fetch(API + path, {
    method, headers,
    body: body === undefined ? undefined : isBinary ? body : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || `Request failed (${response.status})`); error.details = data.details; throw error; }
  return data;
};

export default function App() {
  const [tab, setTab] = useState("queue");
  const [queueFilter, setQueueFilter] = useState("all");
  const [status, setStatus] = useState({ paused: false, autoApprove: false });
  const [queue, setQueue] = useState([]);
  const [log, setLog] = useState([]);
  const [topic, setTopic] = useState("");
  const [msg, setMsg] = useState("");
  const [chat, setChat] = useState([]);
  const [chatConversationId, setChatConversationId] = useState("");
  const [chatProvider, setChatProvider] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [schedule, setSchedule] = useState({ timezone: "Africa/Nairobi", platforms: {} });
  const [jobs, setJobs] = useState([]);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [recommendations, setRecommendations] = useState(null);
  const [platforms, setPlatforms] = useState({});
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState("");
  const [messages, setMessages] = useState([]);
  const [replyText, setReplyText] = useState("");
  const [importText, setImportText] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [notice, setNotice] = useState("");
  const [apiKey, setApiKey] = useState(sessionStorage.getItem("nova_api_key") || "");
  const [aiProviders, setAiProviders] = useState(null);
  const [fbComments, setFbComments] = useState([]);
  const [fbCommentStatus, setFbCommentStatus] = useState(null);
  const [fbCommentSearch, setFbCommentSearch] = useState("");
  const [fbSelectedComment, setFbSelectedComment] = useState("");
  const [fbThread, setFbThread] = useState(null);
  const [fbReply, setFbReply] = useState("");
  const [fbBusy, setFbBusy] = useState(false);
  const [autopilot, setAutopilot] = useState(null);
  const [automation, setAutomation] = useState([]);
  const [igComments, setIgComments] = useState([]);
  const [igSelectedComment, setIgSelectedComment] = useState("");
  const [igThread, setIgThread] = useState(null);
  const [igReply, setIgReply] = useState("");
  const [igBusy, setIgBusy] = useState(false);
  const [managerTasks, setManagerTasks] = useState([]);
  const [managerProjects, setManagerProjects] = useState([]);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskProject, setNewTaskProject] = useState("");
  const [newTaskDue, setNewTaskDue] = useState("");
  const [newTaskPriority, setNewTaskPriority] = useState("normal");
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const [managerBusy, setManagerBusy] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const voiceRecognition = useRef(null);

  const loadManager = async () => {
    try {
      const [tasks, projects] = await Promise.all([call("/api/manager/tasks"), call("/api/manager/projects")]);
      setManagerTasks(tasks); setManagerProjects(projects);
    } catch (e) { setNotice(e.message); }
  };

  const refresh = async () => {
    try {
      const [s, q, l, sch, j, p, c, ai] = await Promise.all([
        call("/api/status"), call("/api/queue"), call("/api/log"), call("/api/schedule"),
        call("/api/schedule/jobs"), call("/api/platforms"), call("/api/conversations"), call("/api/ai/providers")
      ]);
      setStatus(s); setQueue(q); setLog(l); setSchedule(sch); setJobs(j); setPlatforms(p); setConversations(c); setAiProviders(ai);
      if (!chatConversationId) {
        const existing = c.find((x) => x.kind === "assistant" && x.platform === "nova");
        if (existing) setChatConversationId(existing.id);
      }
      if (!selectedConversation && c.length) setSelectedConversation(c[0].id);
    } catch (error) { setNotice(error.message); }
  };

  useEffect(() => {
    refresh();
    // Idempotent server-side check: opening/reopening the dashboard fills any missing
    // slots for today without duplicating existing items or triggering publication.
    call("/api/schedule/prepare", "POST", {}).then(({ horizonDays = 2 }) => { const windowLabel = horizonDays === 1 ? "today" : horizonDays === 2 ? "today and tomorrow" : `the next ${horizonDays} days`; setNotice(`NOVA is checking the ${windowLabel} content buffer. Existing slots are kept; only missing content is created.`); }).catch((error) => setNotice(error.message));
    const t = setInterval(refresh, 10000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => () => { voiceRecognition.current?.stop?.(); if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);
  useEffect(() => { if (tab === "tasks") loadManager(); }, [tab]);
  useEffect(() => {
    if (!selectedConversation) { setMessages([]); return; }
    const loadSelectedMessages = () => call(`/api/conversations/${selectedConversation}/messages`).then(setMessages).catch((e) => setNotice(e.message));
    loadSelectedMessages();
    if (tab !== "inbox") return;
    const timer = setInterval(loadSelectedMessages, 10000);
    return () => clearInterval(timer);
  }, [selectedConversation, tab]);
  useEffect(() => {
    if (tab !== "comments") return;
    loadFacebookComments();
    loadInstagramComments();
    const timer = setInterval(() => { loadFacebookComments(); loadInstagramComments(); }, 30000);
    return () => clearInterval(timer);
  }, [tab, fbCommentSearch]);
  useEffect(() => {
    if (!chatConversationId) return;
    call(`/api/conversations/${chatConversationId}/messages`).then((rows) => setChat(rows.map((m) => ({ from: m.role === "assistant" ? "nova" : "you", text: m.content })))).catch(() => {});
  }, [chatConversationId]);

  const loadFacebookComments = async () => {
    try {
      const [rows, syncStatus, autopilotOverview, automationRows] = await Promise.all([
        call(`/api/facebook/comments?search=${encodeURIComponent(fbCommentSearch)}&limit=500`),
        call("/api/facebook/comments/status"),
        call("/api/facebook/comments/autopilot"),
        call("/api/facebook/comments/automation")
      ]);
      setFbComments(rows); setFbCommentStatus(syncStatus); setAutopilot(autopilotOverview); setAutomation(automationRows);
      if (fbSelectedComment && !rows.some((row) => row.comment_id === fbSelectedComment)) setFbSelectedComment("");
    } catch (e) { setNotice(e.message); }
  };

  const loadInstagramComments = async () => {
    try {
      const rows = await call("/api/instagram/comments?limit=300");
      setIgComments(rows);
      if (igSelectedComment && !rows.some((row) => row.comment_id === igSelectedComment)) setIgSelectedComment("");
    } catch (e) { setNotice(e.message); }
  };

  const syncInstagramComments = async () => {
    setIgBusy(true); setNotice("");
    try {
      const result = await call("/api/instagram/comments/sync", "POST", { mediaLimit: 12 });
      setNotice(`Instagram checked ${result.mediaChecked} recent posts and stored ${result.importedComments} comments/replies.`);
      await loadInstagramComments();
    } catch (e) { setNotice(e.message); }
    finally { setIgBusy(false); }
  };

  const openInstagramThread = async (commentId) => {
    setIgSelectedComment(commentId); setIgThread(null);
    try { setIgThread(await call(`/api/instagram/comments/${encodeURIComponent(commentId)}/thread`)); }
    catch (e) { setNotice(e.message); }
  };

  const sendInstagramReply = async () => {
    if (!igSelectedComment || !igReply.trim()) return;
    setIgBusy(true);
    try {
      await call(`/api/instagram/comments/${encodeURIComponent(igSelectedComment)}/reply`, "POST", { message: igReply });
      setIgReply(""); setNotice("Instagram confirmed the comment reply."); await loadInstagramComments(); await openInstagramThread(igSelectedComment);
    } catch (e) { setNotice(e.message); }
    finally { setIgBusy(false); }
  };

  const syncFacebookComments = async (mode = "recent") => {
    setFbBusy(true); setNotice("");
    try {
      const result = await call("/api/facebook/comments/sync", "POST", { mode, maxPosts: 10 });
      setNotice(`Synced ${result.processedPosts} posts · ${result.importedComments} new comments · ${result.importedReplies} new replies.${result.hasMore ? " More historical posts remain; continue the backfill." : ""}`);
      await loadFacebookComments();
    } catch (e) { setNotice(e.message); }
    finally { setFbBusy(false); }
  };

  const openFacebookThread = async (commentId) => {
    setFbSelectedComment(commentId); setFbThread(null);
    try { setFbThread(await call(`/api/facebook/comments/${encodeURIComponent(commentId)}/thread`)); }
    catch (e) { setNotice(e.message); }
  };

  const draftFacebookReply = async () => {
    if (!fbSelectedComment) return;
    setFbBusy(true); setNotice("");
    try {
      const result = await call(`/api/facebook/comments/${encodeURIComponent(fbSelectedComment)}/draft`, "POST", {});
      if (result.needsReview || !result.draft) setNotice("NOVA recommends human review for this conversation.");
      else { setFbReply(result.draft); setNotice("NOVA prepared a draft. Review it before sending."); }
    } catch (e) { setNotice(e.message); }
    finally { setFbBusy(false); }
  };

  const saveAutopilot = async (patch) => {
    setFbBusy(true);
    try { await call("/api/facebook/comments/autopilot", "PUT", patch); setNotice("Autopilot settings saved."); await loadFacebookComments(); }
    catch (e) { setNotice(e.message); }
    finally { setFbBusy(false); }
  };

  const runAutopilotNow = async () => {
    setFbBusy(true);
    try {
      const r = await call("/api/facebook/comments/autopilot/run", "POST", {});
      setNotice(r.skipped ? `Autopilot did not run: ${r.skipped}.` : `Autopilot checked ${r.considered} comments: ${r.autoSent} sent, ${r.drafted} drafted, ${r.escalated} need you.`);
      await loadFacebookComments();
    } catch (e) { setNotice(e.message); }
    finally { setFbBusy(false); }
  };

  const approveAutomation = async (item) => {
    if (!window.confirm("Post this reply publicly on Facebook?")) return;
    setFbBusy(true);
    try { await call(`/api/facebook/comments/automation/${encodeURIComponent(item.comment_id)}/approve`, "POST", {}); setNotice("Facebook confirmed the reply."); await loadFacebookComments(); }
    catch (e) { setNotice(e.message); await loadFacebookComments(); }
    finally { setFbBusy(false); }
  };

  const dismissAutomation = async (item) => {
    try { await call(`/api/facebook/comments/automation/${encodeURIComponent(item.comment_id)}/dismiss`, "POST", {}); await loadFacebookComments(); }
    catch (e) { setNotice(e.message); }
  };

  const sendFacebookReply = async () => {
    if (!fbReply.trim() || !fbSelectedComment) return;
    setFbBusy(true);
    try {
      await call(`/api/facebook/comments/${encodeURIComponent(fbSelectedComment)}/reply`, "POST", { message: fbReply });
      setFbReply(""); setNotice("Facebook confirmed the reply.");
      await openFacebookThread(fbSelectedComment); await loadFacebookComments();
    } catch (e) { setNotice(e.message); }
    finally { setFbBusy(false); }
  };

  const generate = async () => {
    setBusy(true); setNotice("");
    try { await call("/api/ideas/generate", "POST", { topic }); setTopic(""); await refresh(); }
    catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const send = async () => {
    if (!msg.trim()) return;
    const mine = msg; setMsg(""); setChat((c) => [...c, { from: "you", text: mine }]);
    try {
      const r = await call("/api/chat", "POST", { message: mine, conversationId: chatConversationId || undefined, provider: chatProvider || undefined });
      setChatConversationId(r.conversationId);
      setChat((c) => [...c, { from: "nova", text: r.reply }]);
      if (voiceEnabled && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(r.reply);
        utterance.lang = "en-KE"; utterance.rate = 1;
        window.speechSynthesis.speak(utterance);
      }
      refresh(); loadManager();
    } catch (e) { setNotice(e.message); }
  };

  const addManagerTask = async () => {
    if (!newTaskTitle.trim()) return;
    setManagerBusy(true);
    try {
      await call("/api/manager/tasks", "POST", { title: newTaskTitle.trim(), projectId: newTaskProject || null, priority: newTaskPriority, dueAt: newTaskDue ? `${newTaskDue}T23:59:00+03:00` : null });
      setNewTaskTitle(""); setNewTaskDue(""); setNewTaskPriority("normal"); setNotice("Task saved."); await loadManager();
    } catch (e) { setNotice(e.message); }
    finally { setManagerBusy(false); }
  };

  const addManagerProject = async () => {
    if (!newProjectTitle.trim()) return;
    setManagerBusy(true);
    try {
      await call("/api/manager/projects", "POST", { title: newProjectTitle.trim() });
      setNewProjectTitle(""); setNotice("Project created."); await loadManager();
    } catch (e) { setNotice(e.message); }
    finally { setManagerBusy(false); }
  };

  const updateManagerTask = async (task, status) => {
    setManagerBusy(true);
    try { await call(`/api/manager/tasks/${task.id}`, "PATCH", { status }); await loadManager(); }
    catch (e) { setNotice(e.message); }
    finally { setManagerBusy(false); }
  };

  const updateManagerProject = async (project, status) => {
    setManagerBusy(true);
    try { await call(`/api/manager/projects/${project.id}`, "PATCH", { status }); await loadManager(); }
    catch (e) { setNotice(e.message); }
    finally { setManagerBusy(false); }
  };

  const startVoiceInput = () => {
    if (voiceRecognition.current) { voiceRecognition.current.stop(); voiceRecognition.current = null; setVoiceListening(false); return; }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { setNotice("Voice input is not supported in this browser. Try Chrome on Android."); return; }
    const recognition = new Recognition();
    voiceRecognition.current = recognition;
    recognition.lang = "en-KE"; recognition.interimResults = true; recognition.continuous = false; recognition.maxAlternatives = 1;
    recognition.onstart = () => { setVoiceListening(true); setNotice("Listening… speak naturally. Tap the microphone again to stop."); };
    recognition.onend = () => { setVoiceListening(false); if (voiceRecognition.current === recognition) voiceRecognition.current = null; };
    recognition.onerror = (event) => { setVoiceListening(false); voiceRecognition.current = null; setNotice(event.error === "not-allowed" ? "Microphone access was blocked. Allow microphone permission for NOVA in your browser settings." : `Microphone: ${event.error}`); };
    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0]?.transcript || "";
      if (transcript.trim()) setMsg(transcript.trim());
    };
    try { recognition.start(); } catch (e) { voiceRecognition.current = null; setVoiceListening(false); setNotice(e.message || "Could not start microphone."); }
  };

  const attachImage = async (item, file) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { setNotice("Choose an image smaller than 8 MB."); return; }
    setBusy(true); setNotice("");
    try {
      let imageBlob = file;
      if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
        const url = URL.createObjectURL(file);
        try {
          const img = new Image();
          img.src = url;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = Math.min(img.naturalWidth || 1200, 2400);
          canvas.height = Math.min(img.naturalHeight || 1200, 2400);
          const context = canvas.getContext("2d");
          context.drawImage(img, 0, 0, canvas.width, canvas.height);
          imageBlob = await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not convert the SVG poster to PNG.")), "image/png"));
        } finally { URL.revokeObjectURL(url); }
      }
      if (!["image/png", "image/jpeg", "image/webp"].includes(imageBlob.type)) throw new Error("Use a PNG, JPEG, WebP or SVG image.");
      if (imageBlob.size > 8 * 1024 * 1024) throw new Error("Converted image exceeds the 8 MB limit.");
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Could not read the selected image."));
        reader.readAsDataURL(imageBlob);
      });
      const encoded = String(dataUrl).split(",")[1];
      await call(`/api/queue/${item.id}/media`, "POST", { mimeType: imageBlob.type, data: encoded, altText: item.title || "NOVA post image" });
      setNotice("Image attached. Facebook can use the original; Instagram receives a private, signed JPEG copy when publishing.");
      await refresh();
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const attachVideo = async (item, file) => {
    if (!file) return;
    if (!["video/mp4", "video/quicktime"].includes(file.type)) { setNotice("Choose an MP4 or MOV video."); return; }
    if (file.size > 50 * 1024 * 1024) { setNotice("Choose a video smaller than 50 MB."); return; }
    setBusy(true); setNotice("");
    try {
      await call(`/api/queue/${item.id}/video-upload`, "POST", file);
      setNotice("Video attached. Review it before approving or confirming publication.");
      await refresh();
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const renderQueueVideo = async (item) => {
    setBusy(true); setNotice("NOVA Studio is rendering the animated video. This can take several minutes.");
    try {
      await call(`/api/queue/${item.id}/render-video`, "POST", {});
      await refresh();
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const selected = conversations.find((c) => c.id === selectedConversation);
  const inbox = useMemo(() => conversations.filter((c) => c.kind === "human"), [conversations]);
  const visibleQueue = useMemo(() => queue.filter((item) => queueFilter === "all" || (queueFilter === "attention" ? ["pending", "failed"].includes(item.status) : queueFilter === "posted" ? item.status === "posted" : false)), [queue, queueFilter]);

  const sendReply = async () => {
    if (!replyText.trim() || !selected) return;
    try {
      await call(`/api/conversations/${selected.id}/send`, "POST", { message: replyText });
      setReplyText(""); setMessages(await call(`/api/conversations/${selected.id}/messages`));
      setNotice("Message sent."); refresh();
    } catch (e) { setNotice(e.message); }
  };

  const exportHistory = async (conversation) => {
    try {
      const data = await call(`/api/conversations/${conversation.id}/export`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `nova-${conversation.platform}-${conversation.id}.json`;
      link.click(); URL.revokeObjectURL(url);
    } catch (e) { setNotice(e.message); }
  };

  const deleteHistory = async (conversation) => {
    if (!window.confirm(`Delete the stored conversation “${conversation.title}”? This cannot be undone.`)) return;
    try {
      await call(`/api/conversations/${conversation.id}`, "DELETE");
      if (selectedConversation === conversation.id) setSelectedConversation("");
      setNotice("Conversation deleted."); refresh();
    } catch (e) { setNotice(e.message); }
  };

  const searchHistory = async () => {
    try { setConversations(await call(`/api/conversations?search=${encodeURIComponent(historySearch)}`)); }
    catch (e) { setNotice(e.message); }
  };

  const importHistory = async () => {
    try {
      const payload = JSON.parse(importText);
      const result = await call("/api/conversations/import", "POST", payload);
      setImportText(""); setNotice(`Imported ${result.imported} messages.`); await refresh(); setSelectedConversation(result.conversation.id);
    } catch (e) { setNotice(e instanceof SyntaxError ? "Import must be valid JSON." : e.message); }
  };

  return (
    <div className="app app-shell">
      <header className="topbar">
        <div className="brand-lockup"><span className="brand-mark">N</span><div><h1>NOVA</h1><small>AI OPERATIONS STUDIO</small></div></div>
        <div className="topbar-actions"><span className={`system-pill ${status.paused ? "paused" : "active"}`}><i />{status.paused ? "Publishing paused" : "Systems operational"}</span><button className={status.paused ? "go" : "pause-control"} onClick={async () => { try { await call(status.paused ? "/api/resume" : "/api/pause", "POST"); refresh(); } catch (e) { setNotice(e.message); } }}>
          {status.paused ? "Resume publishing" : "Pause publishing"}
        </button></div>
      </header>

      <details className="auth-panel">
        <summary>Connection & security</summary>
        <label>Private NOVA API key (only needed when production authentication is enabled)
          <input type="password" value={apiKey} onChange={(e) => { setApiKey(e.target.value); sessionStorage.setItem("nova_api_key", e.target.value); }} placeholder="Enter NOVA_API_KEY" />
        </label>
        <Invite call={call} setNotice={setNotice} />
      </details>
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")}>Dismiss</button></div>}

      <label className="row toggle">
        <input type="checkbox" checked={status.autoApprove} onChange={async (e) => { try { await call("/api/auto-approve", "POST", { value: e.target.checked }); refresh(); } catch (err) { setNotice(err.message); } }} />
        Auto-approve generated content and schedule it (publishes at the configured time)
      </label>

      <nav className="sidebar" aria-label="Main navigation">
        <div className="nav-caption">WORKSPACE</div>
        {[
          ["queue", "◈", "Overview"], ["compose", "＋", "Create"], ["studio", "▧", "Studio"], ["schedule", "◷", "Schedule"],
          ["tasks", "☷", "Tasks"], ["chat", "✳", "NOVA chat"]
        ].map(([key, icon, label]) => <button key={key} data-icon={icon} className={tab === key ? "on" : ""} onClick={() => setTab(key)}><span className="nav-icon">{icon}</span><span>{label}</span></button>)}
        <div className="nav-caption nav-caption-secondary">COMMUNICATION</div>
        {[
          ["inbox", "▤", "Inbox"], ["comments", "◎", "Comments"], ["history", "↺", "History"],
          ["connections", "⌘", "Connections"], ["log", "≡", "Activity log"]
        ].map(([key, icon, label]) => <button key={key} data-icon={icon} className={tab === key ? "on" : ""} onClick={() => setTab(key)}><span className="nav-icon">{icon}</span><span>{label}</span></button>)}
        <div className="sidebar-footer"><span className="footer-orb">✳</span><div><b>NOVA CORE</b><small>Always learning. Always moving.</small></div></div>
      </nav>

      <main className="workspace">
      {tab === "studio" && <section><Studio call={call} setNotice={setNotice} /></section>}

      {tab === "compose" && <section><Composer call={call} setNotice={setNotice} onCreated={refresh} /></section>}

      {tab === "queue" && <section className="overview-section">
        <div className="page-heading"><div><span className="eyebrow">COMMAND CENTER / OVERVIEW</span><h2>Your content engine.</h2><p>One place to create, coordinate and publish everything.</p></div><span className="date-stamp">{new Date().toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})}</span></div>
        <div className="metric-grid">
          <button type="button" className="metric-card" aria-label="Show all queued content" aria-pressed={queueFilter === "all"} onClick={() => { setQueueFilter("all"); document.getElementById("queue-items")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><span>IN THE PIPELINE</span><strong>{queue.length}</strong><small>All queued content</small></button>
          <button type="button" className="metric-card" aria-label="Show content needing attention" aria-pressed={queueFilter === "attention"} onClick={() => { setQueueFilter("attention"); document.getElementById("queue-items")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><span>NEEDS ATTENTION</span><strong>{queue.filter((item) => ["pending","failed"].includes(item.status)).length}</strong><small>Review or resolve</small></button>
          <button type="button" className="metric-card" aria-label="Show published content" aria-pressed={queueFilter === "posted"} onClick={() => { setQueueFilter("posted"); document.getElementById("queue-items")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><span>PUBLISHED</span><strong>{queue.filter((item) => item.status === "posted").length}</strong><small>Successfully posted</small></button>
        </div>
        <div className="create-strip"><div><span className="eyebrow">QUICK CREATE</span><b>What are we making today?</b><small>Give NOVA a topic. It will take it from idea to queue.</small></div><div className="create-input"><input value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !busy && generate()} placeholder="e.g. A 3-part story about…" /><button className="go" onClick={generate} disabled={busy}>{busy ? "Working…" : "✳ Generate"}</button></div></div>
        <div id="queue-items" className="queue-items">{queueFilter !== "all" && <p className="queue-filter-note">Showing {queueFilter === "attention" ? "content needing attention" : "published content"} · <button type="button" className="text-button" onClick={() => setQueueFilter("all")}>Show all</button></p>}{visibleQueue.map((i) => <div className="card" key={i.id}>
          <b>{i.title}</b><p>{i.caption}</p><small>{(i.hashtags || []).join(" ")} · {i.status}</small>
          <small className="line"><strong>Publish to:</strong> {(i.platforms || []).map((p) => ({ facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" })[p] || p).join(" · ") || "Platform not assigned"}</small>
          {i.trendResearch?.length > 0 && <small className="line">Public signals checked: {[...new Set(i.trendResearch.map((signal) => signal.source))].join(" · ")} · Topics: {i.trendResearch.slice(0, 3).map((signal) => signal.title).join(" / ")}</small>}\n          {i.scheduleSlot && <small className="line">Prepared for: {formatScheduleLabel(i, schedule.timezone)}</small>}\n          {i.contentType && <small className="line">Content format: {({ story_episode: "Story episode", useful_insight: "Useful insight", behind_the_scenes: "Behind the scenes", brand_demo: "Brand demonstration" })[i.contentType] || i.contentType}</small>}
          {i.media && <small className="line">{i.media.type === "video" ? "Video attached" : "Image attached"} · {i.media.mimeType || i.media.type || "media"}</small>}
          {i.media?.type === "video" && <small className="line">Audio: {i.media.audioIncluded === true ? "Studio audio confirmed (character voices + music)" : i.media.audioIncluded === false ? "Studio audio was not confirmed" : "not verified for this video"}</small>}\n          {i.media?.type === "video" && i.media?.source === "nova-character-studio" && <small className="line">NOVA Studio animated video · {i.media.audioIncluded ? "Character voices + original music included" : "Original music track included; spoken narration not confirmed"} · {i.media.librarySaved ? "Saved in Studio Video Library" : "Studio library reference unavailable"}</small>}
          {(i.platforms || []).includes("tiktok") && i.status !== "rendering_video" && i.media?.type === "video" && platforms.tiktok?.enabled && <TikTokPublish item={i} call={call} setNotice={setNotice} />}
          {i.reviewNote && <small className="line">{i.reviewNote}</small>}
          {(i.platforms || []).some((p) => ["instagram", "tiktok"].includes(p)) ? <>
            {i.status === "rendering_video" && <small className="line">NOVA Studio is rendering the animated video…</small>}
            {i.status === "paused_quota" && <small className="line">Paused for narration quota. NOVA will retry the saved film after {i.retryAfter ? new Date(i.retryAfter).toLocaleString() : "the cooldown"} during its next autonomous preparation run. No new storyboard or animation will be generated.</small>}
            <button className="go line" disabled={busy || i.status === "rendering_video" || i.status === "paused_quota" && (!i.retryAfter || Date.parse(i.retryAfter) > Date.now()) || i.status === "posted"} onClick={() => renderQueueVideo(i)}>{i.status === "paused_quota" ? "Waiting for narration cooldown" : i.media?.type === "video" ? "Regenerate video with audio" : "Create native Studio video"}</button>
            <label className="line">{i.media?.type === "video" ? "Replace attached video (MP4/MOV, up to 50 MB)" : "Or attach an MP4/MOV video (up to 50 MB)"}
              <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" disabled={busy || i.status === "posted"} onChange={(e) => { const file = e.target.files?.[0]; if (file) attachVideo(i, file); e.target.value = ""; }} />
            </label>
          </> : <>
            {i.imagePrompt && <button className="line" onClick={() => navigator.clipboard?.writeText(i.imagePrompt).then(() => setNotice("Image prompt copied."), () => setNotice("Could not copy automatically."))}>Copy image prompt</button>}
            <label className="line">Attach post image (PNG, JPEG, WebP or SVG)
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" disabled={busy || i.status === "posted"} onChange={(e) => { const file = e.target.files?.[0]; if (file) attachImage(i, file); e.target.value = ""; }} />
            </label>
          </>}
          {i.groupId && <small className="line">Group {i.groupId.slice(0, 8)} · {(i.platforms || []).join(", ")}</small>}
          {i.scheduleMode === "at" && i.scheduledFor && <small className="line">Planned: {new Date(i.scheduledFor).toLocaleString()}</small>}
          {i.scheduling?.map((j, n) => <small key={n} className="line">{j.platform}: {j.scheduled_at ? new Date(j.scheduled_at).toLocaleString() : j.note}</small>)}
          {i.results && Object.entries(i.results).map(([p, r]) => <small key={p} className="line">{p}: {r.ok ? "published" : r.note}</small>)}
          {i.status !== "posted" && i.status !== "rejected" && <button className="line" onClick={() => setEditingId(editingId === i.id ? "" : i.id)}>{editingId === i.id ? "Close editor" : "Edit"}</button>}
          {editingId === i.id && <EditPost item={i} call={call} timezone={schedule.timezone} setNotice={setNotice} onSaved={() => { setEditingId(""); refresh(); }} />}
          {(i.status === "pending" || i.status === "failed") && <div className="row">{!status.autoApprove && <button className="go" onClick={async () => { try { await call(`/api/queue/${i.id}/approve`, "POST"); refresh(); } catch (e) { setNotice(e.message); } }}>Approve & schedule</button>}<button onClick={async () => { try { await call(`/api/queue/${i.id}/reject`, "POST"); refresh(); } catch (e) { setNotice(e.message); } }}>Reject</button></div>}
        </div>)}</div>
        {!visibleQueue.length && <p className="empty-state">{queueFilter === "posted" ? "No published posts yet." : queueFilter === "attention" ? "Nothing currently needs attention." : "No content in the pipeline yet."}</p>}
      </section>}

      {tab === "schedule" && <section>
        <h2>Central publishing calendar</h2><p>Timezone: Africa/Nairobi. NOVA prepares content for upcoming slots. TikTok videos are prepared automatically but require a final per-post confirmation before they are sent.</p>
        <button disabled={scheduleBusy} onClick={async () => { setScheduleBusy(true); try { setRecommendations(await call("/api/schedule/recommend", "POST", {})); } catch (e) { setNotice(e.message); } finally { setScheduleBusy(false); } }}>{scheduleBusy ? "Analysing…" : "Get AI time recommendations"}</button>
        {recommendations && <div className="card"><b>AI suggestions — estimates, not proven best times</b><p>{recommendations.disclaimer}</p>{Object.entries(recommendations.platforms || {}).map(([name, cfg]) => <div key={name} className="recommendation"><b>{name}</b>: {(cfg.days || []).join(", ")} · {(cfg.times || []).join(", ")}<small className="line">{cfg.reason}</small><button disabled={!platforms[name]?.enabled} onClick={() => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], days: cfg.days || [], times: cfg.times || [] } } }))}>Use suggested times</button></div>)}</div>}
        {Object.entries(schedule.platforms || {}).map(([name, cfg]) => <div className="card" key={name}>
          <label className="row"><input type="checkbox" checked={!!cfg.enabled} disabled={!platforms[name]?.enabled || (platforms[name]?.scheduleSupported === false && platforms[name]?.preparationSupported !== true)} onChange={(e) => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], enabled: e.target.checked } } }))} /><b>{name}</b><span className={platforms[name]?.enabled ? "state good" : "state bad"}>{platforms[name]?.enabled ? "Connected" : "Unavailable"}</span></label>
          {name === "tiktok" && <small className="line">NOVA prepares a native Studio video at these times. TikTok still requires your privacy review and confirmation for each post.</small>}<small>Days (1=Mon…7=Sun)</small><input value={(cfg.days || []).join(",")} onChange={(e) => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], days: e.target.value.split(",").map(Number).filter((n) => n >= 1 && n <= 7) } } }))} />
          <small>Times (24-hour format)</small><input value={(cfg.times || []).join(",")} onChange={(e) => setSchedule((s) => ({ ...s, platforms: { ...s.platforms, [name]: { ...s.platforms[name], times: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) } } }))} placeholder="09:00,18:30" />
        </div>)}
        <button className="go" disabled={scheduleBusy} onClick={async () => { setScheduleBusy(true); try { setSchedule(await call("/api/schedule", "PUT", schedule)); setNotice("Schedules saved."); } catch (e) { setNotice(e.message); } finally { setScheduleBusy(false); } }}>{scheduleBusy ? "Saving…" : "Save schedules"}</button>
        <h3>Publishing jobs</h3>{jobs.map((j) => <div className="card" key={j.id}><b>{j.platform}</b> · {j.status}<small className="line">{new Date(j.scheduled_at).toLocaleString()} · Item {j.item_id} · Attempts {j.attempts}</small>{["failed", "needs_review"].includes(j.status) && <button onClick={async () => { if (!window.confirm("Check the platform first. Confirm this post was NOT published, then retry?")) return; try { await call(`/api/schedule/jobs/${j.id}/retry`, "POST", { verifiedNotPublished: true }); setNotice("Job queued for retry."); refresh(); } catch (e) { setNotice(e.message); } }}>Retry after checking platform</button>}</div>)}{!jobs.length && <p>No publishing jobs scheduled.</p>}
      </section>}

      {tab === "tasks" && <section>
        <div className="row spread"><div><h2>Projects & tasks</h2><p>NOVA's persistent work memory. Tasks and projects are saved in the database.</p></div><button onClick={loadManager}>Refresh</button></div>
        <div className="card">
          <h3>New project</h3>
          <div className="row"><input value={newProjectTitle} onChange={(e) => setNewProjectTitle(e.target.value)} placeholder="Project name…" /><button className="go" disabled={managerBusy || !newProjectTitle.trim()} onClick={addManagerProject}>Create project</button></div>
        </div>
        <div className="card">
          <h3>New task</h3>
          <div className="row"><input value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} placeholder="What needs doing?" /><select value={newTaskProject} onChange={(e) => setNewTaskProject(e.target.value)}><option value="">No project</option>{managerProjects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select><input type="date" value={newTaskDue} onChange={(e) => setNewTaskDue(e.target.value)} aria-label="Task due date" /><select value={newTaskPriority} onChange={(e) => setNewTaskPriority(e.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select><button className="go" disabled={managerBusy || !newTaskTitle.trim()} onClick={addManagerTask}>Add task</button></div>
        </div>
        <h3>Active projects</h3>
        {managerProjects.map((project) => <div className="card" key={project.id}><b>{project.title}</b> · {project.status}<small className="line">Project #{project.id} · {project.open_tasks} open tasks</small><div className="row">{project.status !== "paused" && project.status !== "completed" && <button disabled={managerBusy} onClick={() => updateManagerProject(project, "paused")}>Pause</button>}{project.status === "paused" && <button disabled={managerBusy} onClick={() => updateManagerProject(project, "active")}>Resume</button>}{project.status !== "completed" && <button className="go" disabled={managerBusy} onClick={() => updateManagerProject(project, "completed")}>Complete project</button>}</div></div>)}
        {!managerProjects.length && <p>No projects yet.</p>}
        <h3>Tasks</h3>
        {managerTasks.map((task) => <div className="card" key={task.id}>
          <div className="row spread"><b>{task.title}</b><small>#{task.id} · {task.priority}</small></div>
          <small className="line">{task.project_title || "No project"} · {task.status}{task.due_at ? ` · Due ${new Date(task.due_at).toLocaleString()}` : ""}</small>
          {task.status !== "done" && task.status !== "cancelled" && <div className="row"><button disabled={managerBusy} onClick={() => updateManagerTask(task, "in_progress")}>Start</button><button className="go" disabled={managerBusy} onClick={() => updateManagerTask(task, "done")}>Complete</button></div>}
        </div>)}
        {!managerTasks.length && <p>No tasks yet. Add one above or tell NOVA in chat: “remind me to …”.</p>}
      </section>}

      {tab === "chat" && <section>
        <div className="row spread"><div><h2>Talk to NOVA</h2><p>Chats are saved in NOVA's conversation history.</p></div><button onClick={async () => { try { const c = await call("/api/conversations", "POST", { kind: "assistant", platform: "nova", title: "New NOVA chat" }); setChatConversationId(c.id); setChat([]); } catch (e) { setNotice(e.message); } }}>New chat</button></div>
        <label className="provider-select">AI model
          <select value={chatProvider} onChange={(e) => setChatProvider(e.target.value)}>
            <option value="">Default ({aiProviders?.active || "gemini"})</option>
            {Object.entries(aiProviders?.providers || {}).filter(([name, p]) => p.configured && name !== "meta_ai").map(([name]) => <option key={name} value={name === "openai" ? "openai" : name === "claude" ? "claude" : "gemini"}>{name}</option>)}
          </select>
        </label>
        {chat.map((c, i) => <div key={i} className={`bubble ${c.from}`}>{c.text}</div>)}
        <div className="row"><input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Message NOVA…" /><button onClick={startVoiceInput} title={voiceListening ? "Stop listening" : "Tap to speak"}>{voiceListening ? "Stop mic" : "🎙️"}</button><button onClick={send}>Send</button>{voiceEnabled && <button onClick={() => window.speechSynthesis?.cancel()}>Stop speaking</button>}</div>
        <label className="row"><input type="checkbox" checked={voiceEnabled} onChange={(e) => { setVoiceEnabled(e.target.checked); if (!e.target.checked) window.speechSynthesis?.cancel(); }} /> Speak NOVA's replies aloud</label>
      </section>}

      {tab === "inbox" && <section className="two-col">
        <div><div className="row spread"><h2>Unified inbox</h2><button onClick={async () => { try { const r = await call("/api/instagram/inbox/sync", "POST", { limit: 30 }); setNotice(`Instagram synced ${r.conversations} conversations and ${r.importedMessages} messages.`); await refresh(); } catch (e) { setNotice(e.message); } }}>Sync Instagram inbox</button></div>{inbox.map((c) => <button className={`conversation ${selectedConversation === c.id ? "selected" : ""}`} key={c.id} onClick={() => setSelectedConversation(c.id)}><b>{c.contact_name || c.title}</b><small>{c.platform} · {c.last_message || "No messages"}</small></button>)}{!inbox.length && <p>No connected human conversations yet. Connect an approved messaging integration to receive messages.</p>}</div>
        <div><h3>{selected?.contact_name || selected?.title || "Select a conversation"}</h3>{messages.map((m) => <div className={`bubble ${m.role === "assistant" ? "nova" : "you"}`} key={m.id}><small>{m.sender || m.role} · {new Date(m.created_at).toLocaleString()}</small><div>{m.content}</div></div>)}
          {selected && ["whatsapp", "instagram"].includes(selected.platform) && <div className="row"><input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder={selected.platform === "instagram" ? "Reply via Instagram…" : "Reply via WhatsApp Business…"} /><button onClick={sendReply}>Send</button></div>}
          {selected && !["whatsapp", "instagram"].includes(selected.platform) && <small>Read-only until a supported sending integration is configured.</small>}
        </div>
      </section>}

      {tab === "comments" && <section>
        <div className="row spread"><div><h2>Instagram Comment Manager</h2><p>Recent post comments, threaded replies and live webhook updates.</p></div><button onClick={syncInstagramComments} disabled={igBusy}>{igBusy ? "Syncing…" : "Sync Instagram comments"}</button></div>
        <div className="two-col comment-layout">
          <div><h3>Instagram comments</h3>{igComments.filter((comment) => !comment.parent_comment_id).map((comment) => <button className={`conversation ${igSelectedComment === comment.comment_id ? "selected" : ""}`} key={comment.comment_id} onClick={() => openInstagramThread(comment.comment_id)}><b>{comment.username || "Instagram user"}</b><small>{comment.message || "(No text)"}</small>{comment.media_caption && <small className="line">On post: {comment.media_caption}</small>}<small>{comment.timestamp ? new Date(comment.timestamp).toLocaleString() : "Date unavailable"}</small></button>)}{!igComments.some((comment) => !comment.parent_comment_id) && <p>No Instagram comments stored yet. Sync recent posts or configure the Instagram comments webhook.</p>}</div>
          <div><h3>Instagram thread</h3>{igThread ? <><div className="comment-thread">{igThread.thread.map((comment) => <div className={`comment-message ${comment.parent_comment_id ? "reply" : "root"}`} key={comment.comment_id}><b>{comment.username || "Instagram user"}</b><p>{comment.message}</p><small>{comment.timestamp ? new Date(comment.timestamp).toLocaleString() : ""}</small></div>)}</div><div className="row"><input value={igReply} onChange={(e) => setIgReply(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendInstagramReply()} placeholder="Write a public Instagram reply…"/><button disabled={igBusy || !igReply.trim()} onClick={sendInstagramReply}>Send reply</button></div></> : <p>Select an Instagram comment to view its thread and reply.</p>}</div>
        </div>
        <hr />
        <div className="row spread"><div><h2>Facebook Comment Manager</h2><p>Historical comments, new comments and replies from existing threads.</p></div><button onClick={() => syncFacebookComments("recent")} disabled={fbBusy}>{fbBusy ? "Syncing…" : "Sync latest activity"}</button></div>
        <div className="card">
          <b>Comment archive</b>
          <p>{fbCommentStatus?.counts?.comments ?? 0} comments · {fbCommentStatus?.counts?.replies ?? 0} replies stored</p>
          <small>{fbCommentStatus?.lastSync?.at ? `Last sync: ${new Date(fbCommentStatus.lastSync.at).toLocaleString()}` : "No sync completed yet."}</small>
          <div className="row"><button className="go" disabled={fbBusy || fbCommentStatus?.backfill?.complete} onClick={() => syncFacebookComments("backfill")}>{fbBusy ? "Importing…" : fbCommentStatus?.backfill?.complete ? "Historical import complete" : "Import / continue all historical comments"}</button><button disabled={fbBusy} onClick={loadFacebookComments}>Refresh inbox</button></div>
          {fbCommentStatus?.backfill?.complete && <small className="line">Historical post scan completed. Ongoing sync checks recent posts and previously imported threads.</small>}
        </div>
        <div className="card">
          <b>Comment autopilot</b>
          <p>{autopilot ? `Mode: ${autopilot.settings.mode}` : "Loading…"}{autopilot?.paused ? " · PAUSED: the emergency pause is on" : ""}</p>
          <small className="line">Off: NOVA never replies by itself. Draft: NOVA prepares replies for your approval. Auto: NOVA sends only low-risk replies that pass every safety check and escalates everything else to you. Pausing publishing also stops the autopilot.</small>
          <div className="row">
            {["off", "draft", "auto"].map((m) => <button key={m} className={autopilot?.settings.mode === m ? "on" : ""} disabled={fbBusy} onClick={() => { if (m === "auto" && !window.confirm("Auto mode lets NOVA post public replies without asking first. Draft mode is safer to start with. Enable Auto?")) return; saveAutopilot({ mode: m }); }}>{m}</button>)}
            <button disabled={fbBusy || !autopilot || autopilot.settings.mode === "off"} onClick={runAutopilotNow}>Run now</button>
          </div>
          {autopilot && <small className="line">Last 7 days: {Object.entries(autopilot.counts).map(([k, v]) => `${k} ${v}`).join(" · ") || "no activity"} · limits: {autopilot.settings.maxPerRun} per run, {autopilot.settings.maxPerDay} per day, only comments from the last {autopilot.settings.maxAgeHours} hours. {autopilot.note}</small>}
          {automation.length > 0 && <><h3>Needs your attention</h3>{automation.map((item) => <div className="card" key={item.comment_id}>
            <b>{item.from_name || "Facebook user"}</b> · {item.status}
            <p>{item.message}</p>
            {item.reason && <small className="line">{item.reason}</small>}
            {item.draft && <p><i>Draft:</i> {item.draft}</p>}
            {item.status === "needs_review" && <small className="line">The outcome of this reply is uncertain. Check the Facebook Page before doing anything else.</small>}
            <div className="row">{item.draft && ["drafted", "needs_human", "failed"].includes(item.status) && <button className="go" disabled={fbBusy} onClick={() => approveAutomation(item)}>Send this reply</button>}<button disabled={fbBusy} onClick={() => openFacebookThread(item.comment_id)}>Open thread</button><button disabled={fbBusy} onClick={() => dismissAutomation(item)}>Dismiss</button></div>
          </div>)}</>}
        </div>
        <div className="row"><input value={fbCommentSearch} onChange={(e) => setFbCommentSearch(e.target.value)} placeholder="Search comments or commenters…" /><button onClick={loadFacebookComments}>Search</button></div>
        <div className="two-col comment-layout">
          <div><h3>Comments</h3>{fbComments.filter((comment) => !comment.parent_comment_id).map((comment) => <button className={`conversation ${fbSelectedComment === comment.comment_id ? "selected" : ""}`} key={comment.comment_id} onClick={() => openFacebookThread(comment.comment_id)}><b>{comment.from_name || "Facebook user"}</b><small>{comment.message || "(No text)"}</small>{comment.post_message && <small className="line">On post: {comment.post_message}</small>}{comment.permalink_url && <small className="line"><a href={comment.permalink_url} target="_blank" rel="noreferrer">Open Facebook post</a></small>}<small>{comment.comment_count || 0} replies · {comment.created_time ? new Date(comment.created_time).toLocaleString() : "Date unavailable"}</small></button>)}{!fbComments.some((comment) => !comment.parent_comment_id) && <p>No comments imported yet. Start the historical import or sync latest activity.</p>}</div>
          <div><h3>Conversation thread</h3>{fbThread ? <><div className="comment-thread">{fbThread.thread.map((message) => <div className={`comment-message ${message.parent_comment_id ? "reply" : "root"}`} key={message.comment_id}><b>{message.from_name || "Facebook user"}</b><p>{message.message}</p><small>{message.created_time ? new Date(message.created_time).toLocaleString() : ""}</small></div>)}</div>{fbThread.comment.can_reply && <div className="row"><input value={fbReply} onChange={(e) => setFbReply(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendFacebookReply()} placeholder="Review or write a public Facebook reply…" /><button disabled={fbBusy} onClick={draftFacebookReply}>Draft with NOVA</button><button disabled={fbBusy || !fbReply.trim()} onClick={sendFacebookReply}>Send reply</button></div>}{!fbThread.comment.can_reply && <small>Facebook does not currently allow a reply to this comment.</small>}</> : <p>Select a comment to view its full conversation and reply.</p>}</div>
        </div>
      </section>}

      {tab === "history" && <section>
        <h2>Conversation history</h2><p>Imported, NOVA and connected-platform conversations are kept separately and searchable.</p>
        <div className="row"><input value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && searchHistory()} placeholder="Search conversations and messages" /><button onClick={searchHistory}>Search</button><button onClick={refresh}>All</button></div>
        <div className="history-list">{conversations.map((c) => <div className="history-entry" key={c.id}><button className="conversation" onClick={() => { setSelectedConversation(c.id); setTab("inbox"); }}><b>{c.title || c.contact_name}</b><small>{c.kind} · {c.platform} · {c.last_message || "No messages"}</small></button><div className="row"><button onClick={() => exportHistory(c)}>Export</button><button onClick={() => deleteHistory(c)}>Delete</button></div></div>)}</div>
        <h3>Import an exported conversation</h3><p>Paste a JSON object with a title, platform/source, and a messages array. This imports a copy; it does not live-sync the external app.</p>
        <textarea rows="8" value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={'{"title":"Claude chat","platform":"claude","messages":[{"role":"user","content":"Hello"},{"role":"assistant","content":"Hi"}]}'} />
        <button className="go" onClick={importHistory}>Import conversation JSON</button>
      </section>}

      {tab === "connections" && <section>
        <h2>Connected services</h2><h3>Social platforms</h3><TikTokConnect call={call} connected={!!platforms.tiktok?.enabled} setNotice={setNotice} />{Object.entries(platforms).filter(([k]) => k !== "whatsapp").map(([name, p]) => <div className="card" key={name}><b>{name}</b><span className={`state ${p.enabled ? "good" : "bad"}`}>{p.enabled ? "Configured" : "Not connected"}</span><small className="line">{p.note}</small>{name === "instagram" && <button disabled={!p.enabled || busy} onClick={async () => { setBusy(true); try { const result = await call("/api/platforms/instagram/check", "POST"); setNotice(result.ok ? `Instagram connected: @${result.account.username} · ${result.account.mediaCount} posts.` : result.note); } catch (error) { setNotice(error.message); } finally { setBusy(false); } }}>Verify Instagram connection</button>}</div>)}
        <div className="card"><b>WhatsApp Business</b><span className={`state ${platforms.whatsapp?.enabled ? "good" : "bad"}`}>{platforms.whatsapp?.enabled ? "Configured" : "Not configured"}</span><small className="line">{platforms.whatsapp?.note}. This uses the official Business Cloud API, not ordinary personal WhatsApp automation.</small></div>
        <h3>AI providers</h3>{aiProviders && Object.entries(aiProviders.providers).map(([name, p]) => <div className="card" key={name}><b>{name}</b><span className={`state ${p.configured ? "good" : "bad"}`}>{p.configured ? "Configured" : "Unavailable"}</span><small className="line">{p.note || p.mode}</small></div>)}
        <p>ChatGPT and Claude API connections are separate from consumer-app chat histories. Exported histories can be imported in the History tab. Meta AI is currently import-only.</p>
      </section>}

      {tab === "log" && <section>{log.map((l, i) => <div className="card" key={i}><b>{l.type}</b><small className="line">{new Date(l.time).toLocaleString()}</small><pre>{JSON.stringify(l.details, null, 2)}</pre></div>)}</section>}
      </main>
    </div>
  );
}
