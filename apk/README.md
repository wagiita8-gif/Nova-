# NOVA Android companion

The Android companion source code lives in `companion-android/`. This folder is retained as a pointer for anyone looking for the Android app; it is not a separate application and does not contain a built APK.

See [the companion README](../companion-android/README.md) for implemented functionality, setup instructions, permissions, and platform limitations.

The current companion provides a user-started microphone foreground service, speech-provider wake-phrase recognition, NOVA chat requests, spoken replies, and notification access when explicitly enabled by the user. It does not implement a floating overlay, screen understanding, accessibility-based device control, or an offline always-on hotword engine.

A debug APK can be built manually using the workflow at `.github/workflows/android.yml`. No APK build is being performed as part of the current reliability and documentation work.
