import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveFfmpeg, readLimits, runFfmpegSelfTest, verdict, runDiagnostics } from "../../src/studio/diagnostics.js";

const ffmpeg = await resolveFfmpeg();
const skipReal = ffmpeg ? false : "FFmpeg is not installed on this machine";
const fakeFs = (files) => ({ readFileSync: (p) => { if (p in files) return files[p]; throw new Error("ENOENT"); } });
const fakeOs = { totalmem: () => 4096 * 1048576, availableParallelism: () => 4 };

test("limits: cgroup v2 shows a 512 MB / 0.1 CPU container as such (what Render reports from inside)", () => {
  const l = readLimits({ fsImpl: fakeFs({ "/sys/fs/cgroup/memory.max": "536870912\n", "/sys/fs/cgroup/cpu.max": "10000 100000\n" }), osImpl: fakeOs });
  assert.deepEqual([l.cgroup, l.memoryLimitMb, l.cpuCores, l.hostMemoryMb, l.hostCpus], ["v2", 512, 0.1, 4096, 4]);
});
test("limits: unlimited, cgroup v1 and no cgroup are all understood", () => {
  assert.equal(readLimits({ fsImpl: fakeFs({ "/sys/fs/cgroup/memory.max": "max", "/sys/fs/cgroup/cpu.max": "max 100000" }), osImpl: fakeOs }).memoryLimitMb, null);
  const v1 = readLimits({ fsImpl: fakeFs({ "/sys/fs/cgroup/memory/memory.limit_in_bytes": "1073741824", "/sys/fs/cgroup/cpu/cpu.cfs_quota_us": "50000", "/sys/fs/cgroup/cpu/cpu.cfs_period_us": "100000" }), osImpl: fakeOs });
  assert.deepEqual([v1.cgroup, v1.memoryLimitMb, v1.cpuCores], ["v1", 1024, 0.5]);
  assert.equal(readLimits({ fsImpl: fakeFs({ "/sys/fs/cgroup/memory/memory.limit_in_bytes": "9223372036854771712" }), osImpl: fakeOs }).memoryLimitMb, null);
  assert.equal(readLimits({ fsImpl: fakeFs({}), osImpl: fakeOs }).cgroup, "none");
});

const ok = (over = {}) => ({ ok: true, wallMs: 6000, peakRssMb: 120, projected: { seconds30At720p: 45, seconds30At1080p: 101 }, ...over });
test("verdict: verified only when FFmpeg exists, the render worked, memory has headroom and speed is acceptable", () => {
  const v = verdict({ ffmpeg: { path: "x" }, limits: { memoryLimitMb: 512 }, result: ok() });
  assert.equal(v.status, "verified");
});
test("verdict: every failure mode is named honestly and none counts as verified", () => {
  const f = { path: "x" };
  assert.equal(verdict({ ffmpeg: null, limits: {}, result: null }).status, "ffmpeg_missing");
  assert.equal(verdict({ ffmpeg: f, limits: { memoryLimitMb: 512 }, result: { ok: false, signal: "SIGKILL" } }).status, "too_much_memory");
  assert.equal(verdict({ ffmpeg: f, limits: {}, result: { ok: false, error: "boom" } }).status, "failed");
  assert.equal(verdict({ ffmpeg: f, limits: { memoryLimitMb: 512 }, result: ok({ peakRssMb: 400 }) }).status, "too_much_memory");
  assert.equal(verdict({ ffmpeg: f, limits: { memoryLimitMb: 512 }, result: ok({ projected: { seconds30At720p: 2400 } }) }).status, "too_slow");
  assert.equal(verdict({ ffmpeg: f, limits: { memoryLimitMb: 512 }, result: ok({ peakRssMb: null }) }).status, "not_measurable");
  const assumed = verdict({ ffmpeg: f, limits: {}, result: ok() });
  assert.equal(assumed.status, "verified"); assert.match(assumed.reasons[0], /512 MB was assumed/);
  assert.equal(verdict({ ffmpeg: f, limits: { memoryLimitMb: 512 }, result: ok({ projected: { seconds30At720p: 2400 } }), maxRenderSeconds: 3600 }).status, "verified");
});

test("FFmpeg is found (optional bundled package may be absent) and a bogus FFMPEG_PATH falls through safely", { skip: skipReal }, async () => {
  assert.ok(ffmpeg.version); assert.ok(["system", "ffmpeg-static", "FFMPEG_PATH"].includes(ffmpeg.source));
  const viaBogus = await resolveFfmpeg({ env: { FFMPEG_PATH: "/no/such/ffmpeg" } });
  assert.ok(viaBogus && viaBogus.path !== "/no/such/ffmpeg");
  assert.equal(await resolveFfmpeg({ env: { FFMPEG_PATH: "/no/such/ffmpeg" }, importer: async () => { throw new Error("none"); }, run: () => ({ status: 1 }) }), null);
});
test("the real self-test renders a video, measures memory and time, and cleans up after itself", { skip: skipReal }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nova-diag-"));
  const r = await runFfmpegSelfTest({ ffmpegPath: ffmpeg.path, level: "quick", tmpDir: dir });
  assert.equal(r.ok, true, r.error);
  assert.ok(r.wallMs > 0 && r.outputBytes > 1000);
  if (process.platform === "linux") assert.ok(r.peakRssMb > 5 && r.peakRssMb < 2000, `peak ${r.peakRssMb}`);
  assert.ok(r.projected.seconds30At1080p > r.projected.seconds30At720p);
  assert.deepEqual(fs.readdirSync(dir), [], "the test video must be deleted");
  fs.rmSync(dir, { recursive: true });
});
test("a missing binary is reported as a failure, never thrown", async () => {
  const r = await runFfmpegSelfTest({ ffmpegPath: "/no/such/binary" });
  assert.equal(r.ok, false); assert.ok(r.error);
});
test("full diagnostics produce a stored-ready report with a verdict", { skip: skipReal }, async () => {
  const d = await runDiagnostics({ level: "quick", env: {} });
  assert.ok(d.at && d.limits && d.ffmpeg.version);
  assert.ok(["verified", "too_slow", "too_much_memory", "not_measurable"].includes(d.verdict.status));
});
