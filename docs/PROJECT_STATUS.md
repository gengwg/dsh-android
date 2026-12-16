# Project status

Updated: 2026-12-16

## Completed

- Native Expo SDK 58 Android client with authentication, workspaces, sessions, chat, approvals, drafts, reconnect handling, and settings.
- Sign-in by scanning DSH's one-time Remote connection QR code (Google code scanner, no camera permission), or with a launch token behind a show/hide control.
- Light-only theme that stays readable when the system is in dark mode.
- QR sign-in errors say which step failed: a code that is not DSH's, a server the phone cannot reach, a used or expired code, or a refused sign-in.
- 18 Jest suites with 116 tests, TypeScript, ESLint, Expo Doctor, production audit, and Android Hermes export passing.
- Real-server acceptance passed for connection, workspace/session creation, assistant responses, restart recovery, and sign-out (1.0.1).
- Tagged releases publish a signed APK and a Play Store AAB. The application ID is `io.github.gengwg.dsh`; 1.0.x builds used the Expo placeholder ID, so they do not update in place.
- `v1.0.2` published with `versionCode 3`; `v1.0.3` prepared with `versionCode 4`, which drops the unused template permissions.
- Open-source readiness complete: MIT license, generated notices embedded in the app, pinned CI actions, security and contribution guides.
- Repository is public at https://github.com/gengwg/dsh-android.

Releases: https://github.com/gengwg/dsh-android/releases

## Planned future work

- End-to-end QR sign-in on a phone against DSH for Linux with Remote access over Tailscale.
- Play Store preparation: Play Console listing, privacy policy, and testing. New personal developer accounts must run a closed test with at least 12 testers for 14 days before production access.
- Crash monitoring and staged rollout preparation for a production launch.
- New features and fixes based on real usage.

## Acceptance infrastructure

The Cloudflare tunnel and dedicated DSH acceptance server were left running after 1.0.1 for future tests; this was not rechecked for 1.0.2 or 1.0.3. Test credentials remain in GitHub Secrets or ignored owner-only local files; no launch tokens, API keys, signing keys, or session logs are committed to the repository.
