# Independent NOVA review — v0.7.1 development build

You are the independent second reviewer. Review this ZIP as source code, not as a marketing brief. Do not assume a feature works because a button or endpoint exists.

## Review goals

### 1. Animation Studio
Inspect:
- `core/src/studio/film.js`, `rig.js`, `characterArt.js`, `director.js`, `films.js`, `video.js`
- `core/src/index.js`
- `core/src/studio/methods.js`, `routes.js`
- `dashboard/src/Animation.jsx`, `dashboard/src/engine/*`

Verify:
- Person and fruit rigs render consistently across frames.
- Scene timeline event add/edit/remove operations preserve valid film data.
- Saved films are owner-scoped and can be reopened/updated.
- Export route is actually connected to the FFmpeg job pipeline.
- MP4 contains H.264 video and, when enabled and configured, AAC character voice audio.
- Dialogue timing, voice selection, and mouth-flap behavior are honest and understandable.
- FFmpeg self-test and quota/error handling cannot be bypassed.
- Identify missing features: phoneme lip-sync, music beds, sound effects, more sets, character/scene editor depth, etc.

### 2. Personal Manager
Inspect:
- `core/src/manager.js`
- `core/src/memory.js`
- `core/src/conversations.js`
- manager routes and `/api/chat` in `core/src/index.js`
- the Tasks tab in `dashboard/src/App.jsx`

Verify:
- Project/task CRUD works with PostgreSQL.
- Owner scoping is correct and no user can read or mutate another user's records.
- Task priority and due dates are validated and handled consistently.
- Manager context is available across separate NOVA chats.
- Chat commands only claim actions after successful database operations.
- State clearly what is still missing: automatic memory extraction, proactive scheduling, push reminders, autonomous planning/tool selection, etc.

### 3. Voice Assistant
Inspect:
- `companion-android/`
- chat voice controls in `dashboard/src/App.jsx`
- the Android manifest and build configuration

Verify:
- Microphone permission is requested only when the user taps to talk.
- Android API keys are encrypted using Android Keystore.
- Voice transcripts reach the authenticated `/api/chat` route and conversation IDs persist.
- NOVA responses are spoken through Android TextToSpeech and browser speech synthesis.
- Wake-word/background listening is not falsely represented as implemented.
- Identify Android compile/runtime risks. The current development environment did not compile the APK.

## Testing instructions
Run the available core tests, backend syntax checks, dashboard build, and Android Gradle build if your environment supports them. Distinguish:
- tests that passed,
- tests skipped,
- tests that could not run due to missing dependencies,
- tests that failed because of code defects.

Do not claim live Render, Neon, Gemini TTS, Meta or Android-device verification unless you actually perform it.

## Output required
Return:
1. Critical bugs/blockers (ranked by severity).
2. Reproducible steps for each issue.
3. Missing acceptance criteria for each of the three systems.
4. Security/privacy concerns.
5. A clear verdict: ready for controlled testing, not ready, or ready for deployment.

Do not push to GitHub, deploy, or change external accounts. Do not rewrite the project unless specifically asked. Be direct and evidence-based; do not inflate completion percentages.
