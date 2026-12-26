// The Android app's saving, against a pretend server that can drop the
// connection, refuse, or be changed by another coach.

import { sameLineup } from '@/core/lineupMerge';
import { place } from '@/core/lineupOps';
import { demoTeam } from '@/dev/demoTeam';

import { hasUnsaved, LineupSync, type SavedTeam, type SyncStatus } from '../lineupSync';
import { RequestError } from '../requestError';
import type { TeamData } from '../teamStore';

type L = TeamData['lineup'];

function setup() {
  let phone: string | null = null;
  const dates = (k: string, v: unknown) => (/^(gameDate|archivedAt|date|lastSyncedAt|syncedAt|createdAt)$/.test(k) && typeof v === 'string' ? new Date(v) : v);
  const s = {
    server: demoTeam(), up: true, refuse: false, saves: 0,
    screen: null as TeamData | null, status: null as SyncStatus | null, errors: [] as string[],
    phone: () => (phone ? JSON.parse(phone, dates) as SavedTeam<TeamData> : null),
  };
  const call = async () => {
    await Promise.resolve();
    if (!s.up) throw new RequestError('TypeError: fetch failed', 0);
  };
  const engine = () => new LineupSync<TeamData>({
    current: () => s.screen, show: (d) => { s.screen = d; },
    load: async () => { await call(); return s.server; },
    save: async (before, after) => {
      await call();
      if (s.refuse) throw new RequestError('permission denied', 403);
      s.saves++;
      // Like the real save: only what differs between the two is written.
      const innings = s.server.lineup.innings.map((inn, i) =>
        (JSON.stringify(before.innings[i]) === JSON.stringify(after.innings[i]) ? inn : after.innings[i]));
      s.server = { ...s.server, lineup: { ...s.server.lineup, innings, battingOrder: after.battingOrder, status: after.status } };
    },
    canEdit: (d) => d.access.role !== 'viewer',
    read: s.phone, write: (v) => { phone = JSON.stringify(v); },
    status: (v) => { s.status = v; }, error: (m) => { s.errors.push(m); },
  });
  let e = engine();
  const id = (n: string) => s.server.players.find((p) => p.firstName === n)!.id;
  const put = (l: L, who: string, inning: number) => place(l, id(who), inning, 'P') as L;
  return {
    s, id,
    get e() { return e; },
    edit: (who: string, inning: number) => { s.screen = { ...s.screen!, lineup: put(s.screen!.lineup, who, inning) }; e.edited(); },
    other: (who: string, inning: number) => { s.server = { ...s.server, lineup: put(s.server.lineup, who, inning) }; },
    /** Android closed the app; the coach opens it again. */
    restart: () => { e.stop(); s.screen = null; s.status = null; e = engine(); return e.start(); },
    pitcher: (d: TeamData, inning: number) => Object.entries(d.lineup.innings[inning].assignments).find(([, p]) => p === 'P')?.[0],
  };
}
const drain = async (e: LineupSync<TeamData>) => { for (let i = 0; i < 5; i++) await e.idle(); };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('saves straight away while connected', async () => {
  const t = setup();
  await t.e.start();
  t.edit('Eli', 0);
  await drain(t.e);
  expect(t.pitcher(t.s.server, 0)).toBe(t.id('Eli'));
  expect(t.s.status).toMatchObject({ offline: false, unsaved: false, behind: false });
});

it('keeps changes offline, says so, and sends them once connected', async () => {
  const t = setup();
  await t.e.start();
  t.s.up = false;
  t.edit('Eli', 0); t.edit('Tyler', 1);
  await drain(t.e);
  expect(t.pitcher(t.s.screen!, 0)).toBe(t.id('Eli'));
  expect(t.s.status).toMatchObject({ offline: true, unsaved: true });
  expect(t.s.errors).toEqual([]);
  t.s.up = true;
  await jest.advanceTimersByTimeAsync(6000);
  await drain(t.e);
  expect(t.pitcher(t.s.server, 0)).toBe(t.id('Eli'));
  expect(t.pitcher(t.s.server, 1)).toBe(t.id('Tyler'));
  expect(t.s.status).toMatchObject({ offline: false, unsaved: false });
  expect(hasUnsaved(t.s.phone()!)).toBe(false);
});

it('survives the app being closed offline, and reopened offline and then online', async () => {
  const t = setup();
  await t.e.start();
  t.s.up = false;
  t.edit('Eli', 0);
  await drain(t.e);
  await t.restart(); await drain(t.e);
  expect(t.pitcher(t.s.screen!, 0)).toBe(t.id('Eli'));
  expect(t.s.status).toMatchObject({ offline: true, unsaved: true });
  t.s.up = true;
  await t.restart(); await drain(t.e);
  expect(t.pitcher(t.s.server, 0)).toBe(t.id('Eli'));
  expect(t.s.status).toMatchObject({ unsaved: false });
});

it('is on the phone before the save is even tried', async () => {
  const t = setup();
  await t.e.start();
  t.edit('Eli', 0);
  expect(hasUnsaved(t.s.phone()!)).toBe(true);
  await drain(t.e);
});

it('opens the phone\'s copy with no connection, and fails when there is none', async () => {
  const t = setup();
  t.s.up = false;
  await expect(t.e.start()).rejects.toThrow('fetch failed');
  t.s.up = true;
  await t.restart();
  t.s.up = false;
  await t.restart();
  expect(t.s.screen!.players).toHaveLength(10);
  expect(t.s.status).toMatchObject({ offline: true, unsaved: false });
});

