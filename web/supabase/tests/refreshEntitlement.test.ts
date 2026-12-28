// The RevenueCat read-and-save step shared by revenuecat-webhook and pro-refresh.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refreshEntitlement, type RefreshDeps } from '../functions/_shared/revenuecat';

const USER = '3f1c2b4a-1111-4222-8333-444455556666';
const account = { revenueCatId: USER, userId: USER };
const lifetime = (sandbox: boolean) => ({
  request_date_ms: Date.parse('2026-12-28T20:15:00Z'),
  subscriber: {
    entitlements: { pro: { expires_date: null, product_identifier: 'com.stackthelineup.pro' } },
    non_subscriptions: { 'com.stackthelineup.pro': [{ store: 'app_store', is_sandbox: sandbox }] },
  },
});

function setup(body: unknown, over: Partial<RefreshDeps> = {}, status = 200) {
  const urls: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const deps: RefreshDeps = {
    apiKey: 'sk_test', allowSandbox: false,
    fetch: async (url) => { urls.push(url); return { ok: status === 200, status, json: async () => body }; },
    apply: async (args) => { writes.push(args); return { data: args.p_is_pro ? 'pro' : 'free', error: null }; },
    ...over,
  };
  return { deps, urls, writes };
}

test('a merged lifetime purchase is saved as Pro with no end date', async () => {
  const { deps, urls, writes } = setup(lifetime(false));
  assert.deepEqual(await refreshEntitlement(account, deps), { ok: true, outcome: 'pro' });
  assert.deepEqual(urls, [`https://api.revenuecat.com/v1/subscribers/${USER}`]);
  assert.deepEqual(writes, [{
    p_user_id: USER, p_is_pro: true, p_expires_at: null, p_store: 'app_store', p_product_id: 'com.stackthelineup.pro',
    p_management_url: null, p_as_of: '2026-12-28T20:15:00.000Z',
  }]);
});

test('a sandbox purchase counts only where sandbox is allowed', async () => {
  const prod = setup(lifetime(true));
  await refreshEntitlement(account, prod.deps);
  assert.equal(prod.writes[0].p_is_pro, false);
  const staging = setup(lifetime(true), { allowSandbox: true });
  await refreshEntitlement(account, staging.deps);
  assert.equal(staging.writes[0].p_is_pro, true);
});

test('RevenueCat being down or unreadable writes nothing', async () => {
  const down = setup({}, {}, 503);
  const r = await refreshEntitlement(account, down.deps);
  assert.ok(!r.ok && r.httpStatus === 502 && r.upstreamStatus === 503);
  const odd = setup({ message: 'nope' });
  const r2 = await refreshEntitlement(account, odd.deps);
  assert.ok(!r2.ok && r2.httpStatus === 502);
  assert.equal(down.writes.length + odd.writes.length, 0);
});

test('a failed save is reported, not swallowed', async () => {
  const { deps } = setup(lifetime(false), { apply: async () => ({ data: null, error: { code: '500', message: 'x' } }) });
  const r = await refreshEntitlement(account, deps);
  assert.ok(!r.ok && r.httpStatus === 500);
});
