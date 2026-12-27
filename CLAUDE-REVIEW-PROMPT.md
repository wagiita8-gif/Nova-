# Independent NOVA review — v0.7.6 foreground wake-phrase assistant + character voices build

You are the independent second reviewer. Review this ZIP as source code, not as a marketing brief. Do not assume a feature works because a button or endpoint exists.

## Review goals

### 1. Animation Studio
Inspect:
- `core/src/studio/scene.js`, `core/test/scene-projects.test.js`, and the manager/scene database migration
- `core/src/studio/film.js`, `rig.js`, `characterArt.js`, `director.js`, `films.js`, `video.js`
- `core/src/index.js`
- `core/src/studio/methods.js`, `routes.js`
- `dashboard/src/Animation.jsx`, `dashboard/src/engine/*`

Verify:
- Studio presents the AI scene builder and character director as one Animation Studio workspace.
- Chat can create a saved editable scene plan from an explicit animation prompt, and accurately distinguishes a plan from generated visuals/narration/MP4.
- Person and fruit rigs render consistently across frames.
- Scene timeline event add/edit/remove operations preserve valid film data.
- Saved films are owner-scoped and can be reopened/updated.
- Export route is actually connected to the FFmpeg job pipeline.
- MP4 contains H.264 video and, when enabled and configured, AAC character voice audio.
- Dialogue timing, voice selection, and mouth movement are honest and understandable.
- Inspect `buildLipSyncEnvelope` in `core/src/studio/films.js`: verify PCM sample-rate handling, silence gating, envelope duration, and the relationship between voice clip trimming and event duration.
- Verify `encodeFilm` passes the correct speaker-specific voice envelope into each frame and that only the speaking character moves their mouth.
- Confirm captions remain visible through quiet phonemes and wrap without clipping.
- Distinguish audio-energy mouth movement from true phoneme/viseme alignment; do not call it phoneme-accurate.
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
- `nova_projects` and `nova_scene_projects` remain isolated under every initialization order.
- Legacy scene-project migration preserves documents without breaking manager project/task tables.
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


### v0.7.4 character voice identity checks
- Inspect `ensureDistinctVoices` in `core/src/studio/film.js`: confirm stable, unique, supported voice assignment and safe behavior for older films.
- Confirm `dashboard/src/Animation.jsx` exposes one voice selector per cast member and prevents two characters from selecting the same voice.
- Confirm voice selections are persisted by save/update and restored by load.
- Confirm `core/src/studio/director.js` normalizes AI output when voice fields are absent or duplicated.
- Confirm `core/src/studio/films.js` calls Gemini TTS separately for every dialogue event using the correct cast member's voice, and that each resulting audio clip is associated with the correct character for lip-sync.
- Check behavior for large casts, old saved films, changing a character's voice after narration has been generated, and TTS failures/quota limits.
- Confirm the UI and docs do not imply that the user can clone voices or audition voices before export.


## v0.7.5 Android hands-free voice review
Review `companion-android/app/src/main/java/com/nova/companion/MainActivity.kt`, its manifest, Gradle config and README. Verify SpeechRecognizer lifecycle and callback sequencing; ensure no duplicate concurrent recognition sessions; confirm errors/timeouts recover without tight loops; ensure stop command, Stop button, permission denial, activity pause/destroy, TTS success/error and network failure all leave the microphone and request state consistent. Check that listening only runs while the activity is foregrounded and that no background microphone claim is made. Verify conversation ID persistence, authenticated API request and Keystore encryption remain intact. Build with Android Gradle if available; otherwise state why not. Test on a physical Android device, including locale availability and the target Tecno device. Explicitly report that wake-word activation, background/lock-screen operation, barge-in and native system actions are still absent. Do not push, deploy or alter external accounts.
