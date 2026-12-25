// The one Supabase client. Uses the PUBLISHABLE key; row-level security in the
// database decides what each coach can see (see supabase/migrations).

import './polyfills';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { parseConfirmLink } from './confirmLink';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  throw new Error('Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see .env.example).');
}

/**
 * How this page load arrived, read BEFORE the client consumes the URL: an
 * invite or password-reset email link lands here with `type=invite|recovery`
 * in the hash, and the coach must choose a password before continuing.
 */
export const arrivedVia: 'invite' | 'recovery' | null = (() => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  // Our own links (/auth/confirm?token_hash=…&type=…, see confirmLink).
  const link = parseConfirmLink(window.location.pathname, window.location.search);
  if (link) return link.type === 'invite' || link.type === 'recovery' ? link.type : null;
  // Supabase's verify links, which land with the session in the hash.
  const type = new URLSearchParams(window.location.hash.slice(1)).get('type');
  return type === 'invite' || type === 'recovery' ? type : null;
})();

/**
 * An Apple or Google sign-in that came back with an error (`error_code` /
 * `error_description` in the query or hash), read before the client clears
 * the URL. The common one while sign-ups are off is `signup_disabled`: that
 * Apple or Google account has no Stack the Lineup account yet.
 */
export const oauthError: { code: string; description: string } | null = (() => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  for (const raw of [window.location.search.slice(1), window.location.hash.slice(1)]) {
    const p = new URLSearchParams(raw);
    if (!p.get('error')) continue;
    // Shown once on the sign-in page; a reload shouldn't show it again.
    window.history.replaceState(null, '', window.location.pathname);
    return { code: p.get('error_code') ?? p.get('error') ?? '', description: p.get('error_description') ?? '' };
  }
  return null;
})();

/** Long enough for a slow connection, short enough that one bar of signal doesn't hold up every later save. */
const TIMEOUT_MS = 15_000;

/** Android's fetch waits forever on a connection that has gone quiet. Edge Functions keep their own, longer time. */
const patientFetch: typeof fetch = (input, init) => {
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (address.includes('/functions/v1/')) return fetch(input, init);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  init?.signal?.addEventListener('abort', () => stop.abort());
  return fetch(input, { ...init, signal: stop.signal }).finally(() => clearTimeout(timer));
};

const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;   // supabase-js's own default

/** The sign-in as stored on this device, even when it can't be renewed for want of a connection. */
export async function storedSession(): Promise<Session | null> {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(storageKey)) ?? 'null') as Session | null;
    return s?.refresh_token && s.user?.id ? s : null;
  } catch {
    return null;
  }
}

export const supabase = createClient(url, key, {
  ...(Platform.OS === 'android' ? { global: { fetch: patientFetch } } : {}),
  auth: {
    storage: AsyncStorage,          // localStorage on web, device storage on Android
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
    // Android signs in through the browser and gets back a one-time code that only
    // this app can redeem (see oauth.ts). The web keeps its existing flow.
    flowType: Platform.OS === 'web' ? 'implicit' : 'pkce',
  },
});

/** A second, forgetful client: signs in to check who someone is without touching the app's own session. */
export function checkingClient() {
  const kept = new Map<string, string>();
  return createClient(url!, key!, {
    global: { fetch: patientFetch },
    auth: {
      storage: {
        getItem: (k) => kept.get(k) ?? null,
        setItem: (k, v) => { kept.set(k, v); },
        removeItem: (k) => { kept.delete(k); },
      },
      storageKey: 'stl-checking', autoRefreshToken: false, persistSession: true, detectSessionInUrl: false, flowType: 'pkce',
    },
  });
}

// A backgrounded phone app can't count on timers: refresh the session while in
// front, and stop while away. Browsers handle this inside supabase-js.
if (Platform.OS === 'android') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}
