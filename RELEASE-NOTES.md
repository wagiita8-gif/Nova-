# NOVA v0.7.6 — Android foreground wake-phrase assistant

- Replaced the foreground-only Activity microphone loop with a dedicated Android microphone foreground service.
- The user starts the service from the visible app; an ongoing notification shows microphone-session status and provides a Stop action.
- Added wake-phrase detection for “Hey NOVA”, “Okay NOVA”, “OK NOVA”, and “NOVA” using the device's configured Android SpeechRecognizer provider. The next utterance is sent to the authenticated NOVA `/api/chat`; Android TextToSpeech speaks the reply, then wake-phrase listening resumes.
- Added microphone foreground-service permissions/type and a bounded partial wake lock for screen-off operation. The service is no longer stopped merely because the Activity pauses or is destroyed.
- “Stop listening” / “stop NOVA” and the notification Stop action terminate the session.
- Android Companion version 0.4.0. Backend/database schema and environment variables are unchanged.
- Important: this is not an offline DSP hotword engine or system-level always-on assistant. Phrase detection uses the configured speech-recognition service and may require network/data; the user must explicitly start the microphone service while the app is visible. OEM battery policies and Android speech-provider behavior require physical-device validation.
- Android APK compilation and device testing remain outstanding because no Android SDK/Gradle toolchain is available in this environment.

# NOVA v0.7.5 — Voice Assistant foundation

- Android Companion now supports a hands-free, turn-based voice session while the app remains visibly open in the foreground.
- Uses Android SpeechRecognizer for each user turn, sends recognized text to the authenticated NOVA `/api/chat` endpoint, speaks replies using Android TextToSpeech, then automatically resumes listening.
- Added explicit Start hands-free / Stop listening controls and voice commands “stop listening” / “stop NOVA”.
- Listening stops when the app leaves the foreground. This release does not include an always-on wake phrase, background microphone service, lock-screen operation, or barge-in interruption.
- Android app version: 0.3.0. No backend schema or environment-variable changes.
- Android build/device validation remains outstanding because the Android Gradle toolchain is unavailable in this environment.

# NOVA v0.6 (Phase 1): Studio

See STUDIO.md (what works, what is provider-dependent, what is not built, environment, database, self-test) and NOVA-v0.6-REVISED-SCOPE.md.
New Studio tab: series, characters with a consistent look, relationships, episodes and AI story help; designed graphics in platform sizes; optional free AI images (Cloudflare); a media library with provenance, licences and approval; library images in the per-platform composer; honest production labels; feature flags with Free on and paid tiers off; an FFmpeg self-test to run on Render. No paid API, no payment or ad code. A basic image-to-video composer is now included: select approved images, render a vertical MP4 and optionally add original synthesized NOVA music. Full narration, animation and advanced scene editing remain future work; AI-generated video footage is not available.

---

# NOVA v0.5: multi-platform composer (Phase 1)

See COMPOSER.md (usage, API, tests) and COMPOSER-AUDIT-AND-DESIGN.md (audit and design).
New Compose tab: same or different content per platform, an independent image and schedule for each, exact date and time, save-for-review or schedule. Queue cards can be edited. Instagram images keep their shape when allowed. Instagram status-check errors are retryable. No new environment variables; video/Reels are not included yet.

---

# NOVA v0.4

See AUDIT.md (findings, platform research, roadmap) and DEPLOY-RENDER.md (steps and environment changes).

Highlights: retry limit and reject-cancels-job fixes; idea generator can no longer publish raw model text; fail-closed API auth with throttling; uncertain Facebook outcomes go to review instead of retrying; hardened Comment Manager; **Comment autopilot** (off by default, draft-first, risk rules, caps, pause-aware); daily AI-image cap and Copy image prompt button; atomic activity log; import fixes; unit tests and CI.

Required change: set NOVA_API_KEY (32+ characters) on the backend.

---

# NOVA local build — release notes

This ZIP was assembled locally from the newer one-day-scheduler source archive and additional offline code changes. No GitHub repository was modified.

## Added
- PostgreSQL-backed conversations and message history.
- Persistent NOVA chat threads.
- Configurable Gemini, OpenAI and Anthropic API providers.
- ChatGPT-style `mapping` JSON import support plus generic message-array import.
- Conversation search/list, export and deletion endpoints.
- Unified inbox UI foundation.
- WhatsApp Business Cloud API webhook ingestion and outbound text messaging path.
- Webhook signature verification using `META_APP_SECRET`.
- Production API-key authentication and CORS allow-listing.
- Small explicit chat tools for publishing pause/resume, queue/platform queries and post generation.
- More careful scheduler state handling and a `needs_review` state for uncertain in-flight publishes.
- Safer queue mutation using PostgreSQL row locking.

