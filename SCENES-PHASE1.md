# Studio scenes, Phase 1

Changed: core/src/studio/scene.js (new), core/src/studio/video.js, core/src/index.js,
dashboard/src/Projects.jsx (new), dashboard/src/Studio.jsx, core/test/studio/scene.test.js (new).

Setup: deploy backend and dashboard as usual. No new packages or keys. The nova_projects table is created on first use.
Run the FFmpeg self-test, then Studio > Scenes. Finished videos appear under Studio > Videos.

Tests: 146 pass, 3 files fail both before and after here (sharp could not be installed offline).
FFmpeg frame piping checked with placeholder frames. NOT tested: real character frames to MP4, dashboard build, database.

Limits: 540x960, 12 fps, 30 s, silent, 3 renders per day. Fruit characters only; movement is a straight glide with a bounce,
and arms/legs do not step yet. Text font on Render is unverified. Single owner (NOVA_API_KEY), no per-user accounts.
Not included: video clip import, audio, transitions, AI video providers.
