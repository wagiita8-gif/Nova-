import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createVideos, ffmpegArgs, synthMusic } from "../../src/studio/video.js";

const approvedLibrary = {
  async getAsset(id) { return { id, status: "approved", mimeType: "image/jpeg" }; },
  async getAssetData() { return { mimeType: "image/jpeg", data: Buffer.from("image") }; },
};

function fakeDb({ count = 0 } = {}) {
  const state = { video: null };
  return {
    state,
    async query(sql, params = []) {
      if (/create table if not exists nova_videos/.test(sql)) return { rows: [], rowCount: 0 };
      if (/select count\(\*\)::int as n from nova_videos/.test(sql)) return { rows: [{ n: count }], rowCount: 1 };
      if (/insert into nova_videos/.test(sql)) {
        state.video = { id: params[0], title: params[1], seconds: params[2], status: "rendering", data: null };
        return { rows: [], rowCount: 1 };
      }
      if (/update nova_videos set status='ready'/.test(sql)) {
        state.video.status = "ready"; state.video.data = params[1];
        return { rows: [], rowCount: 1 };
      }
      if (/update nova_videos set status='failed'/.test(sql)) {
        if (state.video) state.video.status = "failed";
        return { rows: [], rowCount: 1 };
      }
      if (/select data from nova_videos/.test(sql)) return state.video?.status === "ready" ? { rows: [{ data: state.video.data }], rowCount: 1 } : { rows: [], rowCount: 0 };
      if (/select id,title,status,error,seconds,created_at from nova_videos/.test(sql)) return { rows: state.video ? [state.video] : [], rowCount: state.video ? 1 : 0 };
      return { rows: [], rowCount: 0 };
    },
  };
}

test("synthMusic returns a valid mono 16-bit PCM WAV of the requested duration", () => {
  const wav = synthMusic(2, 8000);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ");
  assert.equal(wav.readUInt32LE(24), 8000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), 2 * 8000 * 2);
  assert.equal(wav.length, 44 + 2 * 8000 * 2);
});

test("FFmpeg command creates a vertical H.264 MP4 and includes music only when requested", () => {
  const withMusic = ffmpegArgs({ list: "list.txt", music: "music.wav", seconds: 6, out: "out.mp4" });
  assert.ok(withMusic.includes("libx264"));
  assert.ok(withMusic.includes("music.wav"));
  assert.ok(withMusic.includes("720x1280") === false); // images are normalised before FFmpeg
  assert.equal(withMusic.at(-1), "out.mp4");
  const silent = ffmpegArgs({ list: "list.txt", music: null, seconds: 3, out: "silent.mp4" });
  assert.ok(!silent.includes("-c:a"));
});

test("video creation requires a verified FFmpeg self-test and approved images", async () => {
  const db = fakeDb();
  const service = createVideos({ db, library: approvedLibrary, sharp: () => ({}), resolveFfmpeg: async () => null, isVerified: async () => false });
  await assert.rejects(() => service.create({ assetIds: ["a"] }), (e) => e.statusCode === 400 && /self-test/.test(e.message));

  const unapproved = { ...approvedLibrary, async getAsset(id) { return { id, status: "draft" }; } };
  const service2 = createVideos({ db: fakeDb(), library: unapproved, sharp: () => ({}), resolveFfmpeg: async () => null, isVerified: async () => true });
  await assert.rejects(() => service2.create({ assetIds: ["a"] }), (e) => e.statusCode === 400 && /approved/.test(e.message));
});

test("video creation enforces the daily cap", async () => {
  const service = createVideos({ db: fakeDb({ count: 3 }), library: approvedLibrary, sharp: () => ({}), resolveFfmpeg: async () => null, isVerified: async () => true });
  await assert.rejects(() => service.create({ assetIds: ["a"] }), (e) => e.statusCode === 429 && /3 videos/.test(e.message));
});

test("approved images render into a retrievable MP4 using the FFmpeg executable", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nova-video-test-"));
  try {
    const fakeFfmpeg = path.join(dir, "ffmpeg");
    await fs.writeFile(fakeFfmpeg, `#!${process.execPath}\nconst fs = require('node:fs'); fs.writeFileSync(process.argv.at(-1), Buffer.from('fake-mp4'));\n`);
    await fs.chmod(fakeFfmpeg, 0o755);
    const db = fakeDb();
    const sharp = () => ({ resize() { return this; }, flatten() { return this; }, jpeg() { return this; }, async toBuffer() { return Buffer.from("jpeg"); } });
    const service = createVideos({ db, library: approvedLibrary, sharp, resolveFfmpeg: async () => ({ path: fakeFfmpeg }), isVerified: async () => true });
    const created = await service.create({ assetIds: ["a", "b"], title: "Test", music: false });
    assert.equal(created.status, "rendering");
    for (let i = 0; i < 40 && db.state.video?.status === "rendering"; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(db.state.video.status, "ready");
    const result = await service.file(created.id);
    assert.match(result.video, /^data:video\/mp4;base64,/);
    assert.equal(Buffer.from(result.video.split(",")[1], "base64").toString(), "fake-mp4");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
