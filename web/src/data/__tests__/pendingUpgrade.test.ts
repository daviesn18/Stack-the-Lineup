import { forgetUpgrade, rememberUpgrade, waitingUpgrade } from '../pendingUpgrade';

beforeAll(() => {
  const data = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    },
  };
});
afterAll(() => { delete (globalThis as { window?: unknown }).window; });
beforeEach(forgetUpgrade);

test('waits for the coach to sign in, for an hour', () => {
  expect(waitingUpgrade()).toBe(false);
  rememberUpgrade(1_000);
  expect(waitingUpgrade(2_000)).toBe(true);
  expect(waitingUpgrade(1_000 + 3600 * 1000)).toBe(false);
  forgetUpgrade();
  expect(waitingUpgrade(2_000)).toBe(false);
});

test('does nothing without browser storage', () => {
  const held = (globalThis as { window?: unknown }).window;
  delete (globalThis as { window?: unknown }).window;
  rememberUpgrade();
  expect(waitingUpgrade()).toBe(false);
  (globalThis as { window?: unknown }).window = held;
});
