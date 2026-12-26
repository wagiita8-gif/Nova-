# NOVA technical audit (v0.4)

Scope: the `Nova--main_1.zip` snapshot (GitHub `wagiita8-gif/Nova-`, `main`), including the Facebook Comment Manager and the Instagram engagement update.
Method: every file was read before anything was changed. Changes are targeted patches; nothing was regenerated or removed.

## 1. Architecture

| Part | What it is |
|---|---|
| `core/` (Render web service "Nova-") | Node 20+/Express API. Neon Postgres via `pg`. Single `index.js` with all routes. |
| `core/src/scheduler.js` | 60-second tick: prepares tomorrow's content, publishes due jobs (`nova_publish_jobs`), per-platform slots. |
| `core/src/platforms/` | Facebook Page publishing and single-image Instagram Feed publishing are implemented; TikTok and YouTube remain stubs. |
| `core/src/facebook-comments.js` | Comment Manager: backfill, 5-minute recent sync, threads, replies, AI drafts. |
| `core/src/brain.js` | AI providers (Gemini, OpenAI, Anthropic), idea generation, optional Gemini image generation. |
| `core/src/media.js` | Images stored in Postgres, one per queue item, signature-checked (PNG/JPEG/WebP). |
| `core/src/conversations.js`, `connectors/whatsapp*.js`, `instagram-engagement.js` | Conversation store, imports, WhatsApp webhook/manual send, Instagram comment sync/replies, Instagram webhook intake, and Instagram inbox/manual send. |
| `dashboard/` (Render static site "NOVA --1") | React/Vite. API key kept in `sessionStorage`. Tabs: queue, schedule, chat, conversations, comments, log. |

Storage: queue items, state, schedule settings and the activity log are JSON in the `kv` table; jobs, slots, media, conversations and comments have real tables.

## 2. What works (evidence)

Confirmed by you in production: Facebook text and image publishing (4 posts, `ok: true`), Comment Manager sync, thread view and AI draft reply.
Confirmed by reading the code: API-key auth (required in production), WhatsApp and Instagram webhook signature checks, Page-token resolution, row-locked queue edits, retry confirmation endpoint (`verifiedNotPublished`), timezone-aware scheduling, image signature validation, comment upserts are idempotent.

## 3. Incomplete / not real yet

TikTok and YouTube publishing; Instagram Reels, Stories and carousels; WhatsApp auto-reply (inbound is stored, replies are manual); agent planning, memory management, tool use, research, background goals (see section 7); Facebook personal-profile posting (Meta removed this from the API in 2018: only Pages, groups and business surfaces are supported).

## 4. Bugs and security findings

Fixed in this release (each has a test; "CI" = runs on GitHub, needs Postgres):

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | Idea generator fell back to publishing raw model text (e.g. `{"title`, or "I couldn't generate a response.") as the caption, and auto-approve would have posted it on the public Page. | Strict validation, one retry, then fail loudly. Nothing is queued. Unit-tested. |
| 2 | High | A failing post retried every 15 minutes forever: the scheduler query never selected `attempts`, so the 3-try limit was never reached. | Query fixed; `retryDecision`. Unit-tested + CI. |
| 3 | High | Rejecting an already-scheduled post did not cancel its job, so it could still publish. | `rejectItem` cancels jobs; the publisher also re-checks status before posting. CI. |
| 4 | High | API open if `NODE_ENV` is not `production` and no key is set; body parsing (12 MB) happened before authentication; no brute-force throttle. | Auth gate runs first, fails closed (`NOVA_ALLOW_NO_AUTH=true` is the explicit dev escape), failures throttled per IP. Unit-tested. |
| 5 | Med | Facebook outcomes that may have posted (HTTP 5xx, Meta codes 1 and 2) were treated as retryable, which could create duplicates. | Classified "uncertain" and sent to `needs_review`, never auto-retried. Same for comment replies. Unit-tested. |
| 6 | Med | Comment Manager made one Graph call per comment even with zero replies; overlapping syncs; re-read 200 posts every 5 minutes. | Skip when `comment_count` is 0; one sync at a time; old posts revisited 15 per cycle, oldest first. |
| 7 | Med | Public comment text went into AI prompts as plain text (prompt injection); `REVIEW_REQUIRED` matched only exactly; the Page token was sent to whatever URL a paging link named. | Fenced as untrusted data, tolerant match, token only to `graph.facebook.com`. |
| 8 | Med | Approving an already-posted item reset its status; approvals ignored the planned slot and stacked on one minute; a pause burned a retry attempt; autonomous generation retried without limit. | `approveAndSchedule` rewritten around a tested `pickSlot`/`computeItemStatus`; attempt capped at 5 per slot. CI. |
| 9 | Med | Activity log lost events under concurrency (read-modify-write of one blob). | Single atomic SQL append, newest 1000 kept. CI. |
| 10 | Med | Imports labelled system/tool messages as "user", mixed abandoned ChatGPT branches, and re-importing duplicated whole conversations. | Active branch only, system/tool dropped, stable external ids. CI. |
| 11 | Low | Gemini key sent in the URL query string; no request timeouts. | Sent in `x-goog-api-key` header; timeouts added. Unit-tested. |
| 12 | Low | Images of items trimmed from the 500-item queue stayed in the database forever. | Hourly cleanup (older than 1 day). CI. |
| 13 | Low | CI never ran the tests. | `npm test` in CI; separate Postgres job for the database tests. |

