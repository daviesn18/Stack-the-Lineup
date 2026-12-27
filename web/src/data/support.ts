// Support contact for the web (iOS Settings › Support). The build id comes
// from the commit Cloudflare Workers Builds deployed (metro.config.js copies
// WORKERS_CI_COMMIT_SHA into EXPO_PUBLIC_BUILD_COMMIT); local builds have none.
//
// The email body carries only what helps debug: the build, the browser and
// the host. No team or player data, since rosters are about minors.

import { Linking } from 'react-native';

export const SUPPORT_EMAIL = 'support@stackthelineup.com';

/** Short commit of this build, or '' when it wasn't built by Cloudflare. */
export const BUILD_COMMIT = (process.env.EXPO_PUBLIC_BUILD_COMMIT ?? '').slice(0, 7);

/** "Web build abc1234", or "Web development build" off CI. */
export function buildLabel(commit: string = BUILD_COMMIT): string {
  return commit ? `Web build ${commit}` : 'Web development build';
}

/** Opens the coach's mail app with a support email addressed and filled in. */
export function openSupportEmail(): void {
  const userAgent = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'unknown';
  const host = typeof window !== 'undefined' && window.location ? window.location.host : 'unknown';
  void Linking.openURL(supportMailto({ userAgent, host }));
}

export function supportMailto({ commit = BUILD_COMMIT, userAgent, host }: { commit?: string; userAgent: string; host: string }): string {
  const body = [
    '',
    '',
    '— Please keep this so we can help —',
    buildLabel(commit),
    `Site: ${host}`,
    `Browser: ${userAgent}`,
  ].join('\n');
  return mailto('Stack the Lineup web support', body);
}

/** The Android app's support email. */
export function phoneSupportMailto({ version, android, model }: { version: string; android: string; model: string }): string {
  return mailto('Stack the Lineup Android support', [
    '', '', '— Please keep this so we can help —', `Android app ${version}`, `Android ${android}`, `Phone: ${model}`,
  ].join('\n'));
}

const mailto = (subject: string, body: string) =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
