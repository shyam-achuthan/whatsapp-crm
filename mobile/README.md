# The agent app

An app for Android and iPhone for the people who answer customers. Written in Flutter, and built once per company or brand, with its own name, icon, colours and server.

What agents can do with it is described in [DOCS.md](../DOCS.md#phone-app).

## How it works

- **While the app is open** it keeps one line to the CRM (`/api/events`). New messages, ticks, notes and hand-overs appear by themselves. If the line drops, the app reconnects and reads everything again, so nothing is missed.
- **While the app is closed** the CRM sends alerts through Firebase Cloud Messaging. Tapping one opens the chat.
- It uses the addresses under `/api/app`, which follow the same rules as the website: who may see which chat, the 24-hour window, and no reply sent twice.
- The sign-in and unfinished replies are kept in the phone's own secure storage. Chats are not saved on the phone.

## Try it

You need [Flutter](https://docs.flutter.dev/get-started/install) 3.38 or later, with Android Studio or Xcode, and a running CRM.

```sh
cd mobile
./app.sh run
```

Enter the address of your CRM when it asks:

| Where the app runs | Address |
|---|---|
| iPhone simulator | `localhost:3200` |
| Android emulator | `http://10.0.2.2:3200` |
| A real phone | your domain, such as `crm.yourcompany.com` |

Finished apps connect only over HTTPS on Android, so a phone needs a CRM on a [domain](../SETUP.md#4-go-live-on-whatsapp).

## Make it yours

Copy `brands/default` to `brands/acme` and change `brand.json`. Folders under `brands/` are not added to Git, apart from the two examples.

| Setting | What it does |
|---|---|
| `name` | The name under the icon and on the sign-in page |
| `android_id`, `ios_id` | The app's ID in the stores, such as `com.acme.agents`. It can't change after you publish |
| `server` | The address of your CRM. Leave it empty and people type it when they sign in |
| `icon` | A square PNG of 1024 × 1024, next to `brand.json`. Leave it empty for a plain icon in your colour |
| `colors`, `dark_colors` | Every colour of the app, for light and dark phones |
| `follow_brand_color` | `true` takes the main colour from the brand's settings in the CRM, so one app fits every brand |
| `firebase` | For alerts while the app is closed. See below |

Then build with that folder:

```sh
./app.sh run brands/acme     # try it
./app.sh apk brands/acme     # Android, one file to install
./app.sh aab brands/acme     # Android, for Google Play
./app.sh ipa brands/acme     # iPhone, for the App Store or TestFlight
```

The build stops with a plain message if a colour, ID or address is wrong.

## Alerts while the app is closed

You need a free [Firebase](https://console.firebase.google.com) project, and for iPhones a paid Apple Developer account.

1. In Firebase, add an Android app and an iOS app with the IDs from your `brand.json`.
2. Fill in `firebase` in `brand.json` from **Project settings → General**. In the files Firebase offers:

   | `brand.json` | `google-services.json` | `GoogleService-Info.plist` |
   |---|---|---|
   | `project_id` | `project_id` | `PROJECT_ID` |
   | `sender_id` | `project_number` | `GCM_SENDER_ID` |
   | `android_app_id`, `android_api_key` | `mobilesdk_app_id`, `current_key` | |
   | `ios_app_id`, `ios_api_key` | | `GOOGLE_APP_ID`, `API_KEY` |

   You don't need to add the files themselves.
3. For iPhones, create a push key (APNs) in your Apple Developer account and upload it under **Project settings → Cloud Messaging**. Turn on **Push Notifications** for your app ID.
4. Under **Project settings → Service accounts**, press **Generate new private key**. Put it in the CRM's `.env` on one line, then run `docker compose up -d`:

   ```sh
   echo "FCM_SERVICE_ACCOUNT=$(base64 < key.json | tr -d '\n')" >> .env
   ```

   This key can send alerts to all your phones. Keep it out of Git and delete the downloaded file.
5. Build the app again. In the app, open **Settings**, press **Turn on**, then **Send a test**.

By default an alert says only that a customer needs you. An admin can turn on **Show customer names in phone alerts** under **Settings → Access**.

## Sign the finished app

**Android:** create a key once with `keytool -genkey -v -keystore ~/acme.jks -keyalg RSA -keysize 2048 -validity 10000 -alias app`, then add `android/key.properties`:

```
storeFile=/Users/you/acme.jks
storePassword=…
keyAlias=app
keyPassword=…
```

Keep the key and its password safe: Google Play accepts updates only with the same key. Without this file the build uses a test key, which is fine for trying it on your own phone.

**iPhone:** open `ios/Runner.xcworkspace` in Xcode and choose your team under **Signing & Capabilities**. Xcode writes your team's ID into the project file, so leave that change out of Git.

## Work on it

```sh
./app.sh test
```

This checks the code and runs the tests against a pretend server. They cover signing in, live updates, sending twice, hand-overs, large text, small screens and colour contrast.

`integration_test/app_test.dart` drives the whole app on a simulator against a real server. It sends replies, so use a copy with demo data, never the CRM you work with.

| Path | What |
|---|---|
| `lib/screens` | Sign-in, today, chats, one chat, customers, settings |
| `lib/widgets` | Message bubbles, sheets and shared parts |
| `lib/session.dart` | Who is signed in, and what the screens share |
| `lib/live.dart`, `lib/push.dart` | Live updates and alerts |
| `lib/config.dart`, `lib/theme.dart` | What the brand file decided |
| `tool/brand.dart` | Turns `brand.json` into build settings and icons |
