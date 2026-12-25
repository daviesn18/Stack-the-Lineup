// What apple-revoke accepts (no database needed).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { revokeRequest } from '../functions/_shared/appleRevoke';

test("the iPhone's one-time code", () => {
  assert.deepEqual(revokeRequest({ authorization_code: 'c1' }), { from: 'app', code: 'c1' });
});

test("a browser's token, the refresh token first", () => {
  assert.deepEqual(revokeRequest({ refresh_token: 'r', access_token: 'a' }), { from: 'browser', token: 'r', hint: 'refresh_token' });
  assert.deepEqual(revokeRequest({ access_token: 'a' }), { from: 'browser', token: 'a', hint: 'access_token' });
});

test('nothing usable is refused', () => {
  for (const body of [null, 'x', {}, { authorization_code: '' }, { refresh_token: 5 }, { access_token: 'x'.repeat(5000) }]) {
    assert.equal(revokeRequest(body), null);
  }
});
