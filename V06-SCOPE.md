# NOVA v0.6 scope and verification

This release adds the first persistent Creative Studio planning layer and a separate Android Companion source foundation. It is deliberately not described as the complete NOVA vision.

## Creative Studio
- Persistent project CRUD using the existing `kv` store.
- Project types: series, campaign and one-off.
- Project brief, character bible and episode planner.
- Bounded input validation and transaction-locked writes.
- API routes are behind the existing NOVA API-key gate.

## Android Companion starter
- User-granted Android notification listener.
- Latest notification title/body stored in private local preferences.
- Preview displayed in the app and read aloud on demand using system TextToSpeech.
- No cloud transmission of notification text.
- Android Studio project source included; no APK generated here.

## Explicitly deferred
A real AI-video API requires a provider with a verifiable free tier, acceptable terms and API access. Consumer web-app credits are not an API. Until a provider is verified, NOVA must not label still-image slideshows as AI video or make paid fallback calls.

The full Companion also needs separately designed permission flows for overlay, microphone/wake phrase and messaging. It must never send a message without the user's explicit confirmation.

## Tests
- Backend source syntax checked successfully.
- Backend tests: 96 passed, 0 failed, 11 skipped (database integration tests need `DATABASE_URL`).
- Vite production build and Android APK build not run; toolchains/dependencies were unavailable.
