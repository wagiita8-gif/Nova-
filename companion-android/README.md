# NOVA Companion — Android foundation (0.1.0)

This is a small native Android starting point, not a finished Siri replacement.

## Included
- User-enabled Android NotificationListenerService.
- Captures the latest notification title/body locally on-device.
- Displays the latest preview in the app.
- Reads the preview aloud on demand using Android TextToSpeech.
- No notification content is uploaded to the NOVA backend.

## Not included yet
- Floating overlay button.
- Wake phrase / always-listening microphone.
- NOVA cloud chat connection.
- Reply composition or sending.
- App launching, alarms, reminders, charging alerts, or power controls.

Those require separate permission, UX, platform/API and battery design. In particular, Android does not provide ordinary third-party apps with a general ability to power off the phone after charging.

## Build
Open this folder in Android Studio and allow Gradle sync. The project uses Android Gradle Plugin 8.7.3, Kotlin 2.0.21, compile SDK 35, min SDK 26. A Gradle wrapper is not included in this archive.

## Privacy
Notification access is optional and must be explicitly enabled by the device owner in Android settings. This starter stores only the latest notification preview in private app preferences and does not transmit it. Avoid enabling notification access on a device you do not own or administer.
