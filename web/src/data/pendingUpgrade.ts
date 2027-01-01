// A coach who opened /pro before signing in. Apple, Google and the links in our
// emails all come back to the site's root, so this browser remembers, for an
// hour, to take them on to /pro.

const KEY = 'stl.pendingUpgrade';
const LIFETIME_MS = 3600 * 1000;

const store = (): Storage | null => (typeof window === 'undefined' ? null : window.localStorage);

export function rememberUpgrade(now = Date.now()) {
  try { store()?.setItem(KEY, String(now)); } catch { /* private mode: the coach opens /pro again */ }
}

export function waitingUpgrade(now = Date.now()): boolean {
  try {
    const age = now - Number(store()?.getItem(KEY) ?? NaN);
    return age >= 0 && age < LIFETIME_MS;
  } catch {
    return false;
  }
}

export function forgetUpgrade() {
  try { store()?.removeItem(KEY); } catch { /* nothing to clear */ }
}
