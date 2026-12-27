# Phase A: shared commands and voice fixes

## Added
- Dashboard and Android voice: "what am I posting today", "what's next", "what has been published", "what's overdue", "daily briefing", "complete the <name> task".
- "Hey NOVA" is stripped from typed or spoken commands.
- Android: one-breath commands, one follow-up without the wake phrase, last reply as notification caption, Interrupt button (stops speech).

## Files changed
core/src/assistant.js (new), core/test/assistant.test.js (new), core/src/index.js, companion-android/.../VoiceAssistantService.kt, this file.

## Testing
`cd core && npm install && npm test`, then build companion-android in Android Studio and try each phrase.
Tested here: assistant, reminder and manager unit tests only. Kotlin NOT compiled; full test suite, dashboard build and live database not run.

## Setup
No new permissions, environment variables, paid services or dependencies. Existing: microphone and notification permissions, NOVA API key in the app, DATABASE_URL on the backend. Times are Africa/Nairobi.

## Limitations
- Wake phrase uses Android speech recognition, only while the voice session is on; it is not an offline hotword engine.
- Interrupt is a button, not by voice.

## Not done in this phase
Phone control/accessibility, screen understanding, proactive alerts, unified inbox, analytics questions, lip-sync/multi-voice studio, permission settings, dashboard redesign. Existing features in these areas were not audited here.
