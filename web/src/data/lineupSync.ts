// Lineup saving for the Android app, where the signal comes and goes. The web
// saves straight away and reloads on failure (teamStore); a phone at a field
// can't afford that.
//
// Every lineup change is written to the phone before it's sent. If sending
// fails for want of a connection, it stays on the phone, and later goes on top
// of whatever the lineup has become by then (core/lineupMerge). Only lineup
// changes wait like this. Anything else (adding a player, archiving a game) is
// refused while there are changes waiting, since those can't be merged safely.
//
// No React and no Supabase in here, so all of it can be unit-tested.

import { mergeLineup, sameLineup } from '../core/lineupMerge';
import type { FairPlayConfig, Lineup, Player } from '../core/model';
import { canRetry } from './requestError';

type SyncLineup = Lineup & { id: string };

export interface SyncData {
  lineup: SyncLineup;
  players: Player[];
  team: { fairPlayConfig: FairPlayConfig };
  currentGameId?: string;
}

/** What's kept on the phone: the team as last shown, and its lineup as last known to be saved. */
export interface SavedTeam<D extends SyncData> { data: D; base: SyncLineup }

export interface SyncStatus {
  /** The last try couldn't reach the server. */
  offline: boolean;
  /** Lineup changes are on this phone only. */
  unsaved: boolean;
  /** Changes other than to the lineup must wait: the phone hasn't caught up with the server. */
  behind: boolean;
  /** What another coach changed too, when the coach has to choose. */
  conflicts: string[] | null;
}

export interface SyncDeps<D extends SyncData> {
  current(): D | null;
  show(data: D): void;
  load(): Promise<D>;
  save(before: SyncLineup, after: SyncLineup): Promise<void>;
  canEdit(data: D): boolean;
  read(): SavedTeam<D> | null;
  write(saved: SavedTeam<D>): void;
  status(s: SyncStatus): void;
  error(message: string): void;
}

const RETRY_FIRST = 5_000;
const RETRY_MOST = 30_000;
/** With a copy on the phone, how long to wait for the server before showing it. */
const PATIENCE = 5_000;

export const hasUnsaved = (s: SavedTeam<SyncData>) => !sameLineup(s.base, s.data.lineup);

export class LineupSync<D extends SyncData> {
  private base: SyncLineup | null = null;
  /** The lineup as of the last thing put in the queue. */
  private queued: SyncLineup | null = null;
  private last: SavedTeam<D> | null = null;
  private queue: Promise<void> = Promise.resolve();
  /** Goes up whenever queued work no longer applies; older work then does nothing. */
  private era = 0;
  private ops = 0;
  private behind = false;
  private offline = false;
  private conflicts: string[] | null = null;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(private readonly d: SyncDeps<D>) {}

