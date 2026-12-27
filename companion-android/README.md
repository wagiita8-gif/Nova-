# NOVA Companion — foreground wake-phrase assistant (0.4.0)

A native Android companion for conversational voice interaction with NOVA.

## Included
- User-started Android microphone foreground service with an ongoing notification and a Stop action.
- Wake-phrase detection for “Hey NOVA”, “Okay NOVA”, “OK NOVA”, or “NOVA” using the Android device's configured speech-recognition service.
- After the wake phrase, the next recognized utterance is sent to NOVA `/api/chat`; NOVA's reply is spoken with Android TextToSpeech.
- Returns to wake-phrase listening after each reply.
- Continues as a foreground service when the activity is backgrounded or the screen is locked, subject to Android/OEM microphone, battery, and speech-service behavior.
- Keeps one NOVA assistant conversation ID locally. API key remains encrypted with Android Keystore.
- Voice command “stop listening” / “stop NOVA” or the notification's Stop action ends the session.

## Setup
1. Build and install the Android app.
2. Enter the NOVA API URL (default: `https://nova-atgo.onrender.com`) and API key, then tap Save connection.
3. Grant microphone permission.
4. Tap **Start NOVA voice assistant** while the app is visible. This explicit user action starts the microphone foreground service.
5. Say **“Hey NOVA”**, wait for activation, then speak your request. NOVA replies aloud and returns to wake-phrase listening.
6. Stop from the app or the persistent notification.

The backend must be deployed with the matching `NOVA_API_KEY`. Use HTTPS.

## Important limitations
- This is not a system-level always-on hotword. Android's configured speech-recognition provider performs phrase recognition; availability, network use, locale support, and battery impact depend on that provider.
- The wake phrase is not guaranteed to work offline. It may consume data and power while the session is active.
- The service must be started by tapping the button while NOVA is visible. Android does not permit arbitrary background starts of microphone foreground services on modern Android versions.
- Some Android manufacturers aggressively restrict background microphone services. Test on the target phone and review its battery/background activity settings if the session is stopped by the OS.
- “Hey NOVA” then the request are two recognition turns; this build does not yet support continuous streaming or interrupting NOVA mid-reply.
- Recognition locale hint is `en-KE`; provider support may vary.
- The microphone is active while the persistent NOVA voice notification is present. Stop the session when not using it. Recognized text and requests are sent to the configured NOVA backend.
- No privileged Android actions (calls, messages, alarms, app launching) are exposed.

## Build
Open this folder in Android Studio and allow Gradle sync. Android Gradle Plugin 8.7.3, Kotlin 2.0.21, compile SDK 35, min SDK 26. A Gradle wrapper is not included.

## Privacy and platform behavior
The user explicitly starts the microphone foreground service from the visible app. Android displays an ongoing notification with a Stop action while the session is active. The service uses Android SpeechRecognizer and TextToSpeech; speech recognition may be handled by an OS/provider service and may require network connectivity. The API key is decrypted only for authenticated requests and remains encrypted at rest using Android Keystore.
