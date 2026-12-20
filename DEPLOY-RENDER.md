# Deploying this update on Render

No new paid services and no new secrets are needed.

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

Everything else (Facebook, Neon, Gemini, WhatsApp) is unchanged. Never paste secrets into chat, GitHub or the zip.

## 2. Get the code in

Upload the contents of this zip to the `Nova-` repository (same as before), commit to `main`. Render redeploys the backend (root `core/`) and the dashboard (root `dashboard/`). Delete `.github/workflows/unzip.yml` afterwards if you no longer upload zips.
Database changes are additive (new tables are created on first use). The old data is not touched.

## 3. Check it, in this order

1. Open the dashboard and enter your API key. If it says 503, `NOVA_API_KEY` is missing on the backend.
2. Generate an idea: it must look sane. Try twice.
3. Open **Comments**: a **Comment autopilot** card appears, mode **off**.
4. Set it to **Draft**, press **Run now**, and read what NOVA drafts or escalates. Do this for several days before considering **Auto**.
5. Watch the **log** tab for `scheduled_post_attempt` and `comment_*` events.
6. On GitHub open the **Actions** tab. `verify` must be green. The `integration` job tests the database code; if it is red, send me the log.

## 4. Emergency stop

The **Pause** button stops publishing, inbox sends and the comment autopilot (it is re-checked between every comment). Manual replies you send yourself still work.

## 5. Free-tier reality

Render's free web service sleeps when idle. While asleep nothing runs: no scheduled posts, no comment sync, no autopilot. Jobs resume when it wakes. For dependable timing use a paid always-on instance or an external uptime pinger on `/health` (every 10 minutes or less). This does not guarantee continuous operation.