Still open (not fixed, by design or for lack of verification):
- Queue/state/schedule settings remain JSON in `kv` (row-locked, fine at this scale). Migrate when multi-user.
- Single owner, single API key, no sessions or roles. Fine for one owner; not for a team.
- Facebook token lifetime depends on how `FB_PAGE_TOKEN` was created. Use the token check endpoint (`POST /api/platforms/facebook/check`) after any change.
- No encryption of message content beyond what Neon provides; commenter names/ids are stored (`raw` JSON) with no retention policy yet.
- `unzip.yml` can push to `main` when a `.zip` is committed. Delete it once you no longer upload zips.
- Meta app is Live: review Meta's data-deletion and privacy requirements for stored commenter data.
- Default model names in `.env.example` (e.g. `gemini-2.0-flash`) were not verified as current. Check them.

## 5. Platform investigation (sources: current vendor docs, checked for this audit)

| Platform | Publishing | Comments / inbox | Main blocker | Effort |
|---|---|---|---|---|
| Facebook Page | Working | Working (comments); Messenger not built | Page token lifetime; Meta app review for anything beyond your own Page | done / medium for Messenger |
| Instagram | Implemented single-image Feed publishing through Facebook Login with the linked Page token; checks Page-to-Instagram account mapping, creates a media container, waits for readiness, then publishes. | Live publishing requires the connected account, correct permission access, a public HTTPS media URL, and any required Page Publishing Authorization. Recent comments/replies and inbox/manual DMs are implemented in code but still require Meta webhook setup, App Review/access eligibility and live tests. Reels/Stories/carousels remain out of scope. | Needs a real test post from the deployed ZIP. |
| TikTok | Content Posting API. Direct Post needs the `video.publish` scope and an audit; until audited, everything posts as private. Upload mode puts a draft in the creator's inbox and the human finishes it. | Comment moderation is not in the normal API (per a third-party tool's docs; verify) | The audit expects a product for a wide audience, not a private tool. Upload-to-drafts is the realistic route. | High; drafts-only: medium |
| YouTube | Data API `videos.insert` with OAuth. Default allocation is 100 uploads per day and 10,000 units for other calls; comment insert costs 50 units. More quota needs an audit. | Comment read/reply possible | Needs a video file (NOVA can now assemble basic image-based MP4s; social video publishing is not yet integrated), OAuth consent screen | Medium |
| WhatsApp | Cloud API webhook + send are implemented. Free-form replies are allowed only within 24 hours of the contact's last message (templates otherwise). | Inbox storage works | Needs a Business account and number, Meta verification. Not tested live. | Low-medium to enable |

None of these is shown as connected in the dashboard unless its adapter reports `enabled()`.

## 6. AI image workflow

