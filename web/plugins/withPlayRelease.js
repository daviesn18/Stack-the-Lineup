// Android: what a Google Play release needs from the generated project.
//
// Signing. Release builds are signed with the upload key when its four values
// are in ~/.gradle/gradle.properties (never in this repo, which is public):
//   STL_UPLOAD_STORE_FILE, STL_UPLOAD_STORE_PASSWORD, STL_UPLOAD_KEY_ALIAS,
//   STL_UPLOAD_KEY_PASSWORD
// Without them a release build still works on an emulator, signed with the
// debug key, which Google Play refuses. scripts/release-android.mjs checks.
//
// Launch mode. Expo makes the app singleTask, which closes Google Play's
// payment sheet when a coach leaves for their bank's app and comes back.
// RevenueCat needs singleTop (or standard) for purchases to survive that.

const { AndroidConfig, withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

const DEBUG_SIGNED = /(release \{\s*(?:\/\/[^\n]*\s*)*)signingConfig signingConfigs\.debug/;
const SIGNING_CONFIGS = /signingConfigs \{\n/;

const upload = `signingConfigs {
        if (findProperty('STL_UPLOAD_STORE_FILE')) {
            upload {
                storeFile file(findProperty('STL_UPLOAD_STORE_FILE'))
                storePassword findProperty('STL_UPLOAD_STORE_PASSWORD')
                keyAlias findProperty('STL_UPLOAD_KEY_ALIAS')
                keyPassword findProperty('STL_UPLOAD_KEY_PASSWORD')
            }
        }
`;

function signed(gradle) {
  if (gradle.includes('STL_UPLOAD_STORE_FILE')) return gradle;
  // Throws when the template changes, so an Expo update can't quietly go back to the debug key.
  if (!DEBUG_SIGNED.test(gradle) || !SIGNING_CONFIGS.test(gradle)) throw new Error("withPlayRelease: app/build.gradle isn't laid out as expected.");
  return gradle
    .replace(DEBUG_SIGNED, "$1signingConfig findProperty('STL_UPLOAD_STORE_FILE') ? signingConfigs.upload : signingConfigs.debug")
    .replace(SIGNING_CONFIGS, () => upload);
}

module.exports = function withPlayRelease(config) {
  config = withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = signed(mod.modResults.contents);
    return mod;
  });
  return withAndroidManifest(config, (mod) => {
    AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults).$['android:launchMode'] = 'singleTop';
    return mod;
  });
};
