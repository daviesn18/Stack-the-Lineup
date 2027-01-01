// Invite links open the Android app only when app.json claims them and the
// website's assetlinks.json names the same app. Android ignores a wrong file
// without saying so, so it's checked here.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { INVITE_HOST } from '../sharing';

jest.mock('../supabase', () => ({ supabase: {} }));

const web = path.resolve(__dirname, '../../..');
const { android } = JSON.parse(readFileSync(path.join(web, 'app.json'), 'utf8')).expo;
const file = path.join(web, 'public/.well-known/assetlinks.json');

it('the Android app claims invite links, and nothing else on the site', () => {
  const claims = android.intentFilters.filter((f: { autoVerify?: boolean }) => f.autoVerify).flatMap((f: { data: unknown[] }) => f.data);
  expect(claims).toEqual([{ scheme: 'https', host: INVITE_HOST, pathPrefix: '/join/' }]);
});

// The file can't exist until Google Play has made the signing certificate (docs/android-play-launch.md, step 6).
(existsSync(file) ? it : it.skip)('assetlinks.json names this app and a real certificate', () => {
  const statements = JSON.parse(readFileSync(file, 'utf8'));
  expect(statements).toHaveLength(1);
  expect(statements[0].relation).toEqual(['delegate_permission/common.handle_all_urls']);
  expect(statements[0].target).toMatchObject({ namespace: 'android_app', package_name: android.package });
  const prints: string[] = statements[0].target.sha256_cert_fingerprints;
  expect(prints.length).toBeGreaterThan(0);
  for (const p of prints) expect(p).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
