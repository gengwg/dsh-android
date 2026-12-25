# Play Store listing draft

Source text for the Play Console. Nothing here is submitted automatically.

## Main store listing

**App name** (30 characters max): DSH Android

**Short description** (80 characters max):
Chat with your DeepSeek Harness sessions from your phone.

**Full description:**

DSH Android is an open-source client for a DeepSeek Harness (DSH) server you run or have access to, such as DSH for Linux on your desktop.

- Sign in by scanning the one-time QR code from DSH's Remote connection settings, or with a launch token.
- Pick a workspace, browse and start sessions, and follow responses as they stream.
- Approve or deny tool permissions and answer the agent's questions while you are away from your desk.
- Drafts are kept per session, and the app reconnects after network changes.

The app connects only to the server you choose and has no analytics or ads. You need your own DSH server; the app does nothing on its own.

Not affiliated with DeepSeek. Source code: https://github.com/gengwg/dsh-android

**Category:** Tools
**Privacy policy URL:** https://github.com/gengwg/dsh-android/blob/main/docs/PRIVACY.md
**Contact:** the developer account's email (required by Play; not stored in this repository)

## Facts for the Data safety form

These are facts about the app; choose the form answers in Play Console.

- The developer operates no server and receives no user data.
- Data leaves the device only to the DSH server the user signs in to: prompts, messages, approvals, answers, and authentication cookies, all over HTTPS unless the user turns on the development HTTP option.
- On the device: sign-in cookies, the selected workspace, and drafts, encrypted with Expo Secure Store and excluded from backups. Signing out deletes the cookies; uninstalling deletes everything.
- No analytics, advertising, crash-reporting, or location code.
- The QR scanner runs in Google Play services; the app receives only the decoded text.

## Permissions

From 1.0.3 the app declares only `INTERNET`, `ACCESS_NETWORK_STATE`, and `VIBRATE`; 1.0.2 also declared unused template permissions (overlay, storage up to Android 12, biometric). `INTERNET` and `ACCESS_NETWORK_STATE` are used to reach the DSH server and to reconnect. `VIBRATE` comes from React Native. No camera, microphone, location, or contacts permission is requested.

## Release notes for 1.0.4

- Security: the app no longer follows a redirected live connection, which could send your session to another server.
- Approval cards show the command and the session, or say that the command could not be shown.
- Sign-ins with a launch token survive reconnects and restarts. If you signed in that way, sign in once more after updating.
- A lost connection shows as reconnecting, and drafts, the server address and the chosen workspace are kept correctly.

## Release notes for 1.0.3

- QR sign-in errors say what went wrong, such as a server the phone cannot reach.
- Removes permissions the app never used.

## Release notes for 1.0.2

- Sign in by scanning DSH's one-time QR code.
- Stays readable when the phone is in dark mode.
- New app ID: 1.0.2 installs alongside earlier builds, so sign in again.

## Before production access

New personal developer accounts must run a closed test with at least 12 testers opted in for 14 days in a row before applying for production access. Check the current rule in Play Console.
