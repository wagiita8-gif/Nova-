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
| `META_APP_SECRET` | Required for verifying signed Instagram webhook deliveries. Use the App Secret from your Meta app. |
| `META_WEBHOOK_VERIFY_TOKEN` | Create a random string and use the exact same value in Meta's webhook callback verification. |

Keep `FB_PAGE_TOKEN`, `FB_PAGE_ID`, and the existing Facebook settings exactly as they are. `FB_PAGE_TOKEN` is the intended variable name. Instagram uses that same Page token. Never paste secrets into chat, GitHub or the zip.

## 2. Deploy the code

Deploy the updated ZIP using your existing deployment workflow. This package does not modify GitHub. Render must install the new `sharp` dependency in the backend `core/` service. Database data is unchanged; the existing media table is reused.

## 3. Configure Instagram webhooks in Meta

1. In the Meta app dashboard, add/configure the **Instagram** webhook object.
2. Set the callback URL to `https://nova-atgo.onrender.com/webhooks/instagram`.
3. Set the verify token to the value stored in `META_WEBHOOK_VERIFY_TOKEN`, then verify and save the callback.
4. Subscribe to the `comments` and `messages` fields. For comments, Meta lists `instagram_manage_comments`, `pages_manage_metadata`, and `pages_read_engagement` or `pages_show_list`. For DMs, the linked-Page flow requires `instagram_basic`, `instagram_manage_messages`, and `pages_manage_metadata`; the app must also meet Meta business verification and App Review/access requirements. Live delivery may not work until Meta approves the required access.
5. For comment notifications, also ensure the linked Facebook Page is subscribed to the app as required by Meta's Instagram webhook setup.

Meta documentation: [Instagram webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram/) and [Instagram webhook fields](https://developers.facebook.com/docs/graph-api/webhooks/reference/instagram/).

## 4. Check it, in this order

1. Open the dashboard and enter your API key. If it says 503, `NOVA_API_KEY` is missing on the backend.
2. Open **Connections** and press **Verify Instagram connection**. It should show `@nova_media_a`.
3. Generate an idea: it must look sane. Try twice.
4. Open **Comments** and use **Sync Instagram comments** to import comments from the most recent 12 posts. Open a thread and send a test reply.
5. Open **Inbox** and use **Sync Instagram inbox** to import available conversations. Open a conversation and send a test DM. Instagram messaging is subject to Meta's messaging window and account eligibility rules.
6. After the Meta webhook is verified and subscribed, send a test comment and DM from a separate account and confirm each appears in NOVA without manual sync.
7. Facebook comments and the Facebook comment autopilot remain separate and unchanged.

## 5. Emergency stop

The **Pause** button stops scheduled publishing and the Facebook comment autopilot. It does not disable manual Instagram comment or DM replies.

## 6. Free-tier reality

Render's free web service sleeps when idle. While asleep nothing runs: no scheduled posts, no comment sync, no autopilot. Jobs resume when it wakes. For dependable timing use a paid always-on instance or an external uptime pinger on `/health` (every 10 minutes or less). This does not guarantee continuous operation.
