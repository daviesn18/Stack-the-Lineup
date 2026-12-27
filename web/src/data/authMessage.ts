// Supabase's sign-in and sign-up errors in coach terms. Same wording as
// AuthErrorWording in AccountSupport.swift.

export function authMessage({ message, code }: { message: string; code?: string }): string {
  if (/invalid login credentials/i.test(message)) return "That email and password don't match. Check both, or reset your password.";
  if (/email not confirmed/i.test(message)) return 'Confirm your email first: open the link we sent you, then sign in here.';
  if (code === 'signup_disabled' || code === 'email_provider_disabled' || /signups? (are )?(not allowed|disabled)/i.test(message)) {
    return "New accounts aren't open right now. Sign in with an account you already have.";
  }
  if (code === 'captcha_failed' || /captcha/i.test(message)) return "We couldn't check that you're not a bot. Check your connection and try again.";
  if (/already registered/i.test(message)) return "There's already an account with that email. Sign in instead, or reset your password.";
  if (/password should be at least/i.test(message)) return 'Choose a longer password: at least 8 characters.';
  if (code === 'weak_password' || /weak/i.test(message)) return 'That password is too easy to guess. Choose a different one.';
  if (code === 'email_address_invalid' || /(invalid|validate).*(email|format)|email.*invalid/i.test(message)) {
    return "That email address doesn't look right. Check it and try again.";
  }
  if (/rate limit|too many|for security purposes/i.test(message)) return 'Too many tries in a row. Wait a minute, then try again.';
  if (/network|failed to fetch|offline|abort/i.test(message)) return "Couldn't reach the server. Check your connection and try again.";
  return `Something went wrong: ${message}`;
}
