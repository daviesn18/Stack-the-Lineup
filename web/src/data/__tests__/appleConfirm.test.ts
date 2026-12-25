// Deleting an account that signs in with Apple: reading the return from Apple.

import { expectAppleReturn, takeAppleReturn } from '../appleConfirm';

const store = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  } as unknown as Storage;
};
const HASH = '#access_token=s1&provider_token=pa&provider_refresh_token=pr&type=bearer';

test('reads the account, session and Apple token, once', () => {
  const s = store();
  expectAppleReturn('u1', s, 0);
  expect(takeAppleReturn('', HASH, s, 1000)).toEqual({ userId: 'u1', accessToken: 's1', token: { token: 'pr', hint: 'refresh_token' } });
  expect(takeAppleReturn('', HASH, s, 1000)).toBeNull();
});

test("an ordinary sign-in is never a deletion", () => {
  expect(takeAppleReturn('', HASH, store())).toBeNull();
});

test('pressing Back deletes nothing, then or later', () => {
  const s = store();
  expectAppleReturn('u1', s, 0);
  expect(takeAppleReturn('', '', s, 1000)).toBeNull();
  expect(takeAppleReturn('', HASH, s, 2000)).toBeNull();
});

test('cancelling at Apple comes back without tokens', () => {
  const s = store();
  expectAppleReturn('u1', s, 0);
  expect(takeAppleReturn('?error=access_denied', '#error=access_denied', s, 1000)).toEqual({ userId: 'u1', accessToken: null, token: null });
});

test('an old request is ignored', () => {
  const s = store();
  expectAppleReturn('u1', s, 0);
  expect(takeAppleReturn('', HASH, s, 16 * 60 * 1000)).toBeNull();
});

test("falls back to Apple's access token, or none", () => {
  const s = store();
  expectAppleReturn('u1', s, 0);
  expect(takeAppleReturn('', '#access_token=s1&provider_token=pa', s, 1)?.token).toEqual({ token: 'pa', hint: 'access_token' });
  expectAppleReturn('u1', s, 0);
  expect(takeAppleReturn('', '#access_token=s1', s, 1)?.token).toBeNull();
});
