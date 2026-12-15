import "dotenv/config";
import express from "express";
import cors from "cors";
import { generateIdea, chat, recommendPostingTimes } from "./brain.js";
import { queue } from "./queue.js";
import { logEvent, readLog } from "./log.js";
import { getState, setState } from "./state.js";
import { platforms } from "./platforms/index.js";
import { getScheduleSettings, setScheduleSettings, approveAndSchedule, startScheduler } from "./scheduler.js";

const app = express();
const allowedOrigins = (process.env.DASHBOARD_ORIGIN || "").split(",").map((value) => value.trim()).filter(Boolean);
if (process.env.NODE_ENV !== "production") allowedOrigins.push("http://localhost:5173", "http://127.0.0.1:5173");
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origin not allowed by CORS"));
  },
}));
app.use(express.json());

// Wrap async routes so errors return JSON instead of crashing.
const route = (fn) => (req, res) =>
  fn(req, res).catch((e) => res.status(500).json({ error: e.message }));

async function publish(item) {
  // Approval schedules a post; only the scheduler publishes when it is due.
  return approveAndSchedule(item);
}

app.get("/", (req, res) => res.send("Nova core is alive"));
app.get("/api/status", route(async (req, res) => res.json(await getState())));
app.get("/api/platforms", route(async (req, res) => res.json(
  Object.fromEntries(Object.entries(platforms).map(([name, adapter]) => [name, { name, mode: adapter.mode, available: !!adapter.enabled() }]))
)));
app.post("/api/pause", route(async (req, res) => { await logEvent("paused"); res.json(await setState({ paused: true })); }));
app.post("/api/resume", route(async (req, res) => { await logEvent("resumed"); res.json(await setState({ paused: false })); }));
app.post("/api/auto-approve", route(async (req, res) => {
  await logEvent("auto_approve_changed", { value: !!req.body.value });
  res.json(await setState({ autoApprove: !!req.body.value }));
}));

app.post("/api/ideas/generate", route(async (req, res) => {
  const idea = await generateIdea(req.body.topic);
  const item = await queue.add({ ...idea, platforms: req.body.platforms || Object.keys(platforms).filter((p) => platforms[p].enabled()) });
  await logEvent("idea_generated", { id: item.id, title: item.title });
  if ((await getState()).autoApprove) {
    await queue.update(item.id, { approved: true });
    await approveAndSchedule(item);
  }
  res.json(await queue.get(item.id));
}));

app.get("/api/queue", route(async (req, res) => res.json(await queue.all())));
app.post("/api/queue/:id/approve", route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "not found" });
  await logEvent("approved", { id: item.id });
  await publish(item);
  res.json(await queue.get(item.id));
}));
app.post("/api/queue/:id/reject", route(async (req, res) => {
  const item = await queue.get(req.params.id);
  if (!item) return res.status(404).json({ error: "not found" });
  if (item.scheduleSlot) {
    const { query } = await import("./store.js");
    await query("update nova_schedule_slots set status='rejected',updated_at=now() where slot_key=$1", [item.scheduleSlot]);
  }
  await logEvent("rejected", { id: req.params.id });
  res.json(await queue.update(req.params.id, { status: "rejected" }));
}));

app.get("/api/schedule", route(async (req, res) => res.json(await getScheduleSettings())));
app.put("/api/schedule", route(async (req, res) => res.json(await setScheduleSettings(req.body))));
app.post("/api/schedule/recommend", route(async (req, res) => {
  const settings = await getScheduleSettings();
  const recommendations = await recommendPostingTimes(Object.keys(platforms), settings.timezone);
  await logEvent("schedule_recommendations_generated", { recommendations });
  res.json({ ...recommendations, disclaimer: "AI estimates only; review and apply manually. Account-specific analytics are not connected." });
}));
app.get("/api/schedule/jobs", route(async (req, res) => {
  const { query } = await import("./store.js");
  const result = await query("select * from nova_publish_jobs order by scheduled_at asc limit 200");
  res.json(result.rows);
}));

app.get("/api/log", route(async (req, res) => res.json(await readLog())));
app.post("/api/chat", route(async (req, res) => res.json({ reply: await chat(req.body.message) })));

const port = process.env.PORT || 3001;
app.listen(port, () => { console.log(`Nova core running on port ${port}`); startScheduler(); });