  /** Loads the team, or opens the phone's copy when there's no connection or changes are waiting. Throws when there's neither. */
  async start(): Promise<void> {
    const saved = this.d.read();
    if (saved && hasUnsaved(saved)) {
      this.open(saved);
      return this.add(() => this.catchUp());
    }
    if (!saved) { this.adopt(await this.d.load()); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<null>((r) => { timer = setTimeout(() => r(null), PATIENCE); });
    let loaded: D | null = null;
    try {
      loaded = await Promise.race([this.d.load(), slow]);
    } catch (e) {
      if (!canRetry(e)) throw e;
    } finally {
      clearTimeout(timer);
    }
    if (loaded) { this.adopt(loaded); return; }
    this.open(saved);
    this.lostConnection();
  }

  private open(saved: SavedTeam<D>) {
    this.base = saved.base;
    this.queued = saved.data.lineup;
    this.last = saved;
    this.behind = true;
    this.d.show(saved.data);
    this.report();
  }

  /** The team as just loaded from the server: nothing is waiting any more. */
  adopt(data: D): void {
    this.era++;
    this.base = data.lineup;
    this.caughtUp();
    this.d.show(data);
    this.queued = data.lineup;
    this.keep();
  }

  /** The lineup on screen changed. */
  edited(): void {
    const target = this.d.current()!.lineup;
    this.queued = target;
    this.keep();
    const era = this.era;
    this.add(() => (era === this.era ? this.send(target) : undefined));
  }

  /** Any other change, already on screen, that `work` saves. */
  op(work: () => Promise<void>): Promise<void> {
    const before = this.queued!;
    const after = this.d.current()!.lineup;
    this.queued = after;
    this.ops++;
    const era = this.era;
    return this.add(async () => {
      try {
        if (era !== this.era) return;   // an earlier failure already put the screen back, and said so
        await this.send(before);
        if (era !== this.era) return;
        if (this.behind) { this.putBack(); return; }
        await work();
        if (era === this.era) this.base = after;   // else `work` loaded the team afresh
      } catch (e) {
        if (canRetry(e)) this.putBack();
        else await this.refused(e as Error);
      } finally {
        this.ops--;
        this.keep();
      }
    });
  }

  /** Fetches the team again, keeping any waiting changes. */
  refresh(): Promise<void> {
    return this.add(() => { this.behind = true; this.report(); return this.catchUp(); });
  }

  /** The app came back to the front: try now rather than at the next retry. */
  wake(): void {
    if (!this.behind || this.conflicts || !this.base) return;
    this.tries = 0;
    this.add(() => (this.behind ? this.catchUp() : undefined));
  }

  /** The coach's answer to a conflict: their own changes on top, or drop them. */
  settle(keep: 'mine' | 'theirs'): void {
    if (this.conflicts) this.add(() => this.catchUp(keep));
  }

  /** Whether anything but a lineup change has to wait. */
  get isBehind(): boolean { return this.behind; }

  idle(): Promise<void> { return this.queue; }

  /** The screen closed. What's already queued still finishes; retries stop. */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private add(work: () => Promise<void> | undefined): Promise<void> {
    this.queue = this.queue.then(work).catch((e: Error) => this.d.error(e.message));
    return this.queue;
  }

  private async send(target: SyncLineup): Promise<void> {
    // Known to be offline: it's on the phone, and the next retry takes it along.
    if (this.behind) return this.offline ? undefined : this.catchUp();
    if (sameLineup(this.base!, target)) return;
    try {
      await this.d.save(this.base!, target);
      this.base = target;
      this.keep();
    } catch (e) {
      if (canRetry(e)) this.lostConnection();
      else await this.refused(e as Error);
    }
  }

  /** Puts waiting changes on top of the team as it is on the server now. */
  private async catchUp(keep?: 'mine' | 'theirs'): Promise<void> {
    if (this.conflicts && !keep) return;
    try {
      const fresh = await this.d.load();
      const now = this.d.current()!;
      const mine = now.lineup;
      const waiting = !sameLineup(this.base!, mine);
      if (!waiting || keep === 'theirs') { this.adopt(fresh); return; }
      if (fresh.lineup.id !== this.base!.id || !this.d.canEdit(fresh)) {
        this.adopt(fresh);
        this.d.error(this.d.canEdit(fresh)
          ? "The changes you made offline couldn't be saved: that game was archived or removed in the meantime."
          : "The changes you made offline couldn't be saved: you can only view this team now.");
        return;
      }
      const around = { sameGame: fresh.currentGameId === now.currentGameId, players: fresh.players, config: fresh.team.fairPlayConfig };
      const merged = mergeLineup({ base: this.base!, mine, theirs: fresh.lineup, ...around });
      if (merged.conflicts.length && keep !== 'mine') {
        this.conflicts = merged.conflicts;
        this.offline = false;
        this.report();
        return;
      }
      if (!sameLineup(fresh.lineup, merged.lineup)) await this.d.save(fresh.lineup, merged.lineup);
      // The coach may have kept going while that was sent.
      const latest = this.d.current()!.lineup;
      const lineup = latest === mine ? merged.lineup
        : mergeLineup({ base: mine, mine: latest, theirs: merged.lineup, ...around, sameGame: true }).lineup;
      this.era++;
      this.base = merged.lineup;
      this.caughtUp();
      this.d.show({ ...fresh, lineup });
      this.queued = lineup;
      this.keep();
      if (!sameLineup(this.base, lineup)) this.edited();
    } catch (e) {
      // An answer that couldn't be sent is asked for again, against the lineup as it is by then.
      this.conflicts = null;
      if (canRetry(e)) this.lostConnection();
      else await this.refused(e as Error);
    }
  }

  private caughtUp() {
    this.behind = false; this.offline = false; this.conflicts = null; this.tries = 0;
    if (this.timer) clearTimeout(this.timer);
  }

  private lostConnection() {
    this.behind = true;
    this.offline = true;
    this.report();
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    const wait = Math.min(RETRY_FIRST * 2 ** this.tries, RETRY_MOST);
    this.timer = setTimeout(() => { this.tries++; void this.add(() => (this.behind ? this.catchUp() : undefined)); }, wait);
  }

  /** The connection went during a change that can't wait: undo it on screen, keep lineup changes made before it. */
  private putBack() {
    this.era++;
    this.base = this.last!.base;
    this.queued = this.last!.data.lineup;
    this.d.show(this.last!.data);
    this.d.error("Your last change wasn't saved because the connection dropped. Make it again once you're back online.");
    this.lostConnection();
  }

  /** The server said no: say why, and go back to what it has. */
  private async refused(e: Error) {
    this.era++;
    this.d.error(`${e.message}. Your last change wasn't saved; the lineup has been reloaded.`);
    try {
      this.adopt(await this.d.load());
    } catch {
      const data = { ...(this.last?.data ?? this.d.current()!), lineup: this.base! };
      this.queued = this.base;
      this.d.show(data);
      this.lostConnection();
      this.keep();
    }
  }

  /** Writes what's on screen to the phone. Not while another kind of change is on its way: it may yet be undone. */
  private keep() {
    const data = this.d.current();
    if (this.ops === 0 && data && this.base) {
      this.last = { data, base: this.base };
      try {
        this.d.write(this.last);
      } catch {
        this.d.error("This phone is out of storage, so changes can't be kept without a connection. Free up some space.");
      }
    }
    this.report();
  }

  private report() {
    const data = this.d.current();
    this.d.status({
      offline: this.offline, behind: this.behind, conflicts: this.conflicts,
      unsaved: !!data && !!this.base && !sameLineup(this.base, data.lineup),
    });
  }
}
