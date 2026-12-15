# Nova

An AI agent that comes up with content, asks for your approval, posts it, replies to comments and keeps a history of everything it did.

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

## Status (v0.1)
- Working: idea generation, approval queue, auto-approve switch, kill switch, activity log, chat
- Stubs: the four platform adapters (TikTok, Facebook, Instagram, YouTube) only return "not implemented". The mouse/screen-vision part is the next big piece and lives in the APK.

## Rules
1. We do it once and do it right.
2. Every action goes in the log.
3. The kill switch always works.

## Deploy (Neon + Render)
1. Neon: create a project, copy the connection string.
2. Render: New > Web Service > this repo. Root directory `core`, build command `npm install`, start command `npm start`.
3. Render environment variables: `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`.
4. Dashboard: set `VITE_API` to your Render URL.

Note: Render has no screen, so the visible-mouse part cannot run there. It runs in the APK on the phone; Render holds the brain, queue and log.

## Facebook adapter
Set `FB_PAGE_ID` and `FB_PAGE_TOKEN` on Render. Status is now honest: posted / partial / failed.
