# Privacy policy

Updated: 2026-12-16

DSH Android is an open-source client for a DeepSeek Harness (DSH) server that you run or have access to. This policy covers the app itself.

## What the app sends, and where

The app talks only to the DSH server you sign in to. Your prompts, messages, approvals, answers and session data go to that server and are handled by it, not by the app's developer. The developer runs no server for this app and receives none of your data.

The app contains no analytics, advertising, or crash-reporting code.

## What the app stores on your device

- Sign-in cookies for your DSH server.
- The workspace you last selected.
- Unsent message drafts, per session.

These are stored encrypted with the Android Keystore through Expo Secure Store and are excluded from Android backups. Signing out deletes the saved cookies. Uninstalling the app deletes everything it stored. Launch tokens and sign-in QR codes are used once and are not saved.

## Camera

Scanning a sign-in QR code uses the Google code scanner, which runs in Google Play services. The app does not have camera permission and never receives camera images, only the text of the scanned code. Google's handling of the scanner is covered by Google's own privacy terms.

## Children

The app is a developer tool and is not directed at children.

## Changes and contact

Changes to this policy are published in this file in the [project repository](https://github.com/gengwg/dsh-android). For privacy questions or reports, open an issue there, or report privately through [GitHub Security Advisories](https://github.com/gengwg/dsh-android/security/advisories/new).
