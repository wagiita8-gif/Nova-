// Same test against your deployed backend (real Neon, real Render):
//   NOVA_URL=https://nova-atgo.onrender.com NOVA_API_KEY=... node scripts/live-e2e.mjs
import { writeFile } from "node:fs/promises";
const { NOVA_URL, NOVA_API_KEY } = process.env;
if (!NOVA_URL || !NOVA_API_KEY) throw new Error("Set NOVA_URL and NOVA_API_KEY");
const call = async (path, body) => {
  const r = await fetch(NOVA_URL + path, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${NOVA_API_KEY}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${d.error || r.status}`);
  return d;
};
const p = await call("/api/studio/projects", { title: "Live render test", doc: { scenes: [{ seconds: 3, caption: "Scene one" }, { seconds: 3, caption: "Scene two", background: "#5b3df5", transition: "slide" }] } });
const { id } = await call(`/api/studio/projects/${p.id}/render`, {});
for (;;) {
  await new Promise((r) => setTimeout(r, 5000));
  const v = (await call("/api/studio/videos")).find((x) => x.id === id);
  console.log(v.status, v.progress ?? "");
  if (v.status === "failed") throw new Error(v.error);
  if (v.status === "ready") break;
}
await writeFile("nova-live.mp4", Buffer.from((await call(`/api/studio/videos/${id}`)).video.split(",")[1], "base64"));
console.log("PASS: nova-live.mp4");
