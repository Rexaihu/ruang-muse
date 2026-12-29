<div align="center">

# Ruang Muse 1.4.0

**Manage multiple Muse accounts in one Android app — open source, auditable, no middleman server.**

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/yonschpnks/ruang-muse)](https://github.com/yonschpnks/ruang-muse/releases)
[![Platform](https://img.shields.io/badge/Platform-Android%209%2B-green.svg)](#requirements)
[![Permissions](https://img.shields.io/badge/Permissions-2%20only-brightgreen.svg)](#android-permissions)

[Download APK](https://github.com/yonschpnks/ruang-muse/releases/latest) ·
[Features](#features) ·
[Privacy](#privacy) ·
[How to Build](#how-to-build) ·
[Report a Vulnerability](SECURITY.md) ·
[Contributing](CONTRIBUTING.md)

</div>

---

Ruang Muse is an independent Android app for managing several [muse.ai](https://muse.ai) sessions on one device. Each account runs in its own isolated WebView profile, so login sessions never mix.

> **Note:** Ruang Muse is an independent project. It is not an official Muse product and does not use Muse Hub code.

> This fork translates the entire app UI from Indonesian to English. The original Indonesian README is in [README.md](README.md).

## Why Open Source?

Similar hub apps are usually closed source — even though they handle login sessions and user messages. Users are asked to trust them blindly, with no way to check what the app does behind the scenes.

Ruang Muse takes the opposite path:

- **Fully open code.** Anyone can read, audit, and build their own APK from this source.
- **No middleman server.** The app has no backend. All data is stored locally on the user's device.
- **Minimal permissions.** Only two Android permissions, each with a documented reason.
- **GPLv3 license.** Derivatives that are distributed must stay open, so there is no closed version of this code.

Found a security hole? Report it privately via [SECURITY.md](SECURITY.md). Want to help fix it? Read [CONTRIBUTING.md](CONTRIBUTING.md).

## Features

| Feature | Description |
|---|---|
| **Isolated multi-account** | Each Muse account runs in a separate WebView profile; login sessions never mix between accounts. |
| **Dynamic hero** | Five local themes, a 24-hour simulation, and Saver, Balanced, or Full animation. |
| **Appearance & Personalization** | Accent color, HEX code, automatic color from the hero, and light, dark, or system theme. |
| **Keep active** | Open up to four chosen spaces when the app starts. Sleep everything except kept, busy, approval-waiting, or unchecked spaces. |
| **Content Stock** | Manage prompts in folders, search them, and use them as Broadcast drafts. Export and import JSON separately from profile backups. |
| **Team Skills** | JSON import preserves capitalization and spacing differences. Identical entries are skipped. |
| **Task statistics** | Seven-day chart, average duration, and completed/failed task counts per account. |
| **Per-account quota** | Remaining weekly quota, extra tokens, and reset time on the account card. Read passively from that account's own Usage panel; failed reads are shown as-is, never with invented numbers. |
| **Status radar** | Each account's status at a glance: working, done, waiting for approval, sleeping, or unread. Accounts can be sorted by remaining quota. |
| **Monitor Mode** | Several account panels shown at once to watch pending approvals and finished tasks. |
| **Broadcast** | Send one message — including attachments — to several accounts at once, with destination verification before sending. |
| **Skill Transfer** | Move skills between accounts without manual copying. |
| **Notifications** | Pending approvals, finished tasks, and download status. File names can appear in download notifications. |
| **Manual approval** | Auto Approve stays off. Check the profile number and decide one approval in the Approval center. Open Muse for unrecognized cards. |
| **Backup and restore** | Export profile labels, avatars, Skills, and settings. Choose a password to encrypt the file. Login sessions and cookies are not included. |
| **Downloads** | Save files after confirmation. Limit is 20 MiB for Blob/local data or 100 MiB for network downloads. |
| **Update check** | Check the latest version on GitHub from Settings. Installation is manual. |

## Requirements

- Android 9 (API 28) or newer
- A reasonably recent Android System WebView / Chrome (needed for separate profiles)
- An active Muse account

## Installation

Download the latest APK from the [Releases](https://github.com/yonschpnks/ruang-muse/releases/latest) page, then install as usual. Android may ask for permission to install from this source — that is normal for APKs outside the Play Store.

Verify the file with the SHA-256 checksum listed in each release:

```sh
sha256sum Ruang-Muse-*.apk
```

## Privacy

The account list, settings, and local history are stored in the app's private space. The WebView connects to Muse and related services such as Meta authentication. Downloads contact the file provider. The **Check for updates** button contacts the GitHub API. Exported and downloaded files are saved outside the private space, at the chosen destination.

Content Stock and Skill JSON exports are not encrypted. Keep those files somewhere private. Profile restore keeps local Content Stock.

A backup without a password can be read by anyone who gets the file. Use encryption if it contains sensitive data. When **Merging**, profiles are matched by backup ID or email. Profiles without email from two different old files may appear separately. When **Replacing profiles and settings**, local history is deleted and old spaces are closed after saving succeeds. Deleting old login data requires a separate confirmation.

The app stores the following data on the device:

- Profile labels (name and email label typed by the user — not credentials; passwords are never stored, login happens on the muse.ai page)
- Settings, theme, Monitor Mode choices, Content Stock, Skills, and link decisions
- Daily log (max. 3,000 records), session statistics and task durations, approval decisions from the Approval center, and the last 30 Broadcast results (time, status, attachment count — **message content is not stored**)
- Task snippets of max. 110 characters, only if the user enables **Settings → Save task snippets** (default: off)
- Each account's login session, managed by Android System WebView in its own profile

Manifest safeguards: `allowBackup="false"` (data is not included in Android backups) and `usesCleartextTraffic="false"` (plain HTTP is rejected, HTTPS required).

Local data is not additionally encrypted by the app. Anyone holding the unlocked device can read it. History can be deleted via **Settings → Delete activity history**.

## Android Permissions

Only two permissions. No contacts, location, camera, microphone, or storage permission.

| Permission | Reason |
|---|---|
| `INTERNET` | Open Muse, authentication, downloads, and version checks. |
| `POST_NOTIFICATIONS` | Approval, task-finished, and download notifications. Can be turned off in Android settings. |

## How to Build

### Option 1 — Android Studio / Gradle

Requirements: Android Studio with SDK 35, JDK 17, Gradle 8.9, Android Gradle Plugin 8.7.3, AndroidX WebKit 1.12.1.

```sh
gradle :app:assembleDebug
```

### Option 2 — Without Gradle (Linux)

Requirements: JDK 17 or 21, Android Platform 35, Build Tools 35.0.0, `curl`, `zip`, `unzip`, `openssl`, `sha256sum`.

```sh
export ANDROID_HOME=/path/to/android-sdk
bash tools/build.sh
```

The script downloads AndroidX WebKit from Google Maven, verifies its hash, creates a local test key in `.testkeys/`, and produces the APK in `build/`.

> **About the signing key:** the test key is created on your own machine and is not in this repo. An APK signed with a different key cannot overwrite an APK signed with another key — that is an Android rule. Do not share the `.testkeys/` folder and do not use the test key for public releases.

To install a test app alongside the main app, use `bash tools/build-uji.sh`. The test package `id.ruangmuse.hub.uji2` has its own storage. Use `TEST_KEY_DIR` to set the test key location. To update the main app without uninstalling, use `tools/build-pribadi.sh` with the real key via `RELEASE_KEYSTORE`, `RELEASE_KEYPASS` (password file location), and `RELEASE_ALIAS`.

### Testing

Use Node.js, Playwright, Chromium, and JDK 17 or 21. The `CHROMIUM` variable can point to a browser other than `/usr/bin/chromium`.

```sh
bash tools/test.sh
```

The device test `SessionTest.java` requires an empty emulator.

## Known Limitations

- **Camera and microphone do not work yet** inside the page. Attachments are picked through the Android file picker.
- **Depends on the muse.ai layout.** Account markers, chats, and approval cards are read from the page. If the site changes, monitoring may miss things. If a destination cannot be confirmed, sending is locked and the user is directed to send manually.
- **Delivery status.** A message visible in the chat does not guarantee the task succeeded. Check the chat before resending anything uncertain.
- Monitoring stops while the app is in the background or closed.

## License

Ruang Muse is licensed under the [GNU General Public License v3.0](LICENSE).

Third-party assets have their own licenses in `app/src/main/assets/assets/`: [Lucide](https://lucide.dev) icons (ISC), [Inter](https://rsms.me/inter/) font (SIL OFL 1.1), and AndroidX WebKit (Apache-2.0).
