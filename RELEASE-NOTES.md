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

# NOVA v0.6 — Creative Studio + Companion foundation

## Added
- Creative Studio dashboard tab.
- Persistent projects: recurring series, campaigns and one-off productions.
- Project brief: premise, tone, audience, visual identity and production notes.
- Character bible: appearance, voice, personality and relationships.
- Episode planner: synopsis, workflow status and target platform.
- API-key-protected CRUD routes under `/api/studio/projects`.
- Transaction-locked writes to the existing PostgreSQL `kv` store using key `nova_studio_projects`; no SQL migration or new environment variables.
- `companion-android/`: native Android starter with explicit notification-listener permission, local notification preview and on-demand Android TextToSpeech.

## Verification
- All backend source files passed `node --check`.
- Backend test suite: 107 tests total; 96 passed, 0 failed, 11 skipped because `DATABASE_URL` was not configured.
- Dashboard production build not run because React/Vite dependencies are not installed in this environment.
- Android APK not built because Android SDK/Gradle are not installed in this environment.
- No live Neon database, Meta account, Render service or external AI provider was accessed.

## Not yet implemented
- Verified free AI image/video-generation provider integration.
- Genuine AI moving-footage generation, voiceover generation and automated video rendering pipeline.
- Android floating overlay, wake phrase, cloud chat, voice commands, reply sending, reminders and device automation.
- The Android Companion source is not an APK and requires Android Studio to build.

No GitHub or Render changes were made.