## Checks run
- All backend `.js` files passed `node --check`.
- 65 Node unit tests passed; 8 database-backed tests were skipped because no `DATABASE_URL` was available.
- Dashboard production build was not run: the dashboard has no package lock and dependencies were not available in the offline build environment.
- No live Neon database, Render deployment, Meta webhook or real social account credentials were available for end-to-end tests.

## Not complete
See `README.md` for unsupported and credential-gated features. This is a consolidated development build, not a claim that every part of NOVA's long-term vision is production-ready.


## Instagram publishing update
- Implemented single-image Instagram Feed publishing using the linked Instagram professional account and the existing Facebook Page token (`FB_PAGE_TOKEN`).
- Added a read-only Instagram connection check that confirms the configured Instagram ID matches the account linked to `FB_PAGE_ID`.
- Added expiring HMAC-signed public media URLs so Meta can fetch media without exposing NOVA's API key or opening the media API.
- Added JPEG conversion and square 1080×1080 delivery for Instagram. The original stored media remains unchanged for Facebook.
- Added safe scheduling behavior: Instagram posts without an image remain pending for manual image attachment and approval; a failed image-generation attempt cannot silently auto-publish a text-only post.
- Added the `sharp` image-processing dependency.
- Added Instagram comment sync for recent media, stored comment threads, and manual public replies.
- Added signed Instagram webhook endpoint for live comment and DM events, plus webhook verification token handling.
- Added Instagram inbox sync, message storage, and manual DM replies through the linked Page token.
- Added Instagram comments to the Comments tab and Instagram conversations/replies to the unified Inbox.
- Requires `META_APP_SECRET` and `META_WEBHOOK_VERIFY_TOKEN` for live webhook intake, Meta webhook subscriptions (`comments`, `messages`), and Meta-approved permissions/access.
- Not included: Instagram Reels, Stories, carousels, or automatic DM/comment replies.

## Working build follow-up — 2026-12-27
- Added manager data-layer injection and focused owner-isolation/validation tests.
- Rejected invalid task status and project ID filters explicitly.
- Focused validation: 40 tests passed; JS syntax and dashboard JSX parse passed. Full suite and Android build remain unverified because required packages/toolchain were unavailable in the build environment.


## v0.7.2 integration follow-up

- Separated scene-document storage into `nova_scene_projects`; personal-manager projects remain in `nova_projects`.
- Added a guarded migration that preserves legacy scene documents before the manager schema is initialized.
- Combined the scene-based AI builder and character director under one Animation Studio workspace, with clear workflow tabs.
- Improved tap-to-talk: live interim transcript, stop-listening control, clearer microphone permission errors, and spoken replies can be stopped. Voice remains browser-dependent; it is not a background wake-word service.
- NOVA chat can build a Nairobi-time daily work plan from saved tasks, accepts more natural task/project creation phrases, and can create a saved editable animation plan from an explicit prompt.
- Added regression tests for table separation and legacy scene-project migration.


## NOVA v0.7.3 — audio-driven character lip movement
- Character voice PCM is analyzed into a 30 Hz loudness envelope. The speaking character's mouth opens and closes according to its actual generated audio during MP4 rendering.
- Dialogue captions remain tied to the speaking event, have a readable dark backing, and wrap when lines are long.
- The live preview uses an approximate mouth-motion guide; the exported MP4 uses the actual generated voice waveform.
- Limitation: this is waveform/energy-driven lip movement, not phoneme- or viseme-accurate lip-sync. Word-level caption highlighting is not implemented.
- Focused lip-sync and film tests: 16 passed.


## NOVA v0.7.4 — distinct character voice identities
- Added a Character voices panel in Animation Studio. Each cast member can be assigned their own supported Gemini prebuilt voice; a voice already assigned to another character is unavailable in the other character's selector.
- Voice assignments are stored on the film's cast entries and persist when the editable film is saved and reopened.
- AI-directed films now receive deterministic distinct defaults when the model omits voices or accidentally repeats one. Older saved films are upgraded in memory on load and receive assignments when saved.
- MP4 export generates each dialogue event using the speaking character's own voice selection, stores/retrieves that audio separately, and retains speaker-specific waveform lip movement.
- Added regression coverage for unique assignments, AI-director defaults, duplicate rejection, and per-speaker TTS calls during export.
- Limitation: voices are selected from Gemini's supported prebuilt voice inventory. This is not voice cloning; preview audition before export is not yet available.
