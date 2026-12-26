# Phase 2, Part 2: member image uploads (v0.6.1)

## Changes
- Invited members can upload, use and delete their own images in Scenes (preview and MP4 render).
- Images are private per member, stored in a new table, separate from the owner library and composer.
- Uploads: PNG/JPEG/WebP, 5 MB max, 20 per member, resized to 1080 px, camera metadata (incl. GPS) removed.
- FIX (Part 1 bug): opening a saved scene ignored who was asking. Members could not open their own scenes,
  and could read an owner scene if they knew its ID.
- FIX: a malformed session token with non-ASCII characters now gets 401 instead of a server error.

Files: core/src/{index.js, accounts.js, studio/scene.js, studio/user-images.js (new)}, core/package.json,
core/test/user-images.test.js (new), dashboard/src/Projects.jsx, PHASE2-PART2.md (new).

## Deploy
1. Back up Neon (create a branch in the Neon console).
2. Commit these files to the repo (or push the ZIP to the repo root if you use the "Unzip uploads" action).
3. Render: deploy the backend first, wait for /health, then deploy the dashboard.
4. No new environment variables. The nova_user_images table is created on first use.

## Verify
1. Sign in with the Owner key: dashboard, library and scenes work as before.
2. Create an invite, then register in a private window.
3. As the member: upload an image, Add image, pick it, preview, Save, reopen the project, Render, watch under Videos.
4. As the member, confirm your uploads are the only images listed.

Rollback: redeploy the previous commit. The new table can stay; old code ignores it.

## Test results
Backend: 163 pass, 17 skipped, 1 file not run (express not installed here).
Dashboard: bundled with esbuild; upload, select and delete run in a phone-size browser against a mocked API.
A scene with an uploaded-size image rendered to MP4.
NOT tested: real Postgres, live HTTP routes, the Vite production build.

## Not included
Password reset, a member list / remove button (still: delete the nova_users row, which now also deletes
that member's images), and picking member images in the assembled-video maker.
