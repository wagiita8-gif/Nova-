# NOVA — v0.7.6 development build

Latest update: Android Companion adds a user-started microphone foreground service with speech-provider wake-phrase detection (“Hey NOVA”), spoken replies, and a persistent Stop notification. This is not an offline always-on hotword engine; see `companion-android/README.md` for exact limits and setup. Character-specific Gemini voices and audio-driven animation lip movement are also included; see `RELEASE-NOTES.md`.

# NOVA — local development build

NOVA is being developed as a modular AI assistant, conversation archive, messaging hub and social publishing scheduler. This package is an offline working copy; it does not push changes to GitHub.

## What's included in this build

### Working foundations
- Gemini, OpenAI-compatible Chat Completions and Anthropic Messages API provider adapters. Gemini remains the default.
- Persistent NOVA chat conversations stored in PostgreSQL.
- Conversation archive tables for human, assistant, imported and connected-platform conversations.
- Searchable conversation listing, message retrieval, JSON import, export and deletion APIs.
- Dashboard tabs for NOVA chat, unified inbox, history/import, connections, publishing queue, schedule and activity log.
- A small explicit chat-tool layer for pausing/resuming publishing, viewing the queue/platform availability and generating a post from a direct chat instruction.
- One-day-ahead content preparation and per-platform scheduling using `Africa/Nairobi` by default.
- Publishing pause switch, auto-approval setting, job retry handling and duplicate-job constraints.
- Stale in-flight publish jobs are marked `needs_review` instead of being blindly retried. The dashboard offers a manual retry only after the user confirms they checked that the platform did not publish the item.
- Facebook Page publishing remains available through the owner's existing `FB_PAGE_TOKEN` configuration.
- Invite-only member accounts now have isolated publishing preferences and private draft queues; member auto-approve defaults ON and is independent from the owner's setting.
- Invitees can independently authorize their own Facebook Page, linked Instagram professional account, TikTok account and YouTube channel through platform OAuth. Each member's credentials are encrypted separately in PostgreSQL and never returned to the dashboard.
- Invitee TikTok supports sending a reviewed MP4/MOV video to the user's TikTok inbox as a draft; the user finishes and publishes it inside TikTok.
- Instagram publishing is Reels-only in the current autonomous owner workflow. NOVA requires a finished MP4/MOV video and blocks image-only items before scheduling or publishing.
- Instagram media is served through short-lived HMAC-signed URLs and converted to a square JPEG copy; the stored original used by Facebook is unchanged.
- Studio Videos can assemble 1–8 approved images into a vertical MP4 with optional original NOVA-generated music; it requires the FFmpeg self-test to pass.
- Prompt-directed Animation can save/reopen a film, edit dialogue/gestures/expressions/walks on a scene timeline, assign a distinct saved Gemini prebuilt voice to each character, and export an H.264 MP4 through FFmpeg. Each dialogue event is synthesized using its speaker's selected voice; the speaker-specific audio envelope drives that character's mouth. Lip movement is waveform/energy-driven, not phoneme/viseme-accurate. Voice audition before export, music beds, sound effects and AI-generated footage are not part of this renderer.
- Personal Manager foundations include owner-scoped persistent projects and tasks, a Projects & Tasks dashboard, and chat commands to create/list/start/complete tasks and projects. Saved manager records are included as context in NOVA chats.
- Dashboard tap-to-speak is available in supported browsers; optional speech synthesis reads NOVA's replies aloud. The Android companion has a native tap-to-talk flow that sends voice transcripts to NOVA chat and speaks the reply.
- Official WhatsApp Business Cloud API webhook ingestion and text sending, when configured with the required Meta Business credentials.
- Production API-key protection, CORS allow-listing and webhook signature verification when configured.

## Important limitations — not represented as complete

