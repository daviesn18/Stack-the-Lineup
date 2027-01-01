// Pro on Android: read from the account, as everywhere else. It's bought in
// Paywall.tsx.

import { useIsPro } from '@/data/auth';
import { gate, type GateContext, type GateState, type ProFeature } from '@/workbench/proGate';

/** `demo` (the development-only sample team) counts as Pro. */
export function useMobileGate(demo?: boolean): (feature: ProFeature, ctx?: GateContext) => GateState {
  const isPro = useIsPro();
  const entitlement = demo ? 'pro' : isPro === undefined ? 'loading' : isPro ? 'pro' : 'free';
  return (feature, ctx) => gate(feature, entitlement, ctx);
}
