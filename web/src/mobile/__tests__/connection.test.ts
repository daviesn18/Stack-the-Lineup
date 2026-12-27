import { plainError } from '../connection';

it('explains a lost connection in plain words', () => {
  for (const m of [
    'Error: fetch failed: java.net.UnknownHostException: Unable to resolve host "x.supabase.co": No address associated with hostname',
    'TypeError: Network request failed',
  ]) expect(plainError(m)).toMatch(/^You're not connected/);
});

it('leaves other errors alone', () => {
  expect(plainError('permission denied for table teams')).toBe('permission denied for table teams');
});
