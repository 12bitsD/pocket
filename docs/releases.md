# Independent Client Releases

**Pocket Calendar** and **Pocket Notes** are two separate applications with independent versions, tags, and GitHub Releases. Client packages (standalone Web builds and signed Android APKs) are published directly to [GitHub Releases](https://github.com/12bitsD/pocket/releases).

## Release tags

```text
calendar-v<version>
notes-v<version>
```

Example:

```sh
git tag calendar-v0.2.0
git push origin calendar-v0.2.0
```

## Published artifacts

- **`calendar-v<version>`**:
  - `dist/calendar-<version>.zip` — standalone static Web bundle (`apps/calendar/dist`).
  - `dist/pocket-calendar-<version>.apk` — universal v1+v2 signed Android Release APK (`com.pocket.calendar` with Capacitor + Kotlin Direct Boot alarm plugin, R8 + resource shrinking enabled).
  - `dist/pocket-calendar-<version>-arm64-v8a.apk` — `arm64-v8a` ABI split APK (same `versionCode` so in-app update checks stay aligned).
  - Every APK is hard-gated at `<= 5,000,000` bytes by `scripts/build-android-apk.sh`.
- **`notes-v<version>`**:
  - `dist/notes-<version>.zip` — standalone Pocket Papers Web package.
  - `dist/pocket-notes-<version>.apk` — universal v2 signed Android Release APK (`com.pocket.notes`, R8 + resource shrinking enabled).
  - `dist/pocket-notes-<version>-arm64-v8a.apk` — `arm64-v8a` ABI split APK.
  - `dist/pocket-<version>.pyz` (+ `.sha256`) — zero-dependency Pocket CLI.
  - Every APK is hard-gated at `<= 5,000,000` bytes by `scripts/build-android-apk.sh` (strictly under the 20 MB client budget) and capped at 20 MB by the Android in-app updater.
  - In addition, every `main` production deploy (`deploy.yml`) builds `apps/notes` inside `cloud/Dockerfile` and mounts it at `https://<host>/notes/` on `pocket-cloud` (see `docs/notes/architecture.md` §6.1).

## Local packaging

```sh
# Standalone Web zip
bash scripts/package-app.sh calendar 0.2.0

# Signed Android Release APK (uses host JDK 21 + Android SDK or cached Docker builder)
bash scripts/build-android-apk.sh 0.2.0
```

Pushing an app tag runs `npm test` and `npm run check`, packages that app's artifacts into `dist/`, and publishes them to the corresponding GitHub Release without triggering a release for the other app.

## In-app Android update push

After a `calendar-v*` GitHub Release is published, `release.yml` automatically calls `.github/workflows/push-app-update.yml`. Using the existing `production` deploy SSH credentials, it streams the official CI-signed APK into `pocket-cloud`'s `/v1/app/releases` endpoint on the server, authenticating inside the container with its own `POCKET_BOOTSTRAP_KEY` (no secret is printed or copied off the server). Connected Android clients then receive the `APP_UPDATE` WebSocket push immediately. The job shares the `pocket-production` concurrency group with `deploy.yml` so container rebuilds cannot overlap an upload, and it fails unless a post-upload read-back of `/v1/app/latest` (plus `/v1/cli/pocket.pyz` when a Notes CLI is uploaded) matches the pushed version and SHA-256.

To re-push an already published release manually (e.g. after recovering a server), run the **push-app-update** workflow from GitHub Actions (or `gh workflow run push-app-update.yml -f version=<version> -f notes="..."`).
