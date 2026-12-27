import { authMessage } from '../authMessage';

test.each([
  ['Invalid login credentials', undefined, /don't match/],
  ['Email not confirmed', 'email_not_confirmed', /Confirm your email first/],
  ['Signups not allowed for this instance', 'signup_disabled', /aren't open right now/],
  ['Email signups are disabled', 'email_provider_disabled', /aren't open right now/],
  ['User already registered', 'user_already_exists', /already an account/],
  ['Password should be at least 8 characters.', 'weak_password', /at least 8 characters/],
  ['Password is known to be weak and easy to guess, please choose a different one.', 'weak_password', /too easy to guess/],
  ['Unable to validate email address: invalid format', 'validation_failed', /doesn't look right/],
  ['Email address "a@b" is invalid', 'email_address_invalid', /doesn't look right/],
  ['email rate limit exceeded', 'over_email_send_rate_limit', /Wait a minute/],
  ['For security purposes, you can only request this after 42 seconds.', 'over_email_send_rate_limit', /Wait a minute/],
  ['Failed to fetch', undefined, /Check your connection/],
  ['Network request failed', undefined, /Check your connection/],
  ['Aborted', undefined, /Check your connection/],
])('%s', (message, code, expected) => {
  expect(authMessage({ message, code })).toMatch(expected);
});

test('anything else keeps the reason', () => {
  expect(authMessage({ message: 'Database error' })).toBe('Something went wrong: Database error');
});
