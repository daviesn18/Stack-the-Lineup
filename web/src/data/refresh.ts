// Fetching the latest team when a coach comes back to an open tab, without
// losing what they're doing: it waits its turn behind saves, and a result that
// an edit has overtaken is thrown away and fetched again.

export interface RefreshSteps<T> {
  /** Runs work after every earlier save, and before every later one. */
  inLine(work: () => Promise<void>): Promise<void>;
  /** What's on screen now. */
  current(): T | null;
  /** Whether any edit is still waiting to be saved. */
  unsaved(): boolean;
  load(now: T): Promise<T>;
  show(next: T, before: T): void;
}

const TRIES = 3;

/** Never throws: if the fetch fails, the screen stays as it was until the next return to the tab. */
export async function refreshInLine<T>({ inLine, current, unsaved, load, show }: RefreshSteps<T>): Promise<void> {
  for (let i = 0; i < TRIES; i += 1) {
    let settled = false;
    await inLine(async () => {
      const before = current();
      if (!before) { settled = true; return; }
      let next: T;
      try { next = await load(before); } catch { settled = true; return; }
      // An edit made meanwhile isn't in what was fetched. Its save is next in line, so go again after it.
      if (unsaved() || current() !== before) return;
      settled = true;
      show(next, before);
    });
    if (settled) return;
  }
}

/** Whether two values hold the same data, whatever order their keys are in. */
export const sameData = (a: unknown, b: unknown): boolean => stable(a) === stable(b);

const stable = (v: unknown) => JSON.stringify(v, (_key, x) => (
  x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : x
));
