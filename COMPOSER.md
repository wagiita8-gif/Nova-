# NOVA multi-platform composer (text, images and video)

Built on `NOVA-v0_4-Instagram-comments-DMs.zip`. Design and audit: `COMPOSER-AUDIT-AND-DESIGN.md`.
No new environment variables. `FB_PAGE_TOKEN` and every existing variable are untouched.

## How it works

A composer submission creates **one queue item per selected platform** (a "variant"). All variants from one submission share a `groupId`. Each variant has its own caption, hashtags, image or video, schedule, approval state and publishing job, so platforms are fully independent:

- Instagram: Reel with caption A, exactly 20:00 tomorrow. Facebook: a different video or image with caption B, 07:30 the day after. Or the same text and media on both. Rejecting, editing or failing one never touches the other.
- Existing items, the AI idea generator, chat posting, adapters and the scheduler keep working unchanged.

## Schedule modes (per platform)

- `{"mode":"slot"}`: next free slot from the platform's recurring schedule (as before). Approving needs that schedule to be enabled; otherwise the composer says so up front.
- `{"mode":"at","localAt":"2026-12-20T18:30"}`: an exact time, read in the schedule timezone (`GET /api/composer/rules` returns it). Or `{"mode":"at","at":"2026-12-20T15:30:00Z"}` with an explicit zone. Must be 2 minutes to 365 days ahead. An exact time does not require the recurring schedule to be enabled.
- `approve: true` approves and schedules. `approve: false` saves the variant in the queue for review; nothing is scheduled.

## API (all behind the existing API key)

| Route | Purpose |
|---|---|
| `GET /api/composer/rules` | Connected platforms, limits, timezone, and supported video formats |
| `POST /api/composer/posts` | Create variants. Body `{ title?, targets:[{ platform, caption, hashtags, approve, schedule, media }] }`. `media` is an image `{upload:{mimeType,data(base64),altText?}}`, video `{videoUploadId}`, library image `{assetId}`, or `{sameAs:<index of another target>}`. Up to 4 targets, one per platform; request body up to 30 MB |
| `PATCH /api/queue/:id` | Edit `caption`, `hashtags`, `title`, `schedule` of one post that has not started publishing |
| `DELETE /api/queue/:id/media` | Remove a post's media (refused for an approved Instagram post) |

Existing routes (`/api/queue/:id/media`, approve, reject, retry, ideas/generate) are unchanged.

## Rules enforced before anything is created

Instagram: image or video required, caption plus hashtags at most 2200 characters, at most 30 hashtags. Facebook: text with optional image or video; NOVA caps captions at 5000 characters (its own cap, not a Facebook limit). Images: PNG, JPEG or WebP, up to 8 MB, content must match the declared type. Videos: MP4 or MOV, up to 50 MB, with an ISO-BMFF `ftyp` signature. Validation is all-or-nothing: if any platform has a problem, nothing is created and the response lists the problems per platform. If saving fails midway, what was created is rolled back (items are marked rejected and their images deleted).

## Other changes in this version

- Instagram image copy keeps the original shape when it is within Instagram's accepted 4:5 to 1.91:1 range; it pads only when needed (it used to force a padded square).
- Instagram adapter: a failed processing-status check is now retryable instead of "uncertain / needs review" (nothing had been published yet); more than 30 hashtags is refused with a clear message.
- Scheduler: `approveAndSchedule` honours an exact time; new `getJobsForItem`.
- Dashboard: **Compose** tab (platform choice, same or different content, per-platform schedule and approval, live limits) and an **Edit** control on queue cards.

## Not included yet

Carousels, Stories, TikTok and YouTube. These formats are not offered in Compose yet.

## Files

New: `core/src/composer.js`, `core/src/platform-rules.js`, `core/src/media-validation.js`, `core/src/video-validation.js`, `dashboard/src/Composer.jsx`, `dashboard/src/composerLogic.js`, tests (`core/test/composer.test.js`, `platform-rules.test.js`, `media-validation.test.js`, `integration/composer.integration.test.js`, `dashboard/src/composerLogic.test.js`).
Modified: `core/src/index.js` (routes and raw video upload parser), `core/src/auth.js` (signed public video route exemption), `core/src/media.js`, `core/src/composer.js`, `core/src/platform-rules.js`, `core/src/platforms/facebook.js`, `core/src/platforms/instagram.js`, `core/src/schedule-logic.js`, `dashboard/src/App.jsx`, `dashboard/src/styles.css`, `.github/workflows/ci.yml`, docs.
Untouched: Instagram engagement, comment manager and autopilot, brain, conversations, existing scheduler behavior.

## What was and was not tested

- 48 targeted unit tests passed across composer, platform rules, media validation, video validation, auth and dashboard composer logic.
- Syntax checks passed for all backend source and test JavaScript files.
- TypeScript's JSX transpiler reported no diagnostics for `Composer.jsx`, `composerLogic.js` and `App.jsx`.
- The uploaded Fruit Drama MP4 passed the new MP4 container-signature validation; inspection showed H.264 video, AAC audio, 540×960 and 70 seconds.
- Not tested here: the real Neon SQL writes, a full Vite production build, Render request limits, or live Facebook/Instagram publishing. Those require the deployed environment and connected Meta accounts. Do not treat the API adapters as live-verified until a review-only post succeeds on each platform.

## Checking it after deployment

1. Open **Compose**. Both platforms should show as connected if their settings are in place.
2. Create an Instagram post (with image) saved for review and a Facebook post saved for review. Both appear in the queue, each with its own text and the same group tag.
3. Edit one caption from the queue card; the other is unchanged.
4. Create a post with an exact time a few minutes ahead for Facebook only, and watch the log for the publish event.


## Video support (current implementation)

- Compose accepts MP4 and MOV files up to 50 MB and previews them before submission.
- Video bytes are stored in dedicated Neon tables; unused uploads expire after 24 hours. Storage is capped at 250 MB total to protect the existing database. No new storage provider or environment variable is required.
- Facebook publishes through the Page Videos edge using a Page access token. Instagram publishes video as a Reel using a signed HTTPS video URL, then waits for Meta's processing status before calling `media_publish`.
- Video upload is a separate raw-body request (not base64 JSON), so the ordinary composer JSON size limit is unchanged.
- This is a first bounded implementation for typical short clips. Larger files and chunked/resumable uploads are not included; the 50 MB per-file and 250 MB total-storage caps are intentional for the current Render/Neon setup.
- Facebook video publishing requires a Page access token with the Page content permissions. Instagram Reel publishing additionally requires the linked professional account and a public HTTPS `NOVA_PUBLIC_URL`. Test with a review-only post first.
