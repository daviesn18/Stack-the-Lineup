// Merge 4: an invite opened before signing in waits until the coach is in.

import { forgetInvite, handOffInvite, inviteFromAccount, isHandedOff, rememberInvite, takeInvite, waitingInvite } from '../pendingInvite';

const token = 'ab12'.repeat(16);

beforeAll(() => {
  const data = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    },
  };
});
afterAll(() => { delete (globalThis as { window?: unknown }).window; });
beforeEach(forgetInvite);

test('kept until the coach is signed in, then read once', () => {
  rememberInvite(token);
  expect(takeInvite()).toBe(token);
  expect(takeInvite()).toBeNull();
});

test('looking at the waiting invite leaves it there', () => {
  expect(waitingInvite()).toBeNull();
  rememberInvite(token);
  expect(waitingInvite()).toBe(token);
  expect(takeInvite()).toBe(token);
});

test('dropped after 30 days', () => {
  const t0 = Date.parse('2026-11-24T00:00:00Z');
  rememberInvite(token, t0);
  expect(takeInvite(t0 + 31 * 24 * 3600 * 1000)).toBeNull();
  rememberInvite(token, t0);
  expect(takeInvite(t0 + 29 * 24 * 3600 * 1000)).toBe(token);
});

test('a garbled entry is ignored', () => {
  window.localStorage.setItem('stl.pendingInvite', 'not json');
  expect(takeInvite()).toBeNull();
});

test("an email sign-up's invite is read from the account", () => {
  expect(inviteFromAccount({ pending_invite: token })).toBe(token);
  expect(inviteFromAccount({ pending_invite: null })).toBeNull();
  expect(inviteFromAccount({ pending_invite: '' })).toBeNull();
  expect(inviteFromAccount(undefined)).toBeNull();
});

describe('the team list → /join handoff', () => {
  test('only the token this browser handed off joins without a click, whatever its case', () => {
    expect(isHandedOff('a'.repeat(64))).toBe(false);
    handOffInvite('A'.repeat(64));
    expect(isHandedOff('a'.repeat(64))).toBe(true);
    expect(isHandedOff('b'.repeat(64))).toBe(false);
    expect(isHandedOff(null)).toBe(false);
  });

  test('asking twice still says yes (React may render twice); forgetting clears it', () => {
    handOffInvite('c'.repeat(64));
    expect(isHandedOff('c'.repeat(64))).toBe(true);
    expect(isHandedOff('c'.repeat(64))).toBe(true);
    forgetInvite();
    expect(isHandedOff('c'.repeat(64))).toBe(false);
  });
});
