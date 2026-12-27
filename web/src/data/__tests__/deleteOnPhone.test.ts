// Android: nothing is deleted unless Apple confirmed this same account and was disconnected.

import type { User } from '@supabase/supabase-js';

import { deleteAccount } from '../auth';
import { APPLE_CANCELLED, APPLE_FAILED, APPLE_OTHER } from '../deleteAccount';
import { deleteOnPhone } from '../deleteOnPhone';
import { confirmWithApple } from '../oauth';

jest.mock('../auth', () => ({ deleteAccount: jest.fn(async () => null) }));
jest.mock('../oauth', () => ({ confirmWithApple: jest.fn() }));
jest.mock('../supabase', () => ({ supabase: { functions: { invoke: jest.fn() } } }));
const { supabase } = jest.requireMock('../supabase') as { supabase: { functions: { invoke: jest.Mock } } };
const confirm = confirmWithApple as jest.Mock;
const user = (providers: string[]) => ({ id: 'u1', app_metadata: { providers } }) as unknown as User;

beforeEach(() => {
  jest.clearAllMocks();
  supabase.functions.invoke.mockResolvedValue({ error: null });
  confirm.mockResolvedValue({ user: { id: 'u1' }, provider_refresh_token: 'pr', provider_token: 'pa' });
});

test('without Apple it deletes straight away', async () => {
  expect(await deleteOnPhone(user(['google']))).toBeNull();
  expect(confirm).not.toHaveBeenCalled();
  expect(deleteAccount).toHaveBeenCalledTimes(1);
});

test('with Apple it disconnects, then deletes', async () => {
  expect(await deleteOnPhone(user(['apple']))).toBeNull();
  expect(supabase.functions.invoke).toHaveBeenCalledWith('apple-revoke', { body: { refresh_token: 'pr' } });
  expect(deleteAccount).toHaveBeenCalledTimes(1);
});

test.each<[string, unknown, string]>([
  ['backed out', 'cancelled', APPLE_CANCELLED],
  ['failed', 'failed', APPLE_FAILED],
  ['a different Apple Account', { user: { id: 'u2' }, provider_refresh_token: 'pr' }, APPLE_OTHER],
  ['no Apple token', { user: { id: 'u1' } }, APPLE_FAILED],
])('%s: nothing is deleted', async (_, result, message) => {
  confirm.mockResolvedValue(result);
  expect(await deleteOnPhone(user(['email', 'apple']))).toBe(message);
  expect(deleteAccount).not.toHaveBeenCalled();
});

test('the revoke failed: nothing is deleted', async () => {
  supabase.functions.invoke.mockResolvedValue({ error: new Error('502') });
  expect(await deleteOnPhone(user(['apple']))).toBe(APPLE_FAILED);
  expect(deleteAccount).not.toHaveBeenCalled();
});
