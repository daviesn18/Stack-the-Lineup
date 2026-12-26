// Continue with Apple or Google in the Android app: the provider's page opens
// in the system browser, then comes back to the app with a one-time code.
//
// The return address reaches the app twice, through the browser session here
// and through the router (app/auth/callback), and either can arrive alone if
// Android closed the app meanwhile. The code works once, so both share one
// attempt to redeem it.

import type { Session } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';

import { OAUTH_CALLBACK, parseOAuthCallback, type OAuthCallback } from './oauthCallback';
import { checkingClient, supabase } from './supabase';

export type Provider = 'apple' | 'google';
export type OAuthError = NonNullable<OAuthCallback['error']>;

const attempts = new Map<string, Promise<OAuthError | null>>();

/** The last trip to the browser was confirmWithApple, whose return the callback page leaves alone. */
let confirming = false;
export const isConfirming = () => confirming;

/** Resolves to an error, or null when signed in or the coach backed out. */
export async function continueWith(provider: Provider): Promise<OAuthError | null> {
  confirming = false;
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider, options: { redirectTo: OAUTH_CALLBACK, skipBrowserRedirect: true },
  });
  if (error || !data.url) return { code: 'start_failed', description: error?.message ?? '' };
  const result = await WebBrowser.openAuthSessionAsync(data.url, OAUTH_CALLBACK);
  return result.type === 'success' ? finishOAuth(parseOAuthCallback(result.url)) : null;
}

export function finishOAuth({ code, error }: OAuthCallback): Promise<OAuthError | null> {
  if (error) return Promise.resolve(error);
  if (!code) return Promise.resolve({ code: 'no_code', description: '' });
  let attempt = attempts.get(code);
  if (!attempt) {
    attempt = supabase.auth.exchangeCodeForSession(code)
      .then(({ error: e }) => (e ? { code: e.code ?? 'exchange_failed', description: 'That sign-in expired. Please try again.' } : null))
      .catch(() => ({ code: 'exchange_failed', description: 'Check your connection and try again.' }));
    attempts.set(code, attempt);
  }
  return attempt;
}

/**
 * Has the signed-in coach confirm with Apple before their account is deleted,
 * for the token that disconnects it. On its own client, so choosing a
 * different Apple Account doesn't switch the app to it.
 */
export async function confirmWithApple(): Promise<Session | 'cancelled' | 'failed'> {
  const client = checkingClient();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'apple', options: { redirectTo: OAUTH_CALLBACK, skipBrowserRedirect: true },
  });
  if (error || !data.url) return 'failed';
  confirming = true;
  const result = await WebBrowser.openAuthSessionAsync(data.url, OAUTH_CALLBACK);
  if (result.type !== 'success') return 'cancelled';
  const back = parseOAuthCallback(result.url);
  if (back.error) return 'cancelled';
  if (!back.code) return 'failed';
  const { data: signedIn, error: failed } = await client.auth.exchangeCodeForSession(back.code);
  return failed || !signedIn.session ? 'failed' : signedIn.session;
}
