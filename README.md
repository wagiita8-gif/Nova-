# Nova

An AI-assisted content scheduler that generates ideas, manages approval, queues posts for supported connected platforms, and records its actions. Comment replies and several platform integrations remain future work.

## Structure
- `core/` Node backend: brain (Gemini), approval queue, activity log, platform adapters, kill switch
- `dashboard/` React control room: chat, approval queue, activity log, pause button
- `apk/` Android app (later): overlay mouse + screen vision + Accessibility Service

## Run the core
```
cd core
cp .env.example .env     # add DATABASE_URL (Neon), GEMINI_API_KEY, GEMINI_MODEL
npm install
npm start                # http://localhost:3001
```

## Run the dashboard
```
cd dashboard
npm install
npm run dev
```
Set `VITE_API` if the core is not on localhost:3001.

## Status
- Working in the original release: idea generation, approval queue, auto-approve switch, kill switch, activity log, chat.
- Added in this update: independent platform schedules, one-day-ahead content preparation, auto-approval-to-schedule flow, AI time recommendations (estimates), durable PostgreSQL publishing jobs, retry/recovery logic and a dashboard Schedule tab.
- Platform adapters remain separate. TikTok, Instagram and YouTube are still stubs; Facebook uses the Page API only. Personal-profile publishing and Android mouse/screen-vision execution are not implemented.

## Rules
1. We do it once and do it right.
2. Every action goes in the log.
3. The kill switch always works.

## Deploy (Neon + Render)
1. Neon: create a project, copy the connection string.
2. Render: New > Web Service > this repo. Root directory `core`, build command `npm install`, start command `npm start`.
3. Render environment variables: `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `DASHBOARD_ORIGIN` set to the exact dashboard URL. Keep `NODE_ENV=production` on the deployed backend.
4. Dashboard: set `VITE_API` to your Render URL.

Note: Render has no screen, so the visible-mouse part cannot run there. It runs in the APK on the phone; Render holds the brain, queue and log.

## Facebook adapter
Set `FB_DESTINATION=page`, `FB_PAGE_ID` and `FB_PAGE_TOKEN` only if the intended destination is a Facebook Page. This does not publish to a personal profile. Facebook Page publishing is deliberately opt-in to avoid sending posts to the wrong destination.


## Autonomous scheduling (v0.2)

- Configure each platform independently in the dashboard's Schedule tab.
- Timezone defaults to `Africa/Nairobi`.
- Select posting weekdays (1=Monday through 7=Sunday) and one or more 24-hour times (for example `09:00,18:30`).
- When a platform schedule is enabled, NOVA prepares content for the next calendar day and places it in the queue.
- With auto-approval ON, prepared content is approved and scheduled automatically. With auto-approval OFF, it waits for manual approval; approving it schedules it for the next available configured slot.
- The master Pause switch blocks publishing. Due jobs remain queued and can run after Resume.
- PostgreSQL tables `nova_schedule_slots` and `nova_publish_jobs` are created automatically. Unique constraints prevent duplicate generation slots and duplicate item/platform jobs.
- The scheduler checks every minute and catches up due jobs after a service restart. Failed publishing attempts retry up to three times, 15 minutes apart.
- This requires an always-running backend for on-time execution. Render free services can sleep; use an always-on service or an external scheduled ping/worker for dependable timing. A sleeping service cannot guarantee exact posting times.
- AI posting-time recommendations are generated as estimates only; they are not based on connected account engagement analytics.
- Platform adapters remain the execution boundary. The backend refuses to enable schedules for adapters that are not connected. The dashboard shows availability, and the scheduler skips unavailable platforms. Facebook Page publishing requires explicit `FB_DESTINATION=page`; personal-profile publishing is not implemented.

### Important Facebook limitation
The existing Facebook adapter publishes to a Facebook Page via Meta Graph API. Meta does not provide the same supported Graph API publishing endpoint for ordinary personal-profile posts. The planned Android automation adapter is not included in this scheduler release.

### Deployment
After uploading these changes to GitHub, Render should install the added `luxon` dependency during its normal `npm install`. No manual SQL is required; the scheduler creates its tables at startup. Back up the Neon database before deploying.


### CORS

In production, set `DASHBOARD_ORIGIN` to the exact deployed dashboard origin (no path, comma-separated only if you intentionally use multiple trusted origins). Requests from other browser origins are rejected.