- ChatGPT cannot be driven "like a human" by NOVA. OpenAI's Terms of Use prohibit automatically or programmatically extracting output, and a ChatGPT subscription does not include API access (the API is billed separately). A bot controlling the ChatGPT site would also be fragile and risk your account, and Render has no screen.
- Zero-cost path, available now: each generated post carries an `imagePrompt`. Use the new **Copy image prompt** button, create the image yourself in ChatGPT (your own allowance, one per day if you like), and attach it with the existing upload.
- Optional automatic path: `GEMINI_IMAGE_ENABLED=true`. This may be billed by Google (check your plan first). It is capped at `GEMINI_IMAGE_DAILY_LIMIT` (default 1) per day; a used slot stays used even if generation fails, so errors cannot loop into costs. Off by default.
- Free alternatives for later: a licensed stock API, or branded cards rendered by NOVA itself.

## 7. NOVA today versus the Mika-inspired vision

Mika (the open-source Android agent `wangzan101/Mika`, from its public docs; not run by me) works by driving apps through the Android accessibility service on a hidden screen, with editable persistent memory, reusable task templates, MCP servers/plugins, many LLM providers, and an "ask before spending money" mode. A different project also called Mika (`senara-solutions`) is a conversation-first assistant with persistent memory, scheduled tasks, skills and a heartbeat loop. I assumed you meant the Android one.

| Capability | NOVA now | Gap |
|---|---|---|
| Understand instructions, chat | Chat with history; a few fixed commands | Tool-calling planner |
| Plan and run multi-step goals | None | Agent loop with plan, step log, verification |
| Memory (searchable, correctable) | Conversation history only | Editable memory store with search and delete |
| Tools | Facebook posting/comments, WhatsApp send | Tool registry; web research; files; code sandbox |
| Background work | 60 s scheduler + 5 min comment sync (only while the service is awake) | Durable job queue; wake-up strategy |
| Safety | Pause switch, approval queue, comment autopilot with policy | Same pattern for every new tool |
| Phone control | None | Android app with accessibility service (a separate project) |

Render free instances sleep after idle time, and timers do not run while asleep. Options: a paid always-on instance (cost not checked here), or a free external uptime pinger calling `/health` at least every 10 minutes. Neither guarantees continuous operation.

## 8. Roadmap

1. **Now (this release):** fixes above; comment autopilot (off by default); Instagram single-image publishing, comments/replies, inbox/manual DMs; image quota and prompt button; tests and CI.
2. **Next:** try Draft mode for a week; connect the dashboard to the Facebook token check; WhatsApp live test if you have a Business number.
3. **Then:** tool registry + agent loop for NOVA chat (read-only tools first: queue, comments, history search; write tools behind confirmation); editable memory table.
4. **Then:** Instagram publishing; TikTok upload-to-drafts.
5. **Later:** background goals with a durable job table and step log; web research tool; Android companion app.

## 9. Verification statement

Run here: syntax check of every backend file; 65 unit tests pass (8 database-backed tests skipped without `DATABASE_URL`) (time zones, slot picking, status logic, retry limit, auth gate, idea validation, repetition detection, Facebook error classification, importers, comment policy, idea generation against a stubbed Gemini); the dashboard bundles with esbuild.
Not run here (no Postgres, Express or Meta/Google access in this environment): all SQL (migrations of new queries, scheduler, autopilot, log, quota, import), the real Express server, `vite build`, live Facebook/WhatsApp calls. 8 database tests were written and run in CI (`integration` job) against a temporary Postgres; they were never executed by me. Treat the SQL-heavy changes as untested until that CI job is green and you have tried them on the live site.


## Instagram publishing implementation (v0.4 update)
The ZIP now implements image-only Instagram Feed publishing using the linked Page token. A signed public media endpoint is exempted from the general API-key gate only so Meta can fetch an image; every request must carry a valid HMAC signature with a short expiry. The image is converted to a 1080×1080 JPEG copy via `sharp`; the original media bytes remain in Postgres for Facebook. The dashboard has a read-only Instagram account check. A real Meta publish has not been executed from this offline code environment.
