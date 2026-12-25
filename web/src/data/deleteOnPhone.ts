// Delete account in the Android app. As on the web, an account that signs in
// with Apple is disconnected from Apple first, and if that fails nothing is
// deleted. Here Apple confirms in the browser over the app (see oauth.ts).

import type { User } from '@supabase/supabase-js';

import { appleToken } from './appleConfirm';
import { deleteAccount } from './auth';
import { APPLE_CANCELLED, APPLE_FAILED, APPLE_OTHER, disconnectApple, usesApple } from './deleteAccount';
import { confirmWithApple } from './oauth';

/** An error message, or null once the account is gone. */
export async function deleteOnPhone(user: User): Promise<string | null> {
  if (!usesApple(user)) return deleteAccount();
  const confirmed = await confirmWithApple();
  if (confirmed === 'cancelled') return APPLE_CANCELLED;
  if (confirmed === 'failed') return APPLE_FAILED;
  if (confirmed.user.id !== user.id) return APPLE_OTHER;
  return (await disconnectApple(appleToken(confirmed.provider_refresh_token, confirmed.provider_token))) ?? deleteAccount();
}
