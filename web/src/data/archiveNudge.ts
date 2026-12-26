// When this browser or phone last answered "Not yet" to the archive reminder,
// per team (iOS nudge_dismissed_date). Storage can be missing or blocked, so
// every access is guarded: without it the reminder just comes back sooner.

const key = (teamId: string) => `stl.archiveNudge.${teamId.toUpperCase()}`;
const DAY = 86_400_000;

export function nudgeDismissedAt(teamId: string): number {
  try {
    return Number(globalThis.localStorage?.getItem(key(teamId))) || 0;
  } catch {
    return 0;
  }
}

export function rememberNudgeDismissed(teamId: string, at: number): void {
  try {
    globalThis.localStorage?.setItem(key(teamId), String(at));
  } catch {
    // Storage unavailable: it asks again next visit.
  }
}

/** "Not yet" holds for a day, as on iPhone. */
export const isNudgeQuiet = (dismissedAt: number, now: Date) => dismissedAt > 0 && now.getTime() - dismissedAt < DAY;
