// Back from Apple to finish deleting an account (see appleConfirm). Loaded
// first, from index.ts: the router copies the page's address as it loads and
// writes it back later, tokens and all, so they have to be gone by then. The
// Supabase client then never sees them and keeps the session it had.

import { Platform } from 'react-native';

import { takeAppleReturn, type AppleReturn } from './appleConfirm';

export const appleReturn: AppleReturn | null = (() => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const back = takeAppleReturn(window.location.search, window.location.hash, window.sessionStorage);
    if (back) window.history.replaceState(null, '', window.location.pathname);
    return back;
  } catch {
    return null;   // no sessionStorage: this tab can't have asked
  }
})();
