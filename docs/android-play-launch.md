# Android on Google Play: launch steps

What's left after the app itself. Steps marked **Nick** need your accounts or passwords.

## 1. Play Console account (Nick)

Decided January 1, 2027: a **personal** account, so no D-U-N-S number.

- **An Android phone is required.** Google makes new personal accounts prove they have one, through the Play Console app: a real phone that isn't rooted, on Android 10 or later. Its help page doesn't mention emulators, so don't count on one.
- Have a government ID ready. The name and address must exactly match the Google payments profile.
- **What the store shows:** legal name, country and developer email. Once the app sells anything, the full address too. The app doesn't sell Pro (step 4), so the address probably isn't shown; Google's pages don't cover web-only sales, so check what Play Console says.
- **Before a public release:** a closed test with at least 12 testers, opted in for 14 days in a row. Someone who leaves and comes back starts over. Google also asks how testers used the app and what they said, so keep notes.
- Then use "Apply for production" on the Dashboard. Google says review usually takes seven days or less.
- The account type can't be edited later.

Google's pages: [testing](https://support.google.com/googleplay/android-developer/answer/14151465), [what's shown](https://support.google.com/googleplay/android-developer/answer/13628312), [phone check](https://support.google.com/googleplay/android-developer/answer/14316361).

## 2. Upload key (Nick, once)

Make the key. It asks for a password and a name:

```bash
mkdir -p ~/keys && keytool -genkeypair -v -keystore ~/keys/stl-upload.jks -alias stl-upload -keyalg RSA -keysize 2048 -validity 10000
```

Then add four lines to `~/.gradle/gradle.properties` (full path, no `~`):

```
STL_UPLOAD_STORE_FILE=/Users/<you>/keys/stl-upload.jks
STL_UPLOAD_STORE_PASSWORD=<password>
STL_UPLOAD_KEY_ALIAS=stl-upload
STL_UPLOAD_KEY_PASSWORD=<password>
```

Keep the key file and password in a password manager. Accept Play App Signing when Play Console offers it: then a lost upload key can be replaced.

## 3. Build

Raise `expo.android.versionCode` in `web/app.json` for every upload after the first, then from `web/`:

```bash
npm run release:android
```

It builds against production (`web/play.env`) and puts the `.aab` in `web/dist-android/`. Only this build sends real analytics; every other Android build sends TelemetryDeck test data.

## 4. Pro

Decided January 1, 2027: the Android app doesn't sell Pro. Coaches buy it on the web, and it works on Android when they sign in to the same account. That needs no Google Play product, no RevenueCat key and no test purchase: leave `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` empty.

The app tells coaches, in words, to go to app.stackthelineup.com/pro. That page signs them in and opens the upgrade screen.

[Google's rules](https://support.google.com/googleplay/android-developer/answer/10281818) for an app that doesn't sell anything itself:

- It may say "go to our website" in words, but not with a link or button.
- It may link to its privacy policy only if that page doesn't lead to buying another way. So the app opens `/privacy?view=app` and `/terms?view=app`, which have no menus.
- The store listing can't send people elsewhere to pay either.
- Emailing coaches a link is fine.

Before the app goes to Google for review:

1. Publish `docs/play-legal/website.patch` on the website, with that day's date as "Last updated". Until then the app's privacy and terms links open the normal pages, with their Pricing menu.
2. Merge this branch before any build goes to testers. The app names app.stackthelineup.com/pro, which doesn't exist until then, and without the phone fixes the Subscribe button is off the screen on a phone.
3. On a phone, open app.stackthelineup.com/pro, sign in with a free account (once by email, once with Apple or Google) and open the payment page.

## 5. Store listing and forms (Nick)

- Text, images and alt text are ready in `docs/play-listing/` (`listing.md`).
- Privacy policy: https://www.stackthelineup.com/privacy
- Account deletion: https://www.stackthelineup.com/delete-account
- App access: the app needs a sign-in, so give reviewers an account with a sample team and Pro.
- Target audience: adults (18 and over). Players' names are entered by coaches; children don't use the app.
- Ads: none.

Data safety answers, from the code and the privacy policy:

| Data | Collected | Why |
|---|---|---|
| Name, email address, user ID | Yes | App functionality, account management |
| Other user content (rosters, lineups, games) | Yes | App functionality |
| Purchase history (Pro status) | Yes | App functionality |
| App interactions (TelemetryDeck) | Yes | Analytics |
| Device or other IDs (notification token) | Yes | App functionality |
| Location, contacts, photos, ads data | No | |

Encrypted in transit: yes. Coaches can ask for deletion: yes. Data shared with third parties: no, only service providers.

## 6. After the first upload

### Make invite links open the app

Until this is done, an invite link opens the website on Android, where joining works too.

1. **Nick:** in Play Console, find the **app signing key certificate** (search Play Console for "app signing") and copy its SHA-256 fingerprint. Not the upload key's: Google signs the app coaches install with its own key.
2. Save this as `web/public/.well-known/assetlinks.json`, with the fingerprint in place of the last value:

   ```json
   [
     {
       "relation": ["delegate_permission/common.handle_all_urls"],
       "target": {
         "namespace": "android_app",
         "package_name": "com.stackthelineup.app",
         "sha256_cert_fingerprints": ["AA:BB:..."]
       }
     }
   ]
   ```

3. Run `npx jest appLinks` from `web/`. It checks the app's name and the fingerprint's format, but can't tell whether it's the right certificate.
4. Merge it so the web app publishes it, then check that `https://app.stackthelineup.com/.well-known/assetlinks.json` shows that text and not the web app.
5. Install the app from Google Play and tap an invite link in a message. Phones that already had the app may need it reinstalled before they notice.

## 7. Later, if Pro is sold through Google Play

The code is ready. Selling makes your full address public on Google Play.

1. **Nick**, Play Console: subscription `stl_pro_yearly`, base plan `annual` (yearly, auto-renewing, $9.99), and a 7-day free trial offer for new customers. The id must start with `stl_pro_`, and can't be changed or reused.
2. **Nick**, RevenueCat: add a Play Store app (`com.stackthelineup.app`), connect it with a Google service account, import the product, attach it to the `pro` entitlement, and add it to the yearly package of the current offering.
3. Paste the public `goog_...` key into `web/play.env`.
4. Publish `docs/play-legal/website-play-billing.patch` (it goes on top of `website.patch`), with that day's date as "Last updated". It has to be live before Pro goes on sale.
5. Put the Google Play payment wording back in the store listing's Pro section.

License testers' purchases are test purchases, which production ignores on purpose: Pro turns on until the app closes, and the account stays Free. Test a whole purchase against staging, or grant testers Pro by hand.
