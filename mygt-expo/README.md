# MyGTApp: Expo version (Expo Go pilot + APK)

This is a small Expo (React Native) shell. It shows the Kim-Fay launcher, checks the CCC server can be reached,
then opens MyGTApp (`/my`) full screen.

- **Pinned versions:** Expo SDK 58.0.25 and react-native-webview 14.0.1.
- **Server address:** `extra.serverUrl` in `app.json`, now `http://192.168.10.75:3001`.
  It can also be changed on the phone, from the "Can't reach MyGTApp" screen.
- **App ID:** `com.kimfay.mygt`, the same as the Capacitor project in `../mygt-mobile`.

## 1. Try it now in Expo Go (office Wi-Fi only)

1. On the laptop, keep the **"MyGTApp Expo Go"** window open. To restart it, run `npm start` in this folder.
   The window shows a QR code.
2. On the phone, connect to the **office Wi-Fi** and install **Expo Go** from the Play Store or App Store.
3. Open MyGTApp:
   - **Android:** open Expo Go and choose *Scan QR code*, or *Enter URL manually* and type `exp://192.168.10.75:8081`.
   - **iPhone:** scan the QR code with the Camera app and tap the Expo Go banner.
4. Sign in with your MyGTApp email and password.

Expo Go is for testing. It shows Expo's own icon, needs the laptop window running, and reps would need Expo Go installed.
For reps, use the APK in step 2.

## 2. Real Android APK, built in Expo's cloud (no Android tools on the laptop)

You need a free Expo account (expo.dev). In this folder:

```powershell
npx eas-cli login
```
```powershell
npx eas-cli init
```
```powershell
npx eas-cli build -p android --profile preview
```

- `init` links the project to your account and adds a `projectId` to `app.json`.
- The first build asks to create an Android signing key. Answer **Yes** and Expo stores it for you.

After about 10–20 minutes you get a link and a QR code to download `MyGTApp.apk`.
Send that link to reps. They open it, allow "Install unknown apps" once, and install.
It has the Kim-Fay icon and splash, and opens straight into MyGTApp.

The free Expo plan includes a monthly allowance of cloud builds. Check expo.dev/pricing for the current numbers.

## 3. iPhone

```powershell
npx eas-cli build -p ios --profile production
```
```powershell
npx eas-cli submit -p ios
```

These need the Apple Developer Program (USD 99/yr, as Kim-Fay with its D-U-N-S number).
The build command signs in to your Apple account and creates the certificates.
The submit command sends the build to App Store Connect, and from there to TestFlight testers.

## Same limits while the server is on the laptop

- **Office Wi-Fi only.** Phones need to be on the office Wi-Fi.
- **The laptop's address can change.** It moved from .70 to .75 on 2 Dec. Ask IT for a fixed address (a DHCP reservation).
- **Security software can block phones.** Symantec Endpoint Protection on the laptop most likely blocks phones from connecting in. IT needs to allow incoming TCP **3001** (MyGTApp, Power BI copy) and **8081** (Expo Go) from the office Wi-Fi.
  Switch the network to *Private* (Settings → Network → Wi-Fi → Network profile type).
- **Moving to a server.** When the CCC moves to an HTTPS server, change `extra.serverUrl` in `app.json` and build again.
