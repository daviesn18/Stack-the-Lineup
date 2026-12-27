// Accounts with an email and password, shared by the web's and Android's
// sign-in pages. The confirmation email links to the web's /auth/confirm (see
// confirmLink), so a coach who signs up on Android confirms in the browser and
// then signs in on the phone. `token` is the bot check's (useBotCheck).

import { authMessage } from './authMessage';
import { captcha } from './botCheck';
import { METADATA_KEY, waitingInvite } from './pendingInvite';
import { supabase } from './supabase';

export const MIN_PASSWORD = 8;

/** `confirm`: the coach has to open the link in their email first. */
export type EmailResult = { kind: 'signedIn' } | { kind: 'confirm' } | { kind: 'failed'; message: string };

const failed = (error: { message: string; code?: string }): EmailResult =>
  ({ kind: 'failed', message: authMessage(error) });

export async function signInWithEmail(email: string, password: string, token?: string): Promise<EmailResult> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password, options: captcha(token) });
  if (!error) return { kind: 'signedIn' };
  return error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message) ? { kind: 'confirm' } : failed(error);
}

/**
 * Makes the account. A waiting team invite goes on it, as on iOS, so the coach
 * joins wherever they open the email. An address that already has an account
 * also answers `confirm`, and gets no email: the server doesn't say which
 * addresses have accounts, so the page has to cover both.
 */
export async function createAccount(email: string, password: string, token?: string): Promise<EmailResult> {
  const invite = waitingInvite();
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(), password, options: { data: invite ? { [METADATA_KEY]: invite } : {}, ...captcha(token) },
  });
  if (error) return failed(error);
  return { kind: data.session ? 'signedIn' : 'confirm' };
}

/** Sends the confirmation email again. Returns an error message, or null once sent. */
export async function resendConfirmation(email: string, token?: string): Promise<string | null> {
  const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: captcha(token) });
  return error ? authMessage(error) : null;
}
