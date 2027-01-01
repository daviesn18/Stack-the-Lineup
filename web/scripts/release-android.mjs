// Builds the signed app bundle (.aab) to upload to Google Play.
//
//   npm run release:android
//
// Raise android.versionCode in app.json first: Google Play refuses a number it
// has already seen. Settings come from play.env (production), and the signing
// key from ~/.gradle/gradle.properties (see plugins/withPlayRelease.js).

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const web = path.resolve(import.meta.dirname, '..');
const android = path.join(web, 'android');
const stop = (why) => { console.error(`\nNot built. ${why}\n`); process.exit(1); };
const pairs = (file) => Object.fromEntries(readFileSync(file, 'utf8').split('\n')
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));

const gradleFile = path.join(homedir(), '.gradle/gradle.properties');
const gradle = existsSync(gradleFile) ? pairs(gradleFile) : {};
// Gradle's own way to pass a property without the file.
for (const [k, v] of Object.entries(process.env)) if (k.startsWith('ORG_GRADLE_PROJECT_STL_')) gradle[k.slice('ORG_GRADLE_PROJECT_'.length)] = v;
const missing = ['STORE_FILE', 'STORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD'].map((k) => `STL_UPLOAD_${k}`).filter((k) => !gradle[k]);
if (missing.length) stop(`${gradleFile} has no ${missing.join(', ')}.`);
if (!existsSync(gradle.STL_UPLOAD_STORE_FILE)) stop(`There's no upload key at ${gradle.STL_UPLOAD_STORE_FILE}.`);

const settings = pairs(path.join(web, 'play.env'));
const rcKey = settings.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
if (rcKey && !rcKey.startsWith('goog_')) stop("play.env's RevenueCat key isn't a Google Play one (goog_...).");
if (!rcKey) console.log('\nNo RevenueCat key in play.env: this build sends coaches to the website for Pro.\n');

const { expo } = JSON.parse(readFileSync(path.join(web, 'app.json'), 'utf8'));
// These win over .env.local, because Expo never replaces a variable that is already set.
const env = { ...process.env, ...settings, NODE_ENV: 'production' };
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, env, stdio: 'inherit' });

// prebuild rewrites package.json's scripts; put it back whatever happens.
const packageFile = path.join(web, 'package.json');
const packageJson = readFileSync(packageFile);
try {
  run('npx', ['expo', 'prebuild', '-p', 'android', '--clean', '--no-install'], web);
} finally {
  writeFileSync(packageFile, packageJson);
}
// Gradle doesn't notice changed settings, so the next test build would reuse this
// bundle: production, with real analytics. Remove it however this script ends.
const bundleDir = path.join(android, 'app/build/generated/assets/react/release');
process.on('exit', () => rmSync(bundleDir, { recursive: true, force: true }));
run('./gradlew', [':app:bundleRelease'], android);

// A cached or .env.local value here would ship an app that talks to staging.
const bundle = readFileSync(path.join(bundleDir, 'index.android.bundle'));
const servers = new Set(bundle.toString('latin1').match(/[a-z]{20}(?=\.supabase\.co)/g));
const wanted = new URL(settings.EXPO_PUBLIC_SUPABASE_URL).hostname.split('.')[0];
if (servers.size !== 1 || !servers.has(wanted)) stop(`The app would talk to ${[...servers].join(', ') || 'no server'}, not ${wanted}.`);
// Only play.env has this value, so the app has it only if play.env was used.
const mark = settings.EXPO_PUBLIC_ANDROID_BUILD;
if (!mark || !bundle.includes(mark)) stop("The app isn't marked as a Google Play build, so its analytics would all be test data.");
if (rcKey && !bundle.includes(rcKey)) stop("The RevenueCat key didn't make it into the app.");

mkdirSync(path.join(web, 'dist-android'), { recursive: true });
const out = path.join(web, 'dist-android', `stack-the-lineup-${expo.version}-${expo.android.versionCode}.aab`);
copyFileSync(path.join(android, 'app/build/outputs/bundle/release/app-release.aab'), out);
console.log(`\nReady to upload: ${out}`);
