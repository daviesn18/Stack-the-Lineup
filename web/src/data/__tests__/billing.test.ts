import { androidSubscriptionWords, billingFor, keepsCharging, offerWords, periodWords, proFromRow, readAccountPro, subscriptionWords } from '../billing';

jest.mock('../supabase', () => ({ supabase: {} }));

const NOW = new Date('2026-11-22T12:00:00Z');

describe('proFromRow', () => {
  it('is free with no row', () => {
    expect(proFromRow(null, NOW)).toEqual({ isPro: false, expiresAt: null, store: null, managementUrl: null, source: null });
  });
  it('is Pro until it expires', () => {
    expect(proFromRow({ is_pro: true, expires_at: '2027-11-22T00:00:00Z', store: 'stripe' }, NOW).isPro).toBe(true);
    expect(proFromRow({ is_pro: true, expires_at: '2026-11-01T00:00:00Z', store: 'stripe' }, NOW).isPro).toBe(false);
  });
  it('treats no expiry as lifetime', () => {
    expect(proFromRow({ is_pro: true, expires_at: null, store: 'app_store' }, NOW).isPro).toBe(true);
  });
  it('drops a store it does not know', () => {
    expect(proFromRow({ is_pro: true, store: 'amazon' }, NOW).store).toBeNull();
  });
});

describe('billingFor', () => {
  const pro = (over: Partial<ReturnType<typeof proFromRow>>) => ({ ...proFromRow({ is_pro: true }, NOW), ...over });
  it('is free when not Pro, whatever the store', () => {
    expect(billingFor(proFromRow({ is_pro: false, store: 'stripe' }, NOW))).toEqual({ kind: 'free' });
  });
  it('sends a web subscriber to the Stripe portal', () => {
    expect(billingFor(pro({ store: 'stripe', expiresAt: '2027-11-22T00:00:00Z', managementUrl: 'https://billing.example/p' })))
      .toEqual({ kind: 'web', renewsOrEnds: '2027-11-22T00:00:00Z', manageUrl: 'https://billing.example/p' });
  });
  it('keeps an App Store subscriber on their iPhone', () => {
    expect(billingFor(pro({ store: 'app_store', expiresAt: '2027-01-01T00:00:00Z', managementUrl: 'https://apps.apple.com/account/subscriptions' })))
      .toMatchObject({ kind: 'app_store', lifetime: false });
  });
  it('knows the lifetime purchase', () => {
    expect(billingFor(pro({ store: 'app_store', expiresAt: null }))).toMatchObject({ kind: 'app_store', lifetime: true });
  });
  it('lets a hand grant win over the store RevenueCat reported', () => {
    expect(billingFor(pro({ source: 'manual', store: 'promotional' }))).toEqual({ kind: 'granted' });
    expect(billingFor(pro({ source: 'manual', store: 'stripe' }))).toEqual({ kind: 'granted' });
  });
  it('treats a promotional grant as granted', () => {
    expect(billingFor(pro({ source: 'revenuecat', store: 'promotional' }))).toEqual({ kind: 'granted' });
  });
});

describe('subscriptionWords', () => {
  it('dates a web subscription', () => {
    expect(subscriptionWords({ kind: 'web', renewsOrEnds: '2027-11-22T12:00:00Z', manageUrl: null }, 'en-US').label)
      .toBe('Pro through November 22, 2027');
  });
  it('never sends an App Store subscriber to Stripe', () => {
    expect(subscriptionWords({ kind: 'app_store', lifetime: false, manageUrl: null }).help).toMatch(/iPhone or iPad/);
    expect(subscriptionWords({ kind: 'app_store', lifetime: true, manageUrl: null }).label).toBe('Pro for life');
  });
});

describe('periodWords', () => {
  it('reads the durations RevenueCat sends', () => {
    expect(periodWords('P1Y')).toEqual({ per: 'year', days: null });
    expect(periodWords('P1M')).toEqual({ per: 'month', days: null });
    expect(periodWords('P7D')).toEqual({ per: '7 days', days: 7 });
    expect(periodWords('P1W')).toEqual({ per: 'week', days: 7 });
    expect(periodWords(null)).toEqual({ per: null, days: null });
    expect(periodWords('nonsense')).toEqual({ per: null, days: null });
  });
});

