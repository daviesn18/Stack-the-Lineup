// What apple-revoke was asked to revoke, and for which of our Apple clients.
//
//   iPhone       { authorization_code }  from the native sheet: exchanged for a token first
//   web, Android { refresh_token } or { access_token }  Apple's token, which
//                Supabase hands back after a browser sign-in
//
// A token only works with the client it was made for: the app's bundle ID on
// iPhone, the Services ID in a browser.

/** The Services ID browser sign-in uses. Public: it's in Apple's sign-in URL. */
export const APPLE_WEB_CLIENT_ID = 'com.nickdavies.LineupBuilder.web';

export type RevokeRequest =
  | { from: 'app'; code: string }
  | { from: 'browser'; token: string; hint: 'refresh_token' | 'access_token' };

export function revokeRequest(body: unknown): RevokeRequest | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 4096;
  if (text(b.authorization_code)) return { from: 'app', code: b.authorization_code };
  if (text(b.refresh_token)) return { from: 'browser', token: b.refresh_token, hint: 'refresh_token' };
  if (text(b.access_token)) return { from: 'browser', token: b.access_token, hint: 'access_token' };
  return null;
}