it("keeps another coach's change to a different inning", async () => {
  const t = setup();
  await t.e.start();
  t.s.up = false; t.edit('Eli', 0); await drain(t.e);
  t.other('Tyler', 3);
  t.s.up = true; t.e.wake(); await drain(t.e);
  for (const d of [t.s.server, t.s.screen!]) {
    expect(t.pitcher(d, 0)).toBe(t.id('Eli'));
    expect(t.pitcher(d, 3)).toBe(t.id('Tyler'));
  }
});

describe('when both changed the same inning', () => {
  const clash = async () => {
    const t = setup();
    await t.e.start();
    t.s.up = false; t.edit('Eli', 1); await drain(t.e);
    t.other('Tyler', 1); t.other('Leo', 4);
    t.s.up = true; t.e.wake(); await drain(t.e);
    return t;
  };
  it('changes nothing until the coach chooses', async () => {
    const t = await clash();
    expect(t.s.status).toMatchObject({ conflicts: ['inning 2'], unsaved: true });
    expect(t.pitcher(t.s.server, 1)).toBe(t.id('Tyler'));
    await jest.advanceTimersByTimeAsync(120_000);
    t.e.wake(); await drain(t.e);
    expect(t.pitcher(t.s.server, 1)).toBe(t.id('Tyler'));
  });
  it('mine: only what I changed goes on top', async () => {
    const t = await clash();
    t.e.settle('mine'); await drain(t.e);
    expect(t.pitcher(t.s.server, 1)).toBe(t.id('Eli'));
    expect(t.pitcher(t.s.server, 4)).toBe(t.id('Leo'));
    expect(t.s.status).toMatchObject({ conflicts: null, unsaved: false });
  });
  it("an answer given with no connection is asked for again once there's one", async () => {
    const t = await clash();
    t.s.up = false;
    t.e.settle('mine'); await drain(t.e);
    expect(t.s.status).toMatchObject({ conflicts: null, offline: true, unsaved: true });
    t.s.up = true;
    await jest.advanceTimersByTimeAsync(6000); await drain(t.e);
    expect(t.s.status).toMatchObject({ conflicts: ['inning 2'], unsaved: true });
    t.e.settle('mine'); await drain(t.e);
    expect(t.pitcher(t.s.server, 1)).toBe(t.id('Eli'));
  });
  it('theirs: my changes are dropped', async () => {
    const t = await clash();
    t.e.settle('theirs'); await drain(t.e);
    expect(t.pitcher(t.s.screen!, 1)).toBe(t.id('Tyler'));
    expect(t.s.saves).toBe(0);
    expect(t.s.status).toMatchObject({ conflicts: null, unsaved: false });
  });
});

it('says so when the game was archived meanwhile, or the coach became view only', async () => {
  for (const change of [
    (d: TeamData): TeamData => ({ ...d, lineup: { ...d.lineup, id: 'NEXT' } }),
    (d: TeamData): TeamData => ({ ...d, access: { ...d.access, role: 'viewer' } }),
  ]) {
    const t = setup();
    await t.e.start();
    t.s.up = false; t.edit('Eli', 0); await drain(t.e);
    t.s.server = change(t.s.server);
    t.s.up = true; t.e.wake(); await drain(t.e);
    expect(t.s.errors).toHaveLength(1);
    expect(t.s.saves).toBe(0);
    expect(t.s.status).toMatchObject({ unsaved: false });
  }
});

it('a refusal is reported and undone, not retried', async () => {
  const t = setup();
  await t.e.start();
  t.s.refuse = true;
  t.edit('Eli', 0); await drain(t.e);
  expect(t.s.errors[0]).toMatch(/^permission denied/);
  expect(sameLineup(t.s.screen!.lineup, t.s.server.lineup)).toBe(true);
  expect(t.s.status).toMatchObject({ unsaved: false, offline: false });
});

describe('other changes', () => {
  it('losing the connection undoes one, but keeps the lineup changes made before it', async () => {
    const t = setup();
    await t.e.start();
    t.s.up = false;
    t.edit('Eli', 0);
    const work = jest.fn(async () => {});
    t.s.screen = { ...t.s.screen!, players: [] };
    void t.e.op(work);
    await drain(t.e);
    expect(work).not.toHaveBeenCalled();
    expect(t.s.screen!.players).toHaveLength(10);
    expect(t.pitcher(t.s.screen!, 0)).toBe(t.id('Eli'));
    expect(t.s.errors).toHaveLength(1);
    t.s.up = true; t.e.wake(); await drain(t.e);
    expect(t.pitcher(t.s.server, 0)).toBe(t.id('Eli'));
  });
  it("aren't written to the phone until they're saved", async () => {
    const t = setup();
    await t.e.start();
    t.s.screen = { ...t.s.screen!, players: [] };
    let done = () => {};
    const op = t.e.op(() => new Promise<void>((r) => { done = r; }));
    t.edit('Eli', 0);
    expect(t.s.phone()!.data.players).toHaveLength(10);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    done(); await op; await drain(t.e);
    expect(t.s.phone()!.data.players).toHaveLength(0);
    expect(t.pitcher(t.s.server, 0)).toBe(t.id('Eli'));
  });
});

it('keeps a change made while the waiting ones are being sent', async () => {
  const t = setup();
  await t.e.start();
  t.s.up = false; t.edit('Eli', 0); await drain(t.e);
  t.s.up = true; t.e.wake();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  t.edit('Tyler', 2);
  await drain(t.e);
  expect(t.pitcher(t.s.server, 0)).toBe(t.id('Eli'));
  expect(t.pitcher(t.s.server, 2)).toBe(t.id('Tyler'));
  expect(t.s.status).toMatchObject({ unsaved: false });
});