describe('readAccountPro', () => {
  const { supabase } = jest.requireMock('../supabase') as { supabase: { from: jest.Mock } };
  const query = (result: unknown) => ({ select: jest.fn(() => ({ maybeSingle: jest.fn(async () => result) })) });

  it('reads the RevenueCat columns', async () => {
    supabase.from = jest.fn(() => query({ data: { is_pro: true, store: 'stripe', management_url: 'https://p' }, error: null }));
    expect(await readAccountPro()).toMatchObject({ isPro: true, store: 'stripe', managementUrl: 'https://p' });
  });

  it('falls back to the base columns on a database without them', async () => {
    supabase.from = jest.fn()
      .mockReturnValueOnce(query({ data: null, error: { code: '42703', message: 'column entitlements.store does not exist' } }))
      .mockReturnValueOnce(query({ data: { is_pro: true, expires_at: null, source: 'manual' }, error: null }));
    expect(await readAccountPro()).toMatchObject({ isPro: true, store: null, source: 'manual' });
  });

  it('returns null on any other error, so the last answer stands', async () => {
    supabase.from = jest.fn(() => query({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }));
    expect(await readAccountPro()).toBeNull();
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });
});

test('which subscriptions go on charging after the account is deleted', () => {
  expect(keepsCharging({ kind: 'web', renewsOrEnds: null, manageUrl: null })).toBe(true);
  expect(keepsCharging({ kind: 'app_store', lifetime: false, manageUrl: null })).toBe(true);
  expect(keepsCharging({ kind: 'other', manageUrl: null })).toBe(true);
  expect(keepsCharging({ kind: 'app_store', lifetime: true, manageUrl: null })).toBe(false);
  expect(keepsCharging({ kind: 'granted' })).toBe(false);
  expect(keepsCharging({ kind: 'free' })).toBe(false);
});

test('the paywall leads with the free trial, only for a coach who gets one', () => {
  expect(offerWords({ price: '$9.99', per: 'year', trialDays: 7 })).toEqual({
    button: 'Start 7-day free trial',
    line: '7 days free, then $9.99 a year. Renews automatically. Cancel any time from Account.',
  });
  expect(offerWords({ price: '$9.99', per: 'year', trialDays: null })).toEqual({ button: 'Subscribe · $9.99 a year', line: null });
});

test('Google Play: manages there, warns before deleting, and always says it renews', () => {
  const row = proFromRow({ is_pro: true, expires_at: '2027-11-22T00:00:00Z', store: 'play_store' }, NOW);
  const billing = billingFor(row);
  expect(billing).toEqual({ kind: 'play_store', manageUrl: 'https://play.google.com/store/account/subscriptions' });
  expect(keepsCharging(billing)).toBe(true);
  expect(subscriptionWords(billing).label).toMatch(/Google Play/);
  expect(offerWords({ price: '$9.99', per: 'year', trialDays: null }, 'play').line).toBe('Renews automatically. Cancel any time in Google Play.');
  expect(offerWords({ price: '$9.99', per: 'year', trialDays: 7 }, 'play').line).toBe('7 days free, then $9.99 a year. Renews automatically. Cancel any time in Google Play.');
});

describe('the Android app, where only Google Play may be linked to', () => {
  const MANAGE = 'https://pay.example.com/manage';
  const row = (store: string) => billingFor(proFromRow({ is_pro: true, expires_at: '2027-11-22T00:00:00Z', store, management_url: MANAGE }, NOW));

  it('says where to get Pro when the app does not sell it, with nothing to open', () => {
    const free = androidSubscriptionWords({ kind: 'free' }, false);
    expect(free.help).toContain('on our website, app.stackthelineup.com/pro');
    expect(free.manageUrl).toBeNull();
    expect(androidSubscriptionWords({ kind: 'free' }, true).help).not.toContain('website');
  });
  it('never opens a page that could take a payment outside Google Play', () => {
    for (const store of ['stripe', 'app_store', 'amazon']) expect(androidSubscriptionWords(row(store), false).manageUrl).toBeNull();
    expect(androidSubscriptionWords(row('stripe'), false).help).toContain('sign in at app.stackthelineup.com');
    expect(androidSubscriptionWords(row('play_store'), false).manageUrl).toBe(MANAGE);
  });
});
