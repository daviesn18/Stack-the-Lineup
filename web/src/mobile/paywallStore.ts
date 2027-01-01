// Which Pro feature the paywall was opened from, so any screen can open it.

import { useSyncExternalStore } from 'react';

import type { ProFeature } from '@/workbench/proGate';

let source: ProFeature | null = null;
const listeners = new Set<() => void>();

export function setPaywall(next: ProFeature | null): void {
  source = next;
  listeners.forEach((l) => l());
}

export const usePaywall = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => source, () => source);
