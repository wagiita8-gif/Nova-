> Historical Phase 1 design/audit. The video gap described below was addressed later; see `COMPOSER.md` and `VIDEO-COMPOSER-UPDATE.md` for the current bounded MP4/MOV implementation.

# NOVA multi-platform composer: audit and proposed design

Input: `NOVA-v0_4-Instagram-comments-DMs.zip` (extracted at the repository root, no top folder).
Status: the audit and design below were written before any change. Phase 1 was then implemented as designed (see `COMPOSER.md`), assuming Option A, images before video, and both "approve and schedule" and "save for review" offered per platform. GitHub and Render were not touched.

## 1. Baseline (what I ran)

- Syntax check of every `core/src` file: pass.
- `node --test`: 73 tests, 65 pass, 0 fail, 8 skipped (database tests that need Postgres; they run in CI only).
- Not run, and why: the real server, `vite build`, anything using `sharp` (no packages can be installed here), and every live Meta call. I cannot confirm any Instagram or Facebook behaviour by testing.
- Untested by anyone in the test suite: `platforms/instagram.js`, `instagram-engagement.js`, the `/media/public/:itemId` route, the `sharp` conversion.

## 2. How the attached version works today

| Area | Reality (from reading the code) |
|---|---|
| Queue item | One JSON record in `kv`: a single `title`, `caption`, `hashtags[]`, a `platforms[]` list and at most one `media`. Every platform in `platforms[]` publishes the **same** text and the **same** image. |
| Creating posts | Only two ways: the AI "New idea" box (`POST /api/ideas/generate`) and the chat command. **There is no manual composer and no endpoint that edits an item.** |
| Media | Table `nova_media_assets`, primary key `item_id`, so **one image per item**. Images only (PNG, JPEG, WebP), at most 8 MB, uploaded as base64 inside JSON (12 MB body limit). No video. No delete endpoint. |
| Jobs | `nova_publish_jobs`, unique on `(item_id, platform)`, each with its own `scheduled_at`, `status`, `attempts`. So **independent timing per platform already exists at job level.** |
| Scheduling | Only recurring slots from the platform schedule settings. `approveAndSchedule` refuses a platform whose schedule is disabled ("No active schedule configured"). There is **no way to say "post at 17:30 tomorrow"**. |
| Approval | Per item. Auto-approve schedules, never posts instantly. New code correctly refuses to auto-approve Instagram items without an image. |
| Facebook adapter | Text and one image to a Page. Unchanged in this ZIP. Uses `FB_PAGE_TOKEN`. |
| Instagram adapter | Feed **image** only: signed public URL, container, 6 x 2 s status polling, publish. Images are converted by `sharp` to a 1080x1080 JPEG. Reuses `FB_PAGE_TOKEN` as you required. |
| Instagram engagement | Comment sync, threads, replies, webhook ingestion (signature-checked), DM sync and DM send. Manual only, no autopilot. |

## 3. What already works and must be kept

Per-platform jobs and statuses; retry limit; uncertain-outcome handling; reject cancels jobs; signed temporary media URLs (signing is unit-tested); webhook signature checks; Facebook publishing and comment manager; the comment autopilot; the Instagram engagement code. None of these will be rewritten.

## 4. Gaps against the requirement

1. No composer: nowhere to write a post by hand.
2. One caption and one hashtag list per item, shared by all platforms. Different content per platform is impossible.
3. One image per item, images only. **Video/Reels cannot be published at all.**
4. No explicit date and time. Independent schedules work only through shared recurring slots.
5. No editing of a queued item, no media removal.
6. No per-platform validation when a post is created. An Instagram post with no image is accepted and only fails at publish time (the adapter returns a permanent failure).

## 5. Issues found in the new Instagram code (not yet fixed)

| # | Severity | Finding |
|---|---|---|
| I1 | Medium | If checking the container status fails (timeout or network), `post()` throws and the scheduler marks the job `needs_review` as "uncertain", although nothing was published yet. It should be retryable. Only `media_publish` is genuinely uncertain. |
| I2 | Medium | `sharp` forces every Instagram image into 1080x1080 with white bars (`fit: contain`). A 4:5 portrait is shrunk and padded. Better: keep the original ratio when it is inside Instagram's accepted range, pad only when outside it. |
| I3 | Medium | Instagram comment replies have no in-flight guard and no uncertain-outcome handling (the Facebook version has both), so a double tap can post twice. |
| I4 | Low | Hashtag count is not validated (Instagram allows at most 30). |
| I5 | Low | Instagram DM send does not check the 24-hour reply window locally; it relies on Meta's error. |
| I6 | Low | `saveComment` runs `create table if not exists` for every comment. The webhook verify-token comparison is not constant-time. |
| I7 | Low | The video-sized limits above are the reason images are capped at 8 MB; there is no streaming upload path. |

## 6. Proposed architecture (Option A: one variant per platform, linked by a group)

**Idea:** a composer submission creates **one queue item per selected platform**, all sharing a `groupId`. Each item then has exactly one platform, its own caption, hashtags, media, schedule, approval and job. The scheduler, adapters, media table, status logic and retry rules already work per item, so independence needs almost no new machinery. "Same content everywhere" is simply the same text copied into each variant. This is already how autonomous generation works (one item per platform slot).

Why not Option B (one item containing a `variants` object)? It would change the adapter contract (`post(item)`), the status computation, the media keying and every dashboard list, which are all working today. It is the more invasive route.

### 6.1 Data (no schema migration for phase 1)

Queue item gains optional fields: `groupId`, `source: "composer"`, `scheduleMode` (`"slot"` or `"at"`), `scheduledFor` (ISO UTC, already read by `pickSlot`), `createdBy`. `platforms` is always one entry for composer items. Existing items are unaffected. Media copies are stored under each variant's own id in the existing `nova_media_assets` (no table change).