- Facebook personal-profile publishing is not implemented. The Facebook adapter is for Pages only.
- Invitee Facebook, Instagram and YouTube OAuth connections are implemented, but their member publishing workflows are not yet enabled. TikTok member uploads use the `video.upload` draft flow; they do not directly publish to a profile. Automatic member scheduling is not implemented. Platform app review, OAuth verification and permission grants remain controlled by Meta, TikTok and Google.
- YouTube upload integration is not implemented.
- WhatsApp integration is for the WhatsApp Business Cloud API. It is not an automation bridge for an ordinary personal WhatsApp app/account. Meta Business setup, webhook registration and permissions are required.
- Facebook Messenger and Instagram DM integrations are not implemented.
- TikTok direct-message access is not implemented and may not be available through a general public API.
- ChatGPT and Claude API calls are supported when the user supplies their own API keys. This does not give NOVA access to conversations stored inside the ChatGPT or Claude consumer apps.
- Meta AI is import-only here. There is no general public API for reading a user's private Meta AI app history.
- External AI conversation histories can be imported through the JSON import endpoint. It accepts NOVA's generic message format, ChatGPT export conversation objects with a `mapping`, and message arrays such as `chat_messages` where available. Import is a snapshot, not live synchronization.
- The chat tool layer supports explicit commands for publishing, projects and tasks. It is not yet a general autonomous agent with unrestricted natural-language tool calling, automatic memory extraction, proactive planning or push reminders.
- Android offline wake-word detection, automatic startup after reboot, floating overlay, accessibility interaction, screen understanding, contact sync and system-level device automation are not implemented. The voice foreground service starts only after a visible user tap; wake-phrase detection relies on the configured Android speech-recognition provider, which may need network access. Background/lock-screen behavior depends on Android and device-manufacturer policies and must be tested on the target phone.
- Owner APIs remain protected by the NOVA API key. Invitees use invite-only email/password accounts with member-scoped Studio projects, publishing preferences, draft queues and TikTok credentials. Other owner APIs remain unavailable to invitees; some global conversation and analytics features are still owner-only.
- Conversation data is stored in PostgreSQL. At-rest encryption, per-contact consent workflows, configurable retention policies and multi-user isolation still need further work.

## Requirements

- Node.js 20 or newer
- PostgreSQL (Neon is supported)
- An AI provider API key for chat/content generation
- Optional Meta, TikTok and Google OAuth credentials for invitee connections; optional WhatsApp Business Cloud API credentials

## Run the backend

```bash
cd core
cp .env.example .env
# Set DATABASE_URL and at least one AI provider key.
npm install
npm test
npm run check
npm start
```

The backend listens on port `3001` by default.

## Run the dashboard

```bash
cd dashboard
npm install
npm run dev
```

Set `VITE_API` if the backend is not running at `http://localhost:3001`.

For production, configure `NOVA_API_KEY` on the backend and enter the same key in the dashboard's Connection & security panel. The dashboard keeps it in the current browser tab's session storage. Do not put the secret in `VITE_*` build variables.

## Environment variables

See `core/.env.example`. Important variables:

- `DATABASE_URL` (TLS certificate verification is enabled by default; set `DATABASE_SSL=disable` only for a local non-TLS database)
- `AI_PROVIDER` (`gemini`, `openai`, or `claude`)
- `GEMINI_API_KEY`, `GEMINI_MODEL`
- `OPENAI_API_KEY`, `OPENAI_MODEL`
- `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`
- `NODE_ENV`, `NOVA_API_KEY`, `DASHBOARD_ORIGIN`
- `FB_DESTINATION`, `FB_PAGE_ID`, `FB_PAGE_TOKEN`, `FB_API_VERSION`
- `META_APP_ID`, `META_APP_SECRET`, `META_MEMBER_REDIRECT_URI` for invitee Facebook/Instagram OAuth
- `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_MEMBER_REDIRECT_URI` for invitee YouTube OAuth
- `NOVA_MEMBER_TOKEN_ENCRYPTION_KEY` (32-byte base64 or 64-character hex) for encrypted invitee social tokens
- `INSTAGRAM_ENABLED`, `INSTAGRAM_ACCOUNT_ID`; Instagram reuses `FB_PAGE_TOKEN` and the linked `FB_PAGE_ID`
- `NOVA_PUBLIC_URL` (optional when Render provides `RENDER_EXTERNAL_URL`); `MEDIA_URL_SECRET` (optional, defaults to `NOVA_API_KEY`)
- `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `META_GRAPH_VERSION`, `META_APP_SECRET`

Never commit `.env` or paste API tokens into public issues or chats. If a token has been exposed, revoke it and issue a replacement.

Instagram publishing requires a finished MP4/MOV Reel. If NOVA Studio cannot render the video, the Instagram item remains pending and cannot be scheduled; NOVA never substitutes a static image. Meta Graph API calls use `META_APP_SECRET` to generate `appsecret_proof` server-side. The public media routes expose only signed, expiring URLs and do not expose the API key.

## WhatsApp Business setup outline

1. Create/configure a Meta developer app and WhatsApp Business Platform account.
2. Obtain a WhatsApp Business phone-number ID and a token with the required messaging permissions.
3. Set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and a private `WHATSAPP_VERIFY_TOKEN`.
4. Set `META_APP_SECRET` so NOVA can verify `X-Hub-Signature-256` on production webhook requests.
5. Register `https://YOUR_BACKEND/webhooks/whatsapp` as the webhook callback and subscribe to the required message events.
6. Set the same verify token in Meta's webhook configuration.
7. Confirm Meta's account, business verification, template and customer-service-window requirements before sending real messages.

