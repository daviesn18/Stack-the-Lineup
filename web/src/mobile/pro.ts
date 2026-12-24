// Pro on Android: read from the account, as everywhere else. There's nothing
// to buy here yet; Play billing comes with the launch work.

import { useIsPro } from '@/data/auth';
import { gate, type GateState, type ProFeature } from '@/workbench/proGate';

/** `demo` (the development-only sample team) counts as Pro. */
export function useMobileGate(demo?: boolean): (feature: ProFeature) => GateState {
  const isPro = useIsPro();
  const entitlement = demo ? 'pro' : isPro === undefined ? 'loading' : isPro ? 'pro' : 'free';
  return (feature) => gate(feature, entitlement);
}
