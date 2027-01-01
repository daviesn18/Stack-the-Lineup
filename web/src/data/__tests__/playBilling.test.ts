import type { PurchasesPackage } from 'react-native-purchases';

import { playError, playOffer, restorePro } from '../playBilling';

const mockRow = jest.fn();
jest.mock('../supabase', () => ({
  supabase: { from: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: mockRow(), error: null }) }) }) },
}));
jest.mock('react-native-purchases', () => ({
  __esModule: true, default: {},
  PURCHASES_ERROR_CODE: jest.requireActual('@revenuecat/purchases-typescript-internal').PURCHASES_ERROR_CODE,
}));

const period = (iso8601: string) => ({ iso8601 });
const pkg = (freePhase: unknown) => ({
  product: {
    priceString: 'Free', subscriptionPeriod: 'P1Y',
    defaultOption: { freePhase, fullPricePhase: { price: { formatted: '$9.99' }, billingPeriod: period('P1Y') } },
  },
}) as unknown as PurchasesPackage;

test('shows the yearly price, never the free phase, as the price', () => {
  expect(playOffer(pkg({ billingPeriod: period('P1W') }))).toMatchObject({ price: '$9.99', per: 'year', trialDays: 7 });
});

test('offers no trial to a coach Google gives none', () => {
  expect(playOffer(pkg(null)).trialDays).toBeNull();
});

test('backing out is not an error', () => {
  expect(playError({ code: '1' })).toEqual({ kind: 'cancelled' });
  expect(playError({ code: '2', userCancelled: true })).toEqual({ kind: 'cancelled' });
});

test('a slow payment waits rather than fails', () => {
  expect(playError({ code: '20' })).toEqual({ kind: 'pending' });
});

test('says what to do when Google says Pro is already owned', () => {
  expect(playError({ code: '6' })).toMatchObject({ kind: 'failed', message: expect.stringMatching(/Restore/) });
  expect(playError({ code: '7' })).toMatchObject({ kind: 'failed', message: expect.stringMatching(/another Stack the Lineup account/) });
});

test('has something to say about anything else', () => {
  expect(playError(undefined)).toMatchObject({ kind: 'failed' });
  expect(playError(new Error('x'))).toMatchObject({ kind: 'failed' });
});

test('restoring finds Pro bought on iPhone without needing Google Play', async () => {
  mockRow.mockReturnValue({ is_pro: true, expires_at: null, store: 'app_store' });
  expect(await restorePro('A')).toEqual({ kind: 'pro' });
});
