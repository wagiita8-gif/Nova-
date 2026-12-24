// FFmpeg self-test. Run it ON the deployed server (Render): a benchmark on another machine proves nothing about Render.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Find an FFmpeg binary: FFMPEG_PATH, the optional bundled "ffmpeg-static" package, then the system one. */
export async function resolveFfmpeg({ env = process.env, importer = (name) => import(name), run = spawnSync } = {}) {
  const candidates = [];
  if (env.FFMPEG_PATH) candidates.push({ path: env.FFMPEG_PATH, source: "FFMPEG_PATH" });
  try { const m = await importer("ffmpeg-static"); const p = m.default || m; if (typeof p === "string" && p) candidates.push({ path: p, source: "ffmpeg-static" }); } catch { /* optional dependency not installed */ }
  candidates.push({ path: "ffmpeg", source: "system" });
  for (const c of candidates) {
    const r = run(c.path, ["-version"], { encoding: "utf8", timeout: 10_000 });
    if (r.status === 0 && /ffmpeg version/i.test(r.stdout || "")) return { ...c, version: (r.stdout.match(/ffmpeg version (\S+)/i) || [])[1] || "unknown" };
  }
  return null;
}

/** What the container is actually allowed to use (cgroup limits), not what the host machine has. */
export function readLimits({ fsImpl = fs, osImpl = os } = {}) {
  const read = (p) => { try { return fsImpl.readFileSync(p, "utf8").trim(); } catch { return null; } };
  let memoryLimitMb = null, cpuCores = null, cgroup = "none";
  const v2mem = read("/sys/fs/cgroup/memory.max");
  const v2cpu = read("/sys/fs/cgroup/cpu.max");
  if (v2mem !== null || v2cpu !== null) {
    cgroup = "v2";
    if (v2mem && v2mem !== "max" && Number(v2mem) > 0) memoryLimitMb = Math.round(Number(v2mem) / 1048576);
    if (v2cpu) { const [q, p] = v2cpu.split(/\s+/); if (q !== "max" && Number(q) > 0 && Number(p) > 0) cpuCores = Math.round((Number(q) / Number(p)) * 100) / 100; }
  } else {
    const v1mem = read("/sys/fs/cgroup/memory/memory.limit_in_bytes");
    const q = read("/sys/fs/cgroup/cpu/cpu.cfs_quota_us"), p = read("/sys/fs/cgroup/cpu/cpu.cfs_period_us");
    if (v1mem !== null || q !== null) {
      cgroup = "v1";
      if (v1mem && Number(v1mem) > 0 && Number(v1mem) < 2 ** 50) memoryLimitMb = Math.round(Number(v1mem) / 1048576);
      if (q && p && Number(q) > 0 && Number(p) > 0) cpuCores = Math.round((Number(q) / Number(p)) * 100) / 100;
    }
  }
  return { cgroup, memoryLimitMb, cpuCores, hostMemoryMb: Math.round(osImpl.totalmem() / 1048576), hostCpus: osImpl.availableParallelism ? osImpl.availableParallelism() : osImpl.cpus().length };
}

const LEVELS = { quick: 4, standard: 10 };

