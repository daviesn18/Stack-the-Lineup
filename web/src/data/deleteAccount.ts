// Deleting the coach's account. When it signs in with Apple, Apple confirms
// first and the apple-revoke function disconnects Stack the Lineup from their
// Apple Account, as on iPhone. If that fails, nothing is deleted.

import type { User } from '@supabase/supabase-js';

import { expectAppleReturn, type AppleReturn, type AppleToken } from './appleConfirm';
import { deleteAccount } from './auth';
import { supabase } from './supabase';
import { SUPPORT_EMAIL } from './support';

export const usesApple = (user: Pick<User, 'app_metadata'> | null | undefined): boolean =>
  (user?.app_metadata.providers as string[] | undefined ?? [user?.app_metadata.provider]).includes('apple');

export const APPLE_CANCELLED = "Apple didn't confirm. Nothing was deleted.";
export const APPLE_OTHER = "That's a different Apple Account from the one you sign in with here. Nothing was deleted.";
export const APPLE_FAILED = `Couldn't disconnect Sign in with Apple, so nothing was deleted. Try again in a moment, or email ${SUPPORT_EMAIL} and we'll delete it for you.`;

/**
 * The web's Delete account. Without Apple it deletes now; with Apple it leaves
 * for Apple, and finishAppleDelete carries on when the page comes back.
 */
export async function startDelete(user: User): Promise<string | null> {
  if (!usesApple(user)) return deleteAccount();
  try { expectAppleReturn(user.id); } catch { return APPLE_FAILED; }
  // Pressing Back from Apple can bring this page back frozen mid-delete; start it fresh.
  window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'apple', options: { redirectTo: window.location.origin } });
  return error ? error.message : null;
}

/** Back from Apple: an error message, or null once the account is gone. */
export async function finishAppleDelete(back: AppleReturn): Promise<string | null> {
  if (!back.accessToken) return APPLE_CANCELLED;
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== back.userId) return "You're signed in to a different account now. Nothing was deleted.";
  const { data: confirmed, error } = await supabase.auth.getUser(back.accessToken);
  if (error || !confirmed.user) return APPLE_FAILED;
  if (confirmed.user.id !== back.userId) return APPLE_OTHER;
  return (await disconnectApple(back.token)) ?? deleteAccount();
}

export async function disconnectApple(apple: AppleToken | null): Promise<string | null> {
  if (!apple) return APPLE_FAILED;
  const { error } = await supabase.functions.invoke('apple-revoke', { body: { [apple.hint]: apple.token } });
  return error ? APPLE_FAILED : null;
}
