import "dotenv/config";
import express from "express";
import cors from "cors";
import { generateIdea, chat } from "./brain.js";
import { queue } from "./queue.js";
import { logEvent, readLog } from "./log.js";
import { getState, setState } from "./state.js";
import { platforms } from "./platforms/index.js";

const app = express();
app.use(cors()); // later: restrict to your dashboard's URL
app.use(express.json());

// Wrap async routes so errors return JSON instead of crashing.
const route = (fn) => (req, res) =>
  fn(req, res).catch((e) => res.status(500).json({ error: e.message }));

async function publish(item) {
  if ((await getState()).paused) {
    await logEvent("blocked_paused", { id: item.id });
    return { blocked: true };
  }
  const results = {};
  for (const name of item.platforms) {
    const adapter = platforms[name];
    if (!adapter) continue;
    try { results[name] = await adapter.post(item); }
    catch (e) { results[name] = { ok: false, note: e.message }; }
    await logEvent("post_attempt", { id: item.id, platform: name, result: results[name] });
  }
  const total = Object.keys(results).length;
  const oks = Object.values(results).filter((r) => r.ok).length;
  const status = total === 0 ? "failed" : oks === total ? "posted" : oks === 0 ? "failed" : "partial";
  if (total === 0) results.none = { ok: false, note: "No platforms enabled" };
  await queue.update(item.id, { status, results });
  await logEvent("publish_finished", { id: item.id, status });
  return results;
}

app.get("/", (req, res) => res.send("Nova core is alive"));
app.get("/api/status", route(async (req, res) => res.json(await getState())));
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
  if ((await getState()).autoApprove) await publish(item);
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
  await logEvent("rejected", { id: req.params.id });
  res.json(await queue.update(req.params.id, { status: "rejected" }));
}));

app.get("/api/log", route(async (req, res) => res.json(await readLog())));
app.post("/api/chat", route(async (req, res) => res.json({ reply: await chat(req.body.message) })));

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Nova core running on port ${port}`));
