# Shenk Native Android

This is the production native Android foundation for Shenk. It uses Kotlin and Jetpack Compose and does not embed either Web application.

`mobile/` remains a frozen Capacitor validation prototype. New Android product work belongs here.

## Completed packages

- Package 0: accepted four-module build, diagnostic Compose shell, CI and debug APK.
- Package 1: additive Contract v2 models, v1/v2 compatibility fixtures and Worker validation.
- Package 2: Room local source of truth, transactional outbox, visible conflicts, WorkManager sync, DataStore preferences, Keystore secrets, encrypted migration profiles and SAF business backup.
- Package 3: Today, morning/pre-workout status, measurements and reminders.
- Package 4: continuous calendar, formal records and body trends.
- Package 5: native timer, explicit routine library and confirmed post-workout records.
- Package 6: validated clipboard plan exchange, latest-only undo and weekly feedback.
- Package 7: confirmed-day daily AI review, durable jobs and explicit regeneration.
- Package 8: hardening, accessibility, performance, backup/security and private signed release.

Phase 1 is complete at **9 / 9**. Visual/motion refinement and the September 2026 reliability corrections are accepted. The current source version is `1.0.0-rc.2` / versionCode 12; this is not a claim about today's installed device or deployed services. See [the complete handoff](../docs/agent-handoff-2026-11-05.md) and [latest recorded release evidence](../docs/reliability-correction-2026-09.md).

## Local data boundary

- Business envelopes are stored intact in Room so additive cross-client fields survive round trips.
- Every permitted local business mutation updates the record and outbox in one transaction.
- Dirty local rows cannot be silently replaced by a cloud pull.
- `timer_sessions` remains timer-owned. Record and planning repositories cannot write it.
- Secrets are stored through Android Keystore and are excluded from Room business rows and JSON backup.

See `../docs/android-package2-local-first.md` for schema, retry, conflict, backup and rollback details.

## Prerequisites

- JDK 25
- Android SDK Platform 36 and Build Tools 36.0.0
- An API 36 emulator or Android 16 device for instrumentation tests

## Verification

```text
./gradlew nativeCheck
./gradlew package8FoundationCheck
./gradlew :core:data-sync:assembleDebugAndroidTest
./gradlew --no-parallel :core:data-sync:connectedDebugAndroidTest
./gradlew --no-parallel :app:connectedDebugAndroidTest
```

The debug APK is generated at `app/build/outputs/apk/debug/app-debug.apk`.

Connected app tests above are for an isolated emulator/test device. On the user's production phone, build a separate test application ID first; do not run synthetic app tests against the installed production package. See [the isolation and release runbook](../docs/agent-handoff-runbook-2026-11-05.md). Private distribution additionally requires the external-signing `package8ReleaseCandidateCheck` gate.
