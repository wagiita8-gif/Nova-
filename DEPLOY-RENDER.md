# Deploying this update on Render

No new paid services are required. The Instagram adapter reuses the existing `FB_PAGE_TOKEN`; it does not require a separate Instagram token.

## 1. Environment variables (backend service "Nova-")

| Variable | Action |
|---|---|
| `NODE_ENV` | Must be `production`. |
| `NOVA_API_KEY` | **Required.** A random value of 32+ characters (the dashboard asks you for it). Without it every `/api` call now returns 503. This is a behaviour change: before, a non-production server without a key was open. |
| `NOVA_ALLOW_NO_AUTH` | Do not set on Render. Local development only. |
| `DASHBOARD_ORIGIN` | Your dashboard URL (`https://nova-1-qipy.onrender.com`). |
| `GEMINI_IMAGE_ENABLED` | Leave unset unless you accept possible Google charges. |
| `GEMINI_IMAGE_DAILY_LIMIT` | Optional, default 1. |
| `ANTHROPIC_MODEL` | Only if you use Anthropic; default changed to `claude-haiku-5-5`. |
| `INSTAGRAM_ENABLED` | Already set to `true` for this account. |
| `INSTAGRAM_ACCOUNT_ID` | Already set to `17841462018191693`. |
| `NOVA_PUBLIC_URL` | Optional. Render normally provides `RENDER_EXTERNAL_URL`; if Instagram cannot fetch media, set this to `https://nova-atgo.onrender.com`. |
| `MEDIA_URL_SECRET` | Optional. Defaults to `NOVA_API_KEY`; set a separate random 32+ character value if desired. |

Keep `FB_PAGE_TOKEN`, `FB_PAGE_ID`, and the existing Facebook settings exactly as they are. `FB_PAGE_TOKEN` is the intended variable name. Instagram uses that same Page token. Never paste secrets into chat, GitHub or the zip.

## 2. Deploy the code

Deploy the updated ZIP using your existing deployment workflow. This package does not modify GitHub. Render must install the new `sharp` dependency in the backend `core/` service. Database data is unchanged; the existing media table is reused.

## 3. Check it, in this order

1. Open the dashboard and enter your API key. If it says 503, `NOVA_API_KEY` is missing on the backend.
2. Open **Connections** and press **Verify Instagram connection**. It should show `@nova_media_a`.
3. Generate an idea: it must look sane. Try twice.
4. Open **Comments**: a **Comment autopilot** card appears, mode **off**.
5. Set it to **Draft**, press **Run now**, and read what NOVA drafts or escalates. Do this for several days before considering **Auto**.
6. Watch the **log** tab for `scheduled_post_attempt` and `comment_*` events.
7. Before enabling the Instagram schedule, create one test queue item, attach an image, approve it, and confirm it appears on `@nova_media_a`.

## 4. Emergency stop

The **Pause** button stops publishing, inbox sends and the comment autopilot (it is re-checked between every comment). Manual replies you send yourself still work.

## 5. Free-tier reality

Render's free web service sleeps when idle. While asleep nothing runs: no scheduled posts, no comment sync, no autopilot. Jobs resume when it wakes. For dependable timing use a paid always-on instance or an external uptime pinger on `/health` (every 10 minutes or less). This does not guarantee continuous operation.
