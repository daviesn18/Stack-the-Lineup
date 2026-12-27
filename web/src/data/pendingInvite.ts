// Merge 4: an invite link opened before the coach was signed in. It waits
// here until they are, so they join without opening the link again:
//
//   * Apple and Google sign-in leave the page and come back to the site's root.
//   * An email sign-up confirms from a link that can open in any browser, so
//     the account carries the token itself (user metadata `pending_invite`,
//     set by emailAccount here and PendingInvite on iOS), read by
//     `inviteFromAccount`.
//
// Kept in localStorage (new tabs see it) for 30 days. The team list hands the
// token to /join (handOffInvite), which joins straight away.

const KEY = 'stl.pendingInvite';
const LIFETIME_MS = 30 * 24 * 3600 * 1000;
export const METADATA_KEY = 'pending_invite';

const store = (): Storage | null => (typeof window === 'undefined' ? null : window.localStorage);

export function rememberInvite(token: string, now = Date.now()) {
  try { store()?.setItem(KEY, JSON.stringify({ token, savedAt: now })); } catch { /* private mode: the coach opens the link again */ }
}

/** The waiting token, once: reading it clears it. Null when there's none or it's older than 30 days. */
export function takeInvite(now = Date.now()): string | null {
  const token = waitingInvite(now);
  try { store()?.removeItem(KEY); } catch { /* nothing to clear */ }
  return token;
}

/** The waiting token, left where it is. */
export function waitingInvite(now = Date.now()): string | null {
  try {
    const raw = store()?.getItem(KEY) ?? null;
    if (!raw) return null;
    const saved = JSON.parse(raw) as { token?: unknown; savedAt?: unknown };
    if (typeof saved.token !== 'string' || typeof saved.savedAt !== 'number') return null;
    return now - saved.savedAt < LIFETIME_MS ? saved.token : null;
  } catch {
    return null;
  }
}

export function forgetInvite() {
  handedOff = null;
  try { store()?.removeItem(KEY); } catch { /* nothing to clear */ }
}

// The team list → /join handoff. In memory, never in the URL: a link someone
// sends (/join/<token>?resume=1 used to do it) must not join a signed-in coach
// without a click (Dec 2026 security review). Only a token this browser saved
// for itself, or its own account carries, gets here.
let handedOff: string | null = null;

/** Marks this browser's own waiting invite as the one the /join page may join without asking. */
export function handOffInvite(token: string) {
  handedOff = token.trim().toLowerCase();
}

/** True when `token` is the invite the team list just handed off. Doesn't clear it (React may ask twice). */
export function isHandedOff(token: string | null): boolean {
  return !!token && handedOff === token.trim().toLowerCase();
}

/** The token an email sign-up left on the account, if any. */
export function inviteFromAccount(metadata: Record<string, unknown> | undefined): string | null {
  const t = metadata?.[METADATA_KEY];
  return typeof t === 'string' && t ? t : null;
}
