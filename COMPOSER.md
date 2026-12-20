# NOVA multi-platform composer (Phase 1: text and images)

Built on `NOVA-v0_4-Instagram-comments-DMs.zip`. Design and audit: `COMPOSER-AUDIT-AND-DESIGN.md`.
No new environment variables. `FB_PAGE_TOKEN` and every existing variable are untouched.

## How it works

A composer submission creates **one queue item per selected platform** (a "variant"). All variants from one submission share a `groupId`. Each variant has its own caption, hashtags, image, schedule, approval state and publishing job, so platforms are fully independent:

- Instagram: image with caption A, exactly 20:00 tomorrow. Facebook: a different image with caption B, 07:30 the day after. Or the same text and the same image on both. Rejecting, editing or failing one never touches the other.
- Existing items, the AI idea generator, chat posting, adapters and the scheduler keep working unchanged.

## Schedule modes (per platform)

- `{"mode":"slot"}`: next free slot from the platform's recurring schedule (as before). Approving needs that schedule to be enabled; otherwise the composer says so up front.
- `{"mode":"at","localAt":"2026-12-20T18:30"}`: an exact time, read in the schedule timezone (`GET /api/composer/rules` returns it). Or `{"mode":"at","at":"2026-12-20T15:30:00Z"}` with an explicit zone. Must be 2 minutes to 365 days ahead. An exact time does not require the recurring schedule to be enabled.
- `approve: true` approves and schedules. `approve: false` saves the variant in the queue for review; nothing is scheduled.

## API (all behind the existing API key)

| Route | Purpose |
|---|---|
| `GET /api/composer/rules` | Connected platforms, limits, timezone, and `video.supported: false` |
| `POST /api/composer/posts` | Create variants. Body `{ title?, targets:[{ platform, caption, hashtags, approve, schedule, media }] }`. `media` is `{upload:{mimeType,data(base64),altText?}}`, or `{sameAs:<index of another target>}`. Up to 4 targets, one per platform; request body up to 30 MB |
| `PATCH /api/queue/:id` | Edit `caption`, `hashtags`, `title`, `schedule` of one post that has not started publishing |
| `DELETE /api/queue/:id/media` | Remove a post's image (refused for an approved Instagram post) |

Existing routes (`/api/queue/:id/media`, approve, reject, retry, ideas/generate) are unchanged.

## Rules enforced before anything is created

Instagram: image required, caption plus hashtags at most 2200 characters, at most 30 hashtags. Facebook: text with an optional image; NOVA caps captions at 5000 characters (its own cap, not a Facebook limit). Images: PNG, JPEG or WebP, up to 8 MB, content must match the declared type. Validation is all-or-nothing: if any platform has a problem, nothing is created and the response lists the problems per platform. If saving fails midway, what was created is rolled back (items are marked rejected and their images deleted).

## Other changes in this version

- Instagram image copy keeps the original shape when it is within Instagram's accepted 4:5 to 1.91:1 range; it pads only when needed (it used to force a padded square).
- Instagram adapter: a failed processing-status check is now retryable instead of "uncertain / needs review" (nothing had been published yet); more than 30 hashtags is refused with a clear message.
- Scheduler: `approveAndSchedule` honours an exact time; new `getJobsForItem`.
- Dashboard: **Compose** tab (platform choice, same or different content, per-platform schedule and approval, live limits) and an **Edit** control on queue cards.

## Not included yet

Video and Reels (needs a large-file path and asynchronous publishing; see the design document), carousels, Stories, TikTok, YouTube. The composer says "not supported yet" instead of pretending.

## Files

New: `core/src/composer.js`, `core/src/platform-rules.js`, `core/src/media-validation.js`, `dashboard/src/Composer.jsx`, `dashboard/src/composerLogic.js`, tests (`core/test/composer.test.js`, `platform-rules.test.js`, `media-validation.test.js`, `integration/composer.integration.test.js`, `dashboard/src/composerLogic.test.js`).
Modified: `core/src/index.js` (routes and a 30 MB parser for the composer route only), `core/src/scheduler.js`, `core/src/media.js`, `core/src/platforms/instagram.js`, `core/src/schedule-logic.js`, `dashboard/src/App.jsx`, `dashboard/src/styles.css`, `.github/workflows/ci.yml`, docs.
Untouched: Facebook adapter, Instagram engagement, comment manager and autopilot, auth, brain, conversations.

## What was and was not tested

Run: syntax check of every backend file; all backend unit tests (including 13 composer tests against in-memory fakes, rules, image sizing, exact-time resolution); 6 dashboard logic tests; a render smoke test of the composer and editor in 7 states with React's server renderer (21 checks); a dashboard bundle with esbuild.
Not run (no Postgres, `sharp`, Express, Vite browser or Meta access here): all SQL, the real server routes, `vite build`, the `sharp` image conversion, any click-through in a browser, and every live Facebook or Instagram call. The database tests in `core/test/integration/` were written and will run in CI; I have not executed them. Verify on the live site before relying on it.

## Checking it after deployment

1. Open **Compose**. Both platforms should show as connected if their settings are in place.
2. Create an Instagram post (with image) saved for review and a Facebook post saved for review. Both appear in the queue, each with its own text and the same group tag.
3. Edit one caption from the queue card; the other is unchanged.
4. Create a post with an exact time a few minutes ahead for Facebook only, and watch the log for the publish event.
