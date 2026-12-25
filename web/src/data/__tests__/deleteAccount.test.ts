// Nothing is deleted unless Apple confirmed this same account and was disconnected.

import { deleteAccount } from '../auth';
import { APPLE_CANCELLED, APPLE_FAILED, APPLE_OTHER, finishAppleDelete, usesApple } from '../deleteAccount';

jest.mock('../auth', () => ({ deleteAccount: jest.fn(async () => null) }));
jest.mock('../supabase', () => ({
  supabase: { auth: { getSession: jest.fn(), getUser: jest.fn() }, functions: { invoke: jest.fn() } },
}));
const { supabase } = jest.requireMock('../supabase') as { supabase: { auth: Record<string, jest.Mock>; functions: { invoke: jest.Mock } } };
const back = { userId: 'u1', accessToken: 's2', token: { token: 'pr', hint: 'refresh_token' as const } };

beforeEach(() => {
  jest.clearAllMocks();
  supabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
  supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  supabase.functions.invoke.mockResolvedValue({ error: null });
});

test('disconnects Apple, then deletes', async () => {
  expect(await finishAppleDelete(back)).toBeNull();
  expect(supabase.functions.invoke).toHaveBeenCalledWith('apple-revoke', { body: { refresh_token: 'pr' } });
  expect(deleteAccount).toHaveBeenCalledTimes(1);
});

test.each<[string, () => typeof back | { userId: string; accessToken: null; token: null }, string]>([
  ['cancelled', () => ({ userId: 'u1', accessToken: null, token: null }), APPLE_CANCELLED],
  ['a different Apple Account', () => { supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'u2' } }, error: null }); return back; }, APPLE_OTHER],
  ['the revoke failed', () => { supabase.functions.invoke.mockResolvedValue({ error: new Error('502') }); return back; }, APPLE_FAILED],
  ['no Apple token', () => ({ ...back, token: null }) as unknown as typeof back, APPLE_FAILED],
])('%s: nothing is deleted', async (_, setUp, message) => {
  expect(await finishAppleDelete(setUp())).toBe(message);
  expect(deleteAccount).not.toHaveBeenCalled();
});

test('signed in as someone else since: nothing is deleted', async () => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u3' } } } });
  expect(await finishAppleDelete(back)).toMatch(/different account/);
  expect(deleteAccount).not.toHaveBeenCalled();
});

test('knows an account that uses Apple', () => {
  expect(usesApple({ app_metadata: { provider: 'email', providers: ['email', 'apple'] } })).toBe(true);
  expect(usesApple({ app_metadata: { provider: 'apple' } })).toBe(true);
  expect(usesApple({ app_metadata: { provider: 'google', providers: ['google'] } })).toBe(false);
  expect(usesApple(null)).toBe(false);
});
