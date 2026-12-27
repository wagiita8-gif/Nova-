# NOVA 0.7.0: scene video studio

## What works
- Projects with title; scenes add, edit, duplicate, reorder, delete (max 12 scenes, 15 s each, 90 s total).
- Per scene: background or picture, characters, text, narration, caption, duration, transition (cut/fade/slide), optional zoom.
- Formats 9:16, 1:1, 16:9. Captions on/off, calm music or off, two narrator voices.
- AI (owner only): topic to scene plan, rewrite one scene, picture per scene, narration per scene.
- Real MP4 (H.264 + AAC) rendered by FFmpeg, with progress, failure message, preview and download.
These are animated still-picture videos. There is no AI-generated moving footage.

## Keys and cost (backend only). Check each provider's current pricing and limits.
| Feature | Needs |
|---|---|
| Plan and rewrite | Your existing chat provider (GEMINI_API_KEY + GEMINI_MODEL) |
| Narration | GEMINI_API_KEY (speech calls may be billed separately) |
| AI pictures | CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (NOVA cap: 10/day, STUDIO_AI_IMAGE_DAILY_LIMIT) |
| Building and rendering with your own pictures | Nothing |

New optional variables: NOVA_TTS_MODEL (default gemini-3.8-flash-tts), NOVA_RENDER_DAILY_LIMIT (owner, default 10; members stay at 3).

## Database
One new table, nova_narrations, created on first use. Old scene projects still open.

## Deploy on Render
1. Back up Neon (create a branch).
2. Upload to GitHub, deploy backend, check /health, then deploy dashboard.
3. If Studio > Overview does not show FFmpeg as verified, run the self-test.

## End-to-end test
Offline (real renderer and FFmpeg, in-memory database, test tone instead of a voice):
    cd core && npm install && node scripts/e2e-render.mjs
Deployed (real Neon and Render):
    cd core && NOVA_URL=https://your-backend NOVA_API_KEY=... node scripts/live-e2e.mjs
By hand: Studio > Scenes > title > add 3 scenes with captions > Render video > Videos > Watch > Download.
Then AI: enter a topic > Plan video > Make missing visuals + narration > Render.

## Tested here
165 tests pass, 17 skipped, 1 file not run (express not installed). The one old 30 s limit test was updated to 90 s.
Offline test produced a 9 s 540x960 MP4 with video and audio. Editor exercised in a browser with a mocked backend.
NOT tested: real Gemini or Cloudflare calls, real Neon, live routes, Vite build, render speed on Render.

## Known limitations
- Output is 540x960 / 720x720 / 960x540 at 12 fps, not 1080p, to fit a small Render instance.
- One render at a time. A restart interrupts it. Long videos on the free plan may be slow or hit the 15 minute timeout; start with 15-30 s.
- Videos and narration are stored in Postgres and have no delete button yet, so watch your Neon storage.
- AI drafts can be used inside your videos without approval; publishing them still needs approval.
- No direct "post this video" to social platforms yet. Download and upload it.
- Members can build and render, but not use AI features.

## v0.7.1 fixes and how to verify narration

- TTS voice is sent as `prebuiltVoiceConfig.voiceName` (also works with older TTS models set in NOVA_TTS_MODEL).
- Only mono 16-bit PCM/WAV is accepted; empty or cut-off audio is an error.
- `GEMINI_MODEL=gemini-2.0-flash` was shut down on June 1, 2026. Set a current model on Render.
- "Configured" in the dashboard means the key is present, not that a request has succeeded.

Mocked (no keys, no network): `cd core && npm test` (includes a real FFmpeg render in test/studio/pipeline.test.js).

Real APIs, NOT yet run:
1. `cd core && GEMINI_API_KEY=... node scripts/live-tts.mjs`, then play narration.wav.
2. After deploying: `NOVA_URL=... NOVA_API_KEY=... node scripts/live-e2e.mjs`, then play nova-live.mp4.
