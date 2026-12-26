# Phase 2, Part 1: invite-only accounts and a new look

Changed: core/src/{accounts.js (new), auth.js, index.js}, core/src/studio/{scene.js, video.js, routes.js},
core/test/accounts.test.js (new), dashboard/src/{Login.jsx (new), App.jsx, main.jsx, Projects.jsx, Videos.jsx, styles.css}.

Migration (runs by itself): new nova_users table; owner_id column on nova_projects and nova_videos, existing rows become 'owner'. Back up Neon first.
Env: no new required variables. Optional NOVA_SESSION_SECRET (random, 32+ characters).
Setup: deploy backend, then dashboard. Sign in with "Owner key", then "Connection & security" to create invites.

Tests: 159 pass, 17 skipped, 1 file not run (express not installed). Account tests use an in-memory database stand-in.
JSX files parse. A real scene rendered to MP4.
NOT tested: real Postgres, live HTTP routes, Vite build, the new look in a browser.

Limits: members get scenes and videos with characters and text only (image uploads come in Part 2).
No password reset. Sessions last 7 days; delete the nova_users row to revoke one. Render: one video at a time, 3 per user per day.