### 6.2 New backend modules (kept separate so the other developer's work merges easily)

- `core/src/platform-rules.js` (pure): per-platform limits and checks. Instagram: 2200-character caption, at most 30 hashtags, media required, image types and size. Facebook: text allowed, optional image. Schedule must be in the future. Returns per-platform error lists.
- `core/src/composer.js`: validate everything first (all-or-nothing), create the items and media, optionally approve and schedule, and clean up if any step fails. Returns the per-platform outcome.

### 6.3 API (all under the existing API-key gate and rate limits)

- `GET /api/composer/rules`: connected platforms and their limits, so the dashboard shows real limits instead of guessing.
- `POST /api/composer/posts`: `{ targets: [{ platform, caption, hashtags[], altText?, media? , schedule: {mode:"slot"} | {mode:"at", at}, approve }] }`. `media` is either an upload (base64, same limits as today) or a reference to another target's media in the same request ("same image").
- `PATCH /api/queue/:id`: edit caption, hashtags, scheduled time of a variant that has not posted yet; moves its job if scheduled.
- `DELETE /api/queue/:id/media`.
- Unchanged and still working: `/api/queue/:id/media`, approve, reject, retry, ideas/generate, chat.

### 6.4 Scheduler change (small, isolated)

`approveAndSchedule`: if `scheduleMode === "at"` and `scheduledFor` is a valid future time, schedule exactly that moment and **skip the "platform schedule must be enabled" requirement** (the adapter must still be connected). `"slot"` mode behaves as today. The time-resolution logic goes into the pure `schedule-logic.js` so it is unit-tested.

### 6.5 Dashboard

A new **Compose** tab: choose platforms (only connected ones), "Same content" or "Customize per platform", per-platform caption/hashtags/image/schedule/approval with live limits from `/api/composer/rules`, and per-platform result messages after submit. The queue groups variants by `groupId`, each with its own status, schedule and edit control. Existing tabs are untouched. Layout stays phone-friendly.

### 6.6 Files

New: `core/src/platform-rules.js`, `core/src/composer.js`, `core/test/platform-rules.test.js`, `core/test/composer.test.js`, `core/test/integration/composer.integration.test.js`.
Modified: `core/src/index.js` (routes only), `core/src/scheduler.js` (`approveAndSchedule` explicit-time path), `core/src/schedule-logic.js` (pure helper), `core/src/media.js` (add `deleteMedia`, `copyMedia`), `dashboard/src/App.jsx`, `dashboard/src/styles.css`, `AUDIT.md`/`README.md` notes.
Not touched: `platforms/facebook.js`, `platforms/instagram.js` (except the optional fixes I1 and I2 below), `instagram-engagement.js`, `facebook-comments.js`, `comment-*.js`, `auth.js`, `brain.js`, `conversations.js`, all environment variable names (`FB_PAGE_TOKEN` stays as is).

## 7. Video and Reels (your Instagram Reel example) cannot be done by the composer alone

Verified in Meta's current docs: a Reel is a container with `media_type=REELS` and either a public `video_url` or a **resumable upload** (bytes sent to `rupload.facebook.com`, which also accepts a hosted `file_url`). Processing is asynchronous and the container is checked with `status_code` before publishing. The reference lists a 300 MB maximum and a 15-minute maximum for one video type and 100 MB / 60 s for another; the excerpt I saw mixed the types, so the exact Reels limits must be re-checked before building. Containers expire after 24 hours.

What that means for NOVA:
1. **Storage.** Videos are far larger than the 8 MB image limit. Base64-in-JSON uploads will not work. Choices: (a) bytes in Neon, chunked, deleted after publishing (free, but only a few videos at a time; check your Neon plan's storage limit); (b) an object store such as Cloudflare R2 or Backblaze B2 (a new service, possibly needing a card: **I will not add it without your approval**); (c) you supply a public video URL that NOVA passes to Meta, nothing stored (free and simplest).
2. **Publishing becomes a multi-step job.** Create container, wait for processing (minutes), then publish. The current adapter polls for 10 seconds; video needs a state saved on the job and checked on later scheduler ticks, with the same duplicate-protection rules as today.
3. **Facebook video** is another endpoint (I believe `/{page-id}/videos`, or the Reels endpoint). I have not verified it yet.

**Proposal:** ship Phase 1 (everything above, images and text) first, tested. Then Phase 2 video, starting with option (c) "video by public URL", which needs no storage or new service.

## 8. Phases and test plan

- **Phase 1: composer for text and images.** Platform rules, composer API, edit endpoints, explicit-time scheduling, dashboard Compose tab and grouped queue, plus fixes I1, I2, I4. Tests I will run: unit tests for rules, schedule resolution and composer validation; database integration tests (written for CI, not run here); dashboard compile check. I will state exactly what ran.
- **Phase 2: Reels and Facebook video** by URL, async job state, then optional storage.
- **Phase 3:** Instagram comment hardening (I3), carousel and Stories if wanted.

## 9. Decisions I need from you

1. Do you approve **Option A** (one variant per platform, grouped by `groupId`)?
2. Phase 1 images only first, then video? Or do you need Reels before anything else?
3. For video: public URL first (my recommendation), Neon storage, or an object-store account (cost and signup are yours to approve)?
4. Composer posts: should "Approve" be the default when you submit, or should they wait in the queue for approval?

## 10. Notes for comparing with the other developer

Differences that will matter: variant-per-platform items (mine) versus nested variants; whether explicit times bypass the platform schedule setting; where media for "same image on both" is stored (copy per variant in mine); and whether Reels are included now. I keep my logic in two new modules and touch `index.js` and `scheduler.js` minimally so the changes can be diffed and merged.