The dashboard can display incoming WhatsApp Business conversations and send text replies through the configured Business API. It does not access a personal WhatsApp app's private local database.

## Conversation import format

`POST /api/conversations/import` accepts JSON similar to:

```json
{
  "title": "Claude conversation export",
  "platform": "claude",
  "sourceLabel": "Imported from an export",
  "messages": [
    { "role": "user", "content": "Hello", "timestamp": "2026-01-01T10:00:00Z" },
    { "role": "assistant", "content": "Hi there", "timestamp": "2026-01-01T10:00:05Z" }
  ]
}
```

`role` may be `user` or `assistant`; `content` (or `text`) is required. Up to 5,000 messages can be imported per conversation.

## API overview

- `GET /api/status`
- `GET /api/platforms`
- `GET/POST /api/conversations`
- `GET /api/conversations/:id/messages`
- `GET /api/conversations/:id/export`
- `DELETE /api/conversations/:id`
- `POST /api/conversations/import`
- `POST /api/chat` (persistent NOVA chat; accepts `message`, optional `conversationId`, optional `provider`)
- `GET /api/ai/providers`
- `GET/PUT /api/schedule`
- `GET /api/schedule/jobs`
- `POST /api/schedule/jobs/:id/retry` (requires `verifiedNotPublished: true`)
- `POST /api/conversations/:id/send` (WhatsApp Business conversations only)
- `GET/POST /webhooks/whatsapp` (Meta webhook)

All `/api/*` endpoints require the Bearer API key when production authentication is enabled. The WhatsApp webhook is verified separately.

## Scheduling and hosting

The scheduler checks once per minute and prepares tomorrow's content. A free Render service can sleep, so exact-time publishing and continuous webhook processing are not guaranteed on sleeping instances. Use an always-on backend/worker for dependable scheduling. For high reliability, separate the scheduler into a dedicated worker and use a durable job queue.

AI posting-time recommendations are estimates; account-specific engagement analytics are not connected.

## Verification performed in this package

- Backend JavaScript syntax checks (`node --check`).
- Unit tests for WhatsApp webhook verification/configuration and AI-provider status.
- Dashboard production build was **not run in this environment** because the npm registry could not be reached (DNS/network error). Install dashboard dependencies and run `npm run build` before deployment.

These checks do not replace live Neon, Render, Meta webhook or real account publishing tests. No production credentials are included in this ZIP.

## Audit, roadmap and deployment

See `AUDIT.md` for the technical audit and roadmap, and `DEPLOY-RENDER.md` for deployment steps and environment-variable changes.

## Composer

See `COMPOSER.md` for the multi-platform composer (independent content, media and schedule per platform).

## Studio

See `STUDIO.md` for the creative studio (characters, series, graphics, AI images, library, basic video composer and FFmpeg self-test).

## v0.7.2 integration notes

- Studio now groups the AI scene builder and character director under **Animation Studio**. The scene builder plans editable scenes, generates visuals and narration when configured, supports manual layer edits, and renders MP4 through the existing FFmpeg pipeline.
- NOVA chat supports saved-task daily planning in `Africa/Nairobi`, explicit task/project commands, and prompt-based creation of a saved editable animation plan (`create an animation about ...`). A chat-created plan is not an MP4: visuals/narration and rendering remain explicit steps in the Studio.
- Scene documents are stored separately in `nova_scene_projects`; manager projects remain in `nova_projects`. Legacy scene documents are migrated before manager schema creation.
- Dashboard chat has browser tap-to-talk and optional spoken replies. The Android companion already supports native tap-to-talk and Android text-to-speech. Neither implementation uses an always-on wake phrase.

## v0.7.3 dialogue lip-sync and captions

- Character dialogue is mixed into exported MP4s using each character's selected Gemini voice.
- The exported animation now analyzes each generated voice clip into a 30 Hz audio-energy envelope and uses it to animate that speaker's mouth opening and closing.
- Captions stay on screen for the matching dialogue event, use a readable dark background, and wrap long dialogue across lines.
- The live editor preview uses an approximate motion guide; the final MP4 uses the generated voice waveform.
- This is audio-energy-driven lip movement, not phoneme/viseme-perfect lip-sync. Word-by-word caption highlighting is not included yet.
