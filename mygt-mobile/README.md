# MyGTApp for iPhone and Android

The phone apps are a thin native shell (Capacitor 8.3.5) around the MyGTApp web app at `/my`.
They open a Kim-Fay launcher screen, connect to the CCC server and show MyGTApp full screen.
New screens and fixes in the web app reach the phones at once, with no app update needed.
You only rebuild the app when the server address, icon or name changes.

- **App name:** MyGTApp
- **App ID / bundle ID:** `com.kimfay.mygt`
- **Server address:** `mygt.config.json`, or `MYGT_SERVER_URL` in the cloud build. It is now `http://192.168.10.75:3000`, the office laptop.
- **If the address changes:** use "Change server address" on the launcher's "Can't reach MyGTApp" screen. Any `192.168.x.x`, `10.x.x.x` or `*.kimfay.com` address opens inside the app.

## Three ways to get it onto phones

| | Android | iPhone | Cost | Updates |
|---|---|---|---|---|
| **1. Installable web app** | Chrome → ⋮ → *Add to home screen* | Safari → Share → *Add to Home Screen* | Free | Instant |
| **2. Private company app** | APK sent to reps, or Play *internal testing* | TestFlight (up to 10,000 testers by email) | Apple USD 99/yr, Google USD 25 once | Web changes instant; rebuild for icon/address |
| **3. Public stores** | Google Play | App Store | Same accounts | Store review on each release |

### 1. Installable web app (works today)

Reps open the address in the phone browser on the office Wi-Fi, for example `http://192.168.10.75:3000/my`.
Then they add it to the home screen. It gets the Kim-Fay "MyGT" icon and opens full screen.
Full install with offline support and auto-update prompts needs an HTTPS address (a server with a domain).

### 2. Private company app (recommended next)

**Android, fastest:** run the *Android APK (direct install, pilot)* build in Codemagic and download the `.apk`.
Send it to reps by WhatsApp or email. They tap it and allow "Install unknown apps" once.

**Android via Play internal testing:**
1. Create a Google Play Console account (USD 25 once).
2. Create the app `com.kimfay.mygt` and add reps' Gmail addresses as internal testers.
3. Run *Android release*.
4. Upload the `.aab`, or turn on the `google_play` publishing in `codemagic.yaml`.

**iPhone via TestFlight:**
1. Join the Apple Developer Program as an organisation (USD 99/yr). It needs Kim-Fay's D-U-N-S number.
2. In App Store Connect, create the app with bundle ID `com.kimfay.mygt`.
3. In App Store Connect, go to *Users and Access → Integrations* and create an API key (App Manager role).
4. Add the key to Codemagic as the integration **`kimfay_asc`**.
5. Run *iPhone (TestFlight)*.
6. Invite reps by email in TestFlight. They install the free TestFlight app, then MyGTApp.

   Testers outside your App Store Connect team need a short Apple beta review of the first build.
   Up to 100 people added as App Store Connect users skip it.

TestFlight builds expire after 90 days, so run a new build each quarter.
For a permanent private iPhone app, publish it as a Custom App through Apple Business Manager.

### 3. Public App Store and Google Play

These use the same builds and accounts, plus store listings: screenshots, privacy policy and a demo login for reviewers.

Apple rejects apps that only show a website, and plain-http apps.
So move the CCC to an HTTPS server first and submit from there.
After that, delete the two `NSAllowsLocalNetworking` and `NSAllowsArbitraryLoadsInWebContent` keys in `ios/App/App/Info.plist`.

## Cloud builds (Codemagic; no Mac needed)

1. Put this folder in a private Git repository (GitHub, GitLab or Bitbucket), with this folder as the root.
   `.gitignore` already leaves out `node_modules` and build output.
2. In [codemagic.io](https://codemagic.io), sign up, add the repository, and choose *codemagic.yaml* as the configuration.
3. In *Team settings → Global variables and secrets*, create the group **`mygt`** with `MYGT_SERVER_URL` = the server address.
4. For *Android release*, upload a keystore in *Code signing identities → Android keystores* with the reference **`mygt_keystore`**.
   Codemagic can generate one. Keep a backup: Google needs the same key for every update.
5. Start a build: *android-pilot*, *android-release* or *ios-testflight*.

Codemagic has a free tier with monthly build minutes on its Mac machines. Check the current terms on its pricing page; a build of this app takes a few minutes.

## While the server is on the office laptop

- **The app only works on the office Wi-Fi.** Reps on mobile data see "Can't reach MyGTApp". A server with a domain and HTTPS removes this limit.
- **The laptop's address can change.** It moved from .70 to .75 on 2 Dec. Ask IT to reserve a fixed address for this laptop on the router (a DHCP reservation).
- **Windows can block phones.** The laptop's Wi-Fi is marked *Public*, so Windows Firewall may block phones.
  Set the network to *Private* (Settings → Network → Wi-Fi → Network profile type), or allow Node.js on port 3000 for the office network.
- **The laptop must be on.** It also needs the control room running and must not be asleep during selling hours.

## Changing things

- **Server address:** edit `mygt.config.json` (or the Codemagic variable), run `npm run sync`, and rebuild.
- **Icons and splash:** run `npm run icons`, which redraws every Android, iOS and web-app icon from `www/kimfay-logo.png`. Then run `npm run sync`.
- **Launcher screen:** edit `www/index.html`.
- **Android APK on a Windows PC (optional):** install Android Studio (it brings Java 21 and the Android SDK), then run `npm run android:apk`.
