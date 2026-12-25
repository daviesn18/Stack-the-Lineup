// Deleting an account that signs in with Apple, on the web. Apple requires the
// app to disconnect Sign in with Apple when an account is deleted, and that
// takes a token only a fresh Apple confirmation gives. So the page goes to
// Apple, and comes back with one in the URL.
//
// That return is read and removed BEFORE the Supabase client sees it (see
// appleReturn.ts), so the coach stays signed in as they were. If they confirm
// with a different Apple Account, nothing changes and nothing is deleted.
//
// A note in sessionStorage says this tab asked. Without it, or without tokens
// in the URL (the coach pressed Back), nothing is ever deleted.

const KEY = 'stl.deleteAfterApple';
const LIFETIME_MS = 15 * 60 * 1000;

export interface AppleReturn {
  /** The account being deleted. */
  userId: string;
  /** The Supabase session Apple's confirmation made: proves which account it was for. */
  accessToken: string | null;
  /** Apple's own token, to revoke. */
  token: AppleToken | null;
}

export interface AppleToken { token: string; hint: 'refresh_token' | 'access_token' }

export function expectAppleReturn(userId: string, store: Storage = window.sessionStorage, now = Date.now()) {
  store.setItem(KEY, JSON.stringify({ userId, at: now }));
}

/** Apple's token from a session or URL; the refresh token when there is one. */
export function appleToken(refresh: string | null | undefined, access: string | null | undefined): AppleToken | null {
  if (refresh) return { token: refresh, hint: 'refresh_token' };
  return access ? { token: access, hint: 'access_token' } : null;
}

/** This page load's return from Apple, once: the note is cleared either way. Null when this isn't one. */
export function takeAppleReturn(search: string, hash: string, store: Storage, now = Date.now()): AppleReturn | null {
  const raw = store.getItem(KEY);
  if (!raw) return null;
  store.removeItem(KEY);
  let note: { userId?: unknown; at?: unknown };
  try { note = JSON.parse(raw); } catch { return null; }
  if (typeof note?.userId !== 'string' || typeof note.at !== 'number' || now - note.at > LIFETIME_MS) return null;
  const q = new URLSearchParams(search);
  const h = new URLSearchParams(hash.replace(/^#/, ''));
  if (q.get('error') || h.get('error')) return { userId: note.userId, accessToken: null, token: null };
  const accessToken = h.get('access_token');
  if (!accessToken) return null;
  return { userId: note.userId, accessToken, token: appleToken(h.get('provider_refresh_token'), h.get('provider_token')) };
}
