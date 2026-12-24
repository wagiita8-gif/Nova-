# NOVA Studio (v0.6, Phase 1): characters, stories, graphics and AI images, all free

Base: `nova-v0.5-composer.zip`. Scope and reasoning: `NOVA-v0.6-REVISED-SCOPE.md` and `NOVA-v0.6-STUDIO-DESIGN.md`.
Unchanged and still working: Facebook and Instagram publishing, comments and messages, authentication and rate limits, the scheduler and queue, and the independent per-platform composer. `FB_PAGE_TOKEN` and every existing variable are untouched. No paid API is called anywhere, no payment or advertising code exists, and nothing was deployed or pushed.

## What it is

A **Studio** tab with four parts:
- **Overview**: what is on, off and why; providers; how things are made; the **FFmpeg self-test** (see below).
- **Create**: NOVA-designed graphics (seven templates, six platform sizes, six genre styles) with a preview, then save to the library; AI images when Cloudflare keys exist.
- **Library**: every asset with how it was made, its licence, approval state and where it is used. Approve, reject, archive, set the licence, upload your own image. The **Compose** tab can attach any approved image per platform.
- **Series**: Fruit Drama, School Diaries, Life Happens and Mystery Files starter templates (editable), characters with a consistent look, relationships, episodes, a continuity log, and AI help to suggest cast, outline episodes and draft scripts.

## What genuinely works in the free launch

| Capability | Status |
|---|---|
| Series, characters, relationships, episodes, continuity log | Works. Pure NOVA, no provider. |
| **Character kit**: fruit, person and silhouette characters in 8 expressions, with accessories and an expression sheet. The same character is pixel-identical in every episode and on every platform | Works. Tested for determinism. Stylised cartoon look. |
| Designed graphics: quote card, poster, thumbnail, infographic, carousel, episode card, character card, at the right size per platform, with bundled open-licence fonts | Works. Rendered by NOVA, free. |
| Adapt any image to a platform size (crop, or keep whole over a blurred copy) | Works (used by the library and graphics code). |
| Media library with provenance (method, provider, licence, attribution), approval and links to posts | Works (database code verified in CI only). |
| Approved library images in the per-platform composer, with licence and honesty checks | Works. |
| AI story help: cast suggestions, episode outlines, scripts. Output must match the cast, emotions and lengths, and is never saved unless you act | Works when the existing Gemini setup works. Tested with stubs. |
| Autonomy gate: sensitive topics always need approval, sexual or dangerous content is blocked | Works as a module and is applied to AI scripts. Automatic production is not switched on yet (Phase 4). |
| Feature flags: Free on; Medium and Premium defined but off; NOVA Media and the NOVA platform are separate workspaces | Works. Plan only; no payment or ad code. |
| **FFmpeg self-test** reading the container's real memory and CPU limits, rendering a test clip and returning a verdict | Works. **Must be run on Render to mean anything.** |

## Depends on an external provider (works only if you configure it)

| Capability | Needs | Caveats |
|---|---|---|
| AI-generated images (FLUX schnell) | Free Cloudflare account; `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Implemented and tested with stubs only; never run against Cloudflare. The free daily allowance can change. Keep the account on the Free plan. NOVA also caps itself (default 10 a day); used slots are not refunded when a generation fails. Output is a similar-not-identical drawing of a character, so recurring characters use the character kit instead. FLUX makes square images, so other shapes are cropped or padded. Text inside AI images is unreliable, so prompts exclude it. |

## Not in this version (and what they need)

| Not yet | Phase | Notes |
|---|---|---|
| Animated scenes (movement, expressions, lip-flap) | 2 | Free, using the character kit. Locked until the self-test says "verified". |
| Assembled videos with narration, music, subtitles, transitions, per-scene regeneration | 2 | FFmpeg scene by scene. Narration via Cloudflare MeloTTS; music by NOVA-generated audio or tracks you upload with a licence. |
| Stock photos and clips (Pexels) | 2 | Free key; credit to the creator is expected. |
| Publishing video (Instagram Reels, Facebook video) | 3 | Meta's video endpoints still to be verified. |
| Topic discovery, research with sources, automatic scheduled production | 4 | The approval gate already exists. |
| **AI-generated video footage** | future provider | No dependable free provider. A reserved, disabled slot. Slideshows and animations will never be labelled as AI footage; the labels are enforced in code. |
| Ad-supported tier, Premium, payments, ad verification | future | Plan only. Flags are off. |
| Attaching trending Instagram or Facebook music | not possible | Those libraries are not exposed through the publishing APIs. |

## Honest labels

Every asset has one production method: `template_graphic`, `ai_image`, `uploaded` (Phase 1), later `puppet_animation`, `assembled_video`, `stock`, and `ai_video` (not available). Methods that do not exist yet cannot be selected. A caption that calls something "AI-generated video footage", an "AI-generated image" or "animated" is refused if the asset was not made that way.

## FFmpeg on Render: how to verify it for real

Open **Studio > Overview > Run FFmpeg self-test** on your deployed site. It reports the container's memory limit and CPU share, finds FFmpeg (`FFMPEG_PATH`, the optional `ffmpeg-static` package, then the system), renders a 4-second 720x1280 clip while sampling memory, deletes it, and gives one verdict: **verified**, **too slow**, **too much memory**, **FFmpeg missing**, **not measurable**, or **failed**. Phase 2 video stays locked unless it says verified. Numbers measured on my machine say nothing about Render; the one test that matters is yours. Facts known so far: Render support says memory is what limits FFmpeg jobs, free instances are killed when they exceed it, a Starter instance still has 512 MB, and free instances sleep after 15 idle minutes and lose local files on restart.

## Environment variables (all optional)

`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `STUDIO_AI_IMAGE_DAILY_LIMIT` (10), `STUDIO_ASSET_MAX_BYTES` (8 MB), `FFMPEG_PATH`, `STUDIO_RENDER_MAX_SECONDS` (900). No variable is required for Phase 1 to run. Put keys only in Render's environment, never in GitHub or chat.

## Database changes

New tables only, created automatically on first use with `create table if not exists`: `nova_assets`, `nova_asset_links`, `nova_series`, `nova_characters`, `nova_character_relationships`, `nova_episodes`, `nova_story_events`. Nothing existing is altered or migrated, so old data is untouched and rolling back means simply not using them. Library images are stored in Postgres (up to 8 MB each, plus a 480 px preview); watch your Neon storage allowance if you keep many. When a library image is used in a post, the post gets its own copy, so deleting the library asset never breaks a scheduled post.

## New dependency

`ffmpeg-static` as an **optional** dependency (a bundled FFmpeg binary, tens of MB). If it cannot install, the build continues and the self-test falls back to a system FFmpeg or reports it missing. I could not install it here, so its behaviour on Render is untested. `sharp` and the bundled Inter fonts (SIL Open Font License, licence file included in `core/assets/fonts/`) are used for graphics.

## Tests and what they cover

Run here with real `sharp` and real FFmpeg: 168+ backend tests (character art, every template at every size and genre, bundled-font proof, FFmpeg self-test, policy, flags, providers with stubbed HTTP, story validation, AI output checks, composer with library images, studio routes) and 11 dashboard logic tests; 37 render checks of the Studio screens and 21 of the composer; the dashboard bundles; the real `index.js` loads with the studio wired in. Not run here: all SQL (library, stories, composer jobs; 17 database tests wait for CI), the real Express server, `vite build`, Cloudflare, Pexels, Meta, and anything on Render. Treat those as unverified until the GitHub "integration" job is green and you have tried them live.
