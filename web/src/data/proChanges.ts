// Tells every screen to read the coach's Pro again, after it was bought or
// restored on this phone, or maybe on the web while the app was in the background.

import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

let version = 0;
/** The coach who bought Pro here since the app opened: Pro straight away, while the account catches up. */
let boughtBy: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function proChanged(buyer?: string): void {
  if (buyer) boughtBy = buyer;
  version += 1;
  listeners.forEach((l) => l());
}

/** Changes whenever Pro should be read again. */
export const useProVersion = () => useSyncExternalStore(subscribe, () => version, () => version);
export const boughtHere = (userId: string | undefined) => !!userId && boughtBy === userId;

/** Reads Pro again each time the coach comes back to the app: they may have just bought it on the web. Returns the undo. */
export function recheckProOnReturn(): () => void {
  const sub = AppState.addEventListener('change', (state) => { if (state === 'active') proChanged(); });
  return () => sub.remove();
}
