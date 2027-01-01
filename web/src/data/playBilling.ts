// Android: buying Pro through Google Play, with RevenueCat.
//
// The same arrangement as the web (see billing.ts): RevenueCat knows the coach
// by their lower-cased account id, and public.entitlements is the answer every
// app reads. After a purchase this asks the server to read RevenueCat now
// (pro-refresh) instead of waiting for its webhook.

import Purchases, { PURCHASES_ERROR_CODE, type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';

import { ENTITLEMENT_ID, periodWords, readAccountPro, waitForPro } from './billing';
import { proChanged } from './proChanges';
import { supabase } from './supabase';

/** RevenueCat's public Google Play key (goog_…). Unset turns buying off. */
const KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';
export const playAvailable = KEY.length > 0;

/** The account RevenueCat was last set up for, as the app knows it. */
let coach: string | null = null;
let configured = false;
let ready: Promise<unknown> = Promise.resolve();

const active = (info: CustomerInfo) => ENTITLEMENT_ID in info.entitlements.active;

/**
 * Sets RevenueCat up for the signed-in coach. Done at sign-in rather than when
 * the paywall opens, so a purchase that was cut off, or approved later, is
 * finished the next time the app runs (Google refunds one left unfinished).
 */
export function startBilling(userId: string): void {
  if (!playAvailable || coach === userId) return;
  coach = userId;
  const appUserID = userId.toLowerCase();
  if (!configured) {
    configured = true;
    // Always with an account id, so RevenueCat never makes an anonymous customer to merge.
    Purchases.configure({ apiKey: KEY, appUserID });
    Purchases.addCustomerInfoUpdateListener((info) => { void catchUp(info); });
  } else {
    ready = Purchases.logIn(appUserID);
    ready.catch(() => { coach = null; });   // tried again the next time it's needed
  }
}

/** A purchase RevenueCat knows about and the account doesn't yet, such as one approved after the app closed. */
async function catchUp(info: CustomerInfo): Promise<void> {
  const userId = coach;
  if (!userId || !active(info)) return;
  try {
    await ready;
    // Not while RevenueCat is still on the coach who was signed in before.
    if ((await Purchases.getAppUserID()) !== userId.toLowerCase()) return;
    const pro = await readAccountPro();
    if (pro && !pro.isPro) await tellServer();
  } catch { /* the next start tries again */ }
}

/** Has the server read RevenueCat now. Its answer lands in the coach's entitlements row. */
async function tellServer(): Promise<void> {
  try { await supabase.functions.invoke('pro-refresh', { method: 'POST' }); } catch { /* the webhook does the same, a little later */ }
  proChanged();
}

async function forCoach(userId: string): Promise<void> {
  if (coach !== userId) startBilling(userId);
  await ready;
}

export interface PlayOffer { pkg: PurchasesPackage; price: string; per: string | null; trialDays: number | null }

/** Pure: what the paywall shows for a package. Google leaves out a free trial this coach can't have. */
export function playOffer(pkg: PurchasesPackage): PlayOffer {
  const { product } = pkg;
  const option = product.defaultOption;
  return {
    pkg,
    price: option?.fullPricePhase?.price.formatted ?? product.priceString,
    per: periodWords(option?.fullPricePhase?.billingPeriod.iso8601 ?? product.subscriptionPeriod).per,
    trialDays: periodWords(option?.freePhase?.billingPeriod.iso8601).days,
  };
}

/** The yearly plan, or null when RevenueCat has none for Google Play. Throws when it can't be loaded. */
export async function loadPlayOffer(userId: string): Promise<PlayOffer | null> {
  if (!playAvailable) return null;
  await forCoach(userId);
  const { current } = await Purchases.getOfferings();
  const pkg = current?.annual ?? current?.availablePackages[0];
  return pkg ? playOffer(pkg) : null;
}

export type PlayResult =
  | { kind: 'pro' }
  | { kind: 'cancelled' }
  /** Restore found nothing to bring back. */
  | { kind: 'nothing' }
  /** Waiting on a slow payment or a parent's approval. */
  | { kind: 'pending' }
  | { kind: 'failed'; message: string };

/** Pure: what went wrong, in words a coach can act on. */
export function playError(e: unknown): PlayResult {
  const { code, userCancelled } = (e ?? {}) as { code?: string; userCancelled?: boolean | null };
  if (userCancelled || code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return { kind: 'cancelled' };
  switch (code) {
    case PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR: return { kind: 'pending' };
    case PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR:
      return { kind: 'failed', message: 'This Google account already has Pro. Tap Restore purchase to use it here.' };
    case PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR:
      return { kind: 'failed', message: 'This purchase belongs to another Stack the Lineup account. Sign in to that one to use it.' };
    case PURCHASES_ERROR_CODE.NETWORK_ERROR: case PURCHASES_ERROR_CODE.OFFLINE_CONNECTION_ERROR:
      return { kind: 'failed', message: "Couldn't reach Google Play. Check your connection and try again." };
    case PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR:
      return { kind: 'failed', message: "This phone can't buy from Google Play. Check that you're signed in to the Play Store." };
    default: return { kind: 'failed', message: "Google Play couldn't finish this. Try again in a moment." };
  }
}

/** RevenueCat says Pro: unlock now, and let the account catch up behind it. */
function unlock(userId: string): PlayResult {
  proChanged(userId);
  void tellServer().then(() => waitForPro()).then(() => proChanged());
  return { kind: 'pro' };
}

export async function buyPro(userId: string, offer: PlayOffer): Promise<PlayResult> {
  try {
    await forCoach(userId);
    // Pro may have arrived from the iPhone or the web since the paywall opened. Never sell it twice.
    if ((await readAccountPro())?.isPro) { proChanged(); return { kind: 'pro' }; }
    const { customerInfo } = await Purchases.purchasePackage(offer.pkg);
    return active(customerInfo) ? unlock(userId) : { kind: 'pending' };
  } catch (e) {
    return playError(e);
  }
}

/** Brings back Pro: from the account if it was bought anywhere else, or from this phone's Google account. */
export async function restorePro(userId: string): Promise<PlayResult> {
  try {
    // First, because it needs nothing from Google: a coach who pays on iPhone may not have Play set up.
    if ((await readAccountPro())?.isPro) { proChanged(); return { kind: 'pro' }; }
    await forCoach(userId);
    return active(await Purchases.restorePurchases()) ? unlock(userId) : { kind: 'nothing' };
  } catch (e) {
    return playError(e);
  }
}
