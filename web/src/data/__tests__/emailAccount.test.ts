import { createAccount, resendConfirmation, signInWithEmail } from '../emailAccount';
import { supabase } from '../supabase';

let mockInvite: string | null = null;
jest.mock('../pendingInvite', () => ({ METADATA_KEY: 'pending_invite', waitingInvite: () => mockInvite }));
jest.mock('../supabase', () => ({ supabase: { auth: { signUp: jest.fn(), signInWithPassword: jest.fn(), resend: jest.fn() } } }));

const auth = supabase.auth as unknown as Record<'signUp' | 'signInWithPassword' | 'resend', jest.Mock>;
beforeEach(() => { mockInvite = null; jest.clearAllMocks(); });

test('a new account waits for the email link, with the address trimmed', async () => {
  auth.signUp.mockResolvedValue({ data: { user: {}, session: null }, error: null });
  expect(await createAccount(' coach@example.com ', 'longenough')).toEqual({ kind: 'confirm' });
  expect(auth.signUp).toHaveBeenCalledWith({ email: 'coach@example.com', password: 'longenough', options: { data: {} } });
});

test('a waiting team invite goes on the account', async () => {
  mockInvite = 'ab12';
  auth.signUp.mockResolvedValue({ data: { user: {}, session: null }, error: null });
  await createAccount('coach@example.com', 'longenough');
  expect(auth.signUp.mock.calls[0][0].options).toEqual({ data: { pending_invite: 'ab12' } });
});

test('signed in straight away when the project confirms by itself', async () => {
  auth.signUp.mockResolvedValue({ data: { user: {}, session: {} }, error: null });
  expect(await createAccount('coach@example.com', 'longenough')).toEqual({ kind: 'signedIn' });
});

test('signing in before confirming asks for the email link, other errors explain themselves', async () => {
  auth.signInWithPassword.mockResolvedValue({ error: { message: 'Email not confirmed', code: 'email_not_confirmed' } });
  expect(await signInWithEmail('coach@example.com', 'x')).toEqual({ kind: 'confirm' });
  auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } });
  expect(await signInWithEmail('coach@example.com', 'x')).toEqual({ kind: 'failed', message: expect.stringMatching(/don't match/) });
  auth.signInWithPassword.mockResolvedValue({ error: null });
  expect(await signInWithEmail('coach@example.com', 'x')).toEqual({ kind: 'signedIn' });
});

test('resending uses the sign-up email', async () => {
  auth.resend.mockResolvedValue({ error: null });
  expect(await resendConfirmation(' coach@example.com')).toBeNull();
  expect(auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'coach@example.com', options: {} });
});

test('the bot check goes with every email request', async () => {
  auth.signUp.mockResolvedValue({ data: { user: {}, session: null }, error: null });
  auth.signInWithPassword.mockResolvedValue({ error: null });
  auth.resend.mockResolvedValue({ error: null });
  await createAccount('c@example.com', 'longenough', 'tok');
  await signInWithEmail('c@example.com', 'x', 'tok');
  await resendConfirmation('c@example.com', 'tok');
  for (const call of [auth.signUp, auth.signInWithPassword, auth.resend]) expect(call.mock.calls[0][0].options.captchaToken).toBe('tok');
});