/** Render a small vertical test video while sampling the process's peak memory. Never throws; reports failure in the result. */
export async function runFfmpegSelfTest({ ffmpegPath, level = "quick", spawnImpl = spawn, fsImpl = fs, tmpDir = os.tmpdir(), sampleMs = 50 } = {}) {
  const seconds = LEVELS[level] || LEVELS.quick;
  const out = path.join(tmpDir, `nova-selftest-${process.pid}-${Date.now()}.mp4`);
  const args = ["-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", `testsrc2=size=720x1280:rate=30:duration=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`,
    "-vf", "fade=t=in:st=0:d=0.5,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-threads", "1", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out];
  const started = Date.now();
  let peakKb = 0, stderr = "";
  try {
    const result = await new Promise((resolve) => {
      const child = spawnImpl(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
      const timer = setInterval(() => {
        try {
          const status = fsImpl.readFileSync(`/proc/${child.pid}/status`, "utf8");
          const m = /VmHWM:\s+(\d+)/.exec(status) || /VmRSS:\s+(\d+)/.exec(status);
          if (m) peakKb = Math.max(peakKb, Number(m[1]));
        } catch { /* process already gone, or /proc unavailable */ }
      }, sampleMs);
      const kill = setTimeout(() => child.kill("SIGKILL"), 240_000);
      child.stderr?.on("data", (d) => { if (stderr.length < 2000) stderr += d.toString(); });
      child.on("error", (e) => { clearInterval(timer); clearTimeout(kill); resolve({ code: -1, signal: null, error: e.message }); });
      child.on("close", (code, signal) => { clearInterval(timer); clearTimeout(kill); resolve({ code, signal }); });
    });
    const wallMs = Date.now() - started;
    let outputBytes = 0;
    try { outputBytes = fsImpl.statSync(out).size; } catch { /* no output */ }
    const ok = result.code === 0 && outputBytes > 0;
    const wallSeconds = wallMs / 1000;
    return {
      ok, level, wallMs, videoSeconds: seconds, width: 720, height: 1280, outputBytes,
      peakRssMb: peakKb ? Math.round(peakKb / 1024) : null,
      exitCode: result.code, signal: result.signal || null, error: result.error || (ok ? null : (stderr.trim().slice(0, 300) || (result.signal ? `Killed by ${result.signal}` : "FFmpeg failed"))),
      // Estimates scaled from this test (same machine, same settings). They are projections, not measurements.
      projected: ok ? { seconds30At720p: Math.round((wallSeconds / seconds) * 30), seconds30At1080p: Math.round((wallSeconds / seconds) * 30 * 2.25) } : null,
    };
  } finally { try { fsImpl.unlinkSync(out); } catch { /* nothing to clean */ } }
}

/** Turn numbers into a plain verdict. Video features stay locked unless this says "verified". */
export function verdict({ ffmpeg, limits, result, maxRenderSeconds = 900 } = {}) {
  const numbers = { memoryLimitMb: limits?.memoryLimitMb ?? null, cpuCores: limits?.cpuCores ?? null, peakRssMb: result?.peakRssMb ?? null, projected30sAt720p: result?.projected?.seconds30At720p ?? null };
  if (!ffmpeg) return { status: "ffmpeg_missing", reasons: ["No FFmpeg binary was found. Install the optional ffmpeg-static package, or set FFMPEG_PATH."], numbers };
  if (!result?.ok) {
    const oom = result?.signal === "SIGKILL";
    return { status: oom ? "too_much_memory" : "failed", reasons: [oom ? "FFmpeg was killed, most likely for using more memory than the server allows." : `The test render failed: ${result?.error || "unknown error"}`], numbers };
  }
  const reasons = [];
  const memLimit = limits?.memoryLimitMb ?? 512;
  if (!limits?.memoryLimitMb) reasons.push("The container's memory limit could not be read, so 512 MB was assumed.");
  if (result.peakRssMb === null) return { status: "not_measurable", reasons: [...reasons, "Peak memory could not be measured on this system, so safety cannot be confirmed."], numbers };
  if (result.peakRssMb > memLimit * 0.6) return { status: "too_much_memory", reasons: [...reasons, `The test used ${result.peakRssMb} MB; the limit is ${memLimit} MB and video rendering needs headroom for the server itself.`], numbers };
  if (result.projected.seconds30At720p > maxRenderSeconds) return { status: "too_slow", reasons: [...reasons, `A 30-second 720x1280 video is projected to take about ${Math.round(result.projected.seconds30At720p / 60)} minutes (limit ${Math.round(maxRenderSeconds / 60)}).`], numbers };
  return { status: "verified", reasons: [...reasons, `Test render finished in ${(result.wallMs / 1000).toFixed(1)} s using about ${result.peakRssMb} MB. A 30 s video is projected at about ${Math.round(result.projected.seconds30At720p / 60 * 10) / 10} minutes (an estimate).`], numbers };
}

export async function runDiagnostics({ level = "quick", env = process.env } = {}) {
  const ffmpeg = await resolveFfmpeg({ env });
  const limits = readLimits();
  const result = ffmpeg ? await runFfmpegSelfTest({ ffmpegPath: ffmpeg.path, level }) : null;
  const maxRenderSeconds = Number(env.STUDIO_RENDER_MAX_SECONDS) > 0 ? Number(env.STUDIO_RENDER_MAX_SECONDS) : 900;
  return { at: new Date().toISOString(), level, ffmpeg: ffmpeg && { source: ffmpeg.source, version: ffmpeg.version }, limits, result, verdict: verdict({ ffmpeg, limits, result, maxRenderSeconds }) };
}
