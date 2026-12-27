# NOVA Companion — hands-free foreground voice (0.3.0)

A native Android companion for conversational voice interaction with NOVA.

## Included
- Start/stop hands-free, turn-based conversation from a visible app screen.
- Android `SpeechRecognizer` listens for a user turn, sends it to NOVA `/api/chat`, speaks NOVA's reply with Android TextToSpeech, then listens for the next turn.
- Keeps one NOVA assistant conversation ID locally so follow-up voice turns continue the same chat.
- Voice command **“stop listening”** (or “stop NOVA”) ends the session.
- Requests microphone permission at runtime and stops listening when the app leaves the foreground.
- Stores the API key encrypted with an AES/GCM key held in Android Keystore.
- Optional notification access remains on-device; notification previews are not sent to NOVA.

## Setup
1. Build and install the Android app.
2. Enter the NOVA API URL (default: `https://nova-atgo.onrender.com`).
3. Enter the same NOVA API key configured on the backend, then tap **Save connection**.
4. Tap **Start hands-free conversation** and grant microphone permission.
5. Speak. NOVA replies aloud and automatically reopens listening for your next turn.

The backend must be deployed with the matching `NOVA_API_KEY`. Use HTTPS for the API URL.

## Important limits in this release
- This is hands-free only while the NOVA screen is open and in the foreground.
- It is **not** an always-listening wake-word assistant; “Hey NOVA” activation is not included.
- It does not listen in the background, with the screen locked, or after the app is closed. It deliberately stops the microphone when the app leaves the foreground.
- Conversation is turn-based: NOVA waits until its spoken reply finishes before listening again. Barge-in / interrupting NOVA mid-sentence is not included.
- Recognition quality and availability depend on the Android speech-recognition service installed on the device. The locale hint is `en-KE`; provider support may vary.
- No Android system actions (calls, alarms, app launching) are exposed by this release.

## Build
Open this folder in Android Studio and allow Gradle sync. The project uses Android Gradle Plugin 8.7.3, Kotlin 2.0.21, compile SDK 35, min SDK 26. A Gradle wrapper is not included in this archive.

## Privacy
Microphone permission is requested at runtime. Speech recognition starts only after the user taps **Start hands-free conversation**. Listening stops when the user taps **Stop listening**, says “stop listening”, or the app leaves the foreground. Voice transcripts and replies are sent to the configured NOVA backend and stored in NOVA's assistant conversation history. The API key is encrypted using Android Keystore.
