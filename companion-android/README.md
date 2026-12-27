# NOVA Companion — Android voice foundation (0.2.0)

A native Android companion foundation. This is tap-to-talk, not a finished Siri replacement.

## Included
- Tap-to-talk using Android speech recognition (`en-KE` language hint).
- Sends the recognized message to the NOVA `/api/chat` endpoint.
- Keeps one NOVA assistant conversation ID locally so follow-up voice turns continue the same chat.
- Speaks NOVA's response with Android TextToSpeech.
- Stores the API key encrypted with an AES/GCM key held in Android Keystore.
- Optional notification access remains on-device; notification previews are not sent to NOVA.

## Setup
1. Build and install the Android app.
2. Enter the NOVA API URL (default: `https://nova-atgo.onrender.com`).
3. Enter the same NOVA API key configured on the backend, then tap **Save connection**.
4. Tap **Talk to NOVA** and grant microphone permission.
5. Speak. NOVA's response is displayed and spoken aloud.

The backend must be deployed with the matching `NOVA_API_KEY`. Use HTTPS for the API URL.

## Not included yet
- Wake phrase / always-listening background microphone.
- Floating overlay assistant.
- Calling, alarms, reminders through Android system intents, or app launching.
- Direct sending of messages from notifications.
- A persistent foreground service.

Wake-word listening needs a separate privacy, battery and Android foreground-service design. This version only activates the microphone after a visible tap.

## Build
Open this folder in Android Studio and allow Gradle sync. The project uses Android Gradle Plugin 8.7.3, Kotlin 2.0.21, compile SDK 35, min SDK 26. A Gradle wrapper is not included in this archive.

## Privacy
Microphone permission is requested at runtime. Speech recognition is invoked only after the user taps the button. The NOVA API key is encrypted using the Android Keystore. Voice transcripts and replies are sent to the configured NOVA backend and stored in NOVA's assistant conversation history.
