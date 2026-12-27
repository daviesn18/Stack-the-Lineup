// Home: how ready the next game is, plus the season so far (innings played
// by zone, the schedule and position coverage), from archived games.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { shortName } from '@/core/lineupOps';
import { POSITION_NAMES, type FieldPosition } from '@/core/model';
import { scheduledTitle, upcomingGames } from '@/core/schedule';
import { canEdit } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';

import { useArchiveNudge } from './archiveReminder';
import { CalendarSyncDialog } from './CalendarSyncDialog';

import { GameModal } from './GameScreen';
import { Icon } from './Icon';
import { LockedPanel, useGate } from './pro';
import { gameStatus, gameTitle, gameWhen, needsSetup, plural } from './gameStatus';
import { seasonTotals, STALE_MS } from './season';
import { SetupCard } from './SetupCard';
import { PageHeader, Pill, PrimaryButton, SecondaryButton, SUB, type PillKind } from './Shell';
import { useWorkbench, type Step } from './state';
import { badgeColor, C } from './theme';

const card = { background: '#fff', borderRadius: 14, padding: 22 } as const;
const HAIR = '1px solid rgba(60,60,67,0.08)';

export function HomeScreen() {
  const w = useWorkbench();
  const st = gameStatus(w);
  const totals = useMemo(() => seasonTotals(w.players, w.gameLogs), [w.players, w.gameLogs]);
  const season = useGate('game_history');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const days = Math.round((startOfDay(w.lineup.gameDate) - startOfDay(new Date())) / 86_400_000);
  const when = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 1 ? `In ${days} days` : `${-days} day${days === -1 ? '' : 's'} ago`;

  const checklist: { label: string; meta: string; state: 'done' | 'warn' | 'todo'; cta: string; step: Step }[] = [
    { label: 'Attendance', meta: st.attendanceMeta, state: st.peopleSet ? 'done' : 'todo', cta: st.peopleSet ? 'Edit' : 'Set', step: 1 },
    { label: 'Batting order', meta: st.battingMeta, state: st.peopleSet ? 'done' : 'todo', cta: st.peopleSet ? 'Edit' : 'Set', step: 2 },
    {
      label: 'Defense', step: 3,
      meta: !st.started ? 'No positions yet' : st.fpOk ? `All ${w.lineup.innings.length} innings pass fair play` : plural(st.issueCount, 'fair-play issue'),
      state: !st.started ? 'todo' : st.fpOk ? 'done' : 'warn', cta: !st.started ? 'Set' : st.fpOk ? 'Edit' : 'Fix',
    },
    { label: 'Finalize lineup', meta: st.finalized ? 'Finalized. Coaches Guide is ready.' : 'Not finalized yet', state: st.finalized ? 'done' : 'todo', cta: st.finalized ? 'View' : 'Review', step: 4 },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: C.grouped }}>
      <PageHeader right={<PrimaryButton icon="calendar.badge.plus" onClick={() => w.setNewGameOpen(true)}>New game</PrimaryButton>}>
        <span style={{ fontSize: 15, fontWeight: 600 }}>Home</span>
      </PageHeader>
      <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        <ArchiveNudge />
        <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 16, alignItems: 'stretch' }}>
          {needsSetup(w) ? <SetupCard /> : <section style={card} aria-label="Next game">
            <div style={{ display: 'flex', gap: 16 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.blue }}>Next game · {when}</div>
                <button className="h-link" onClick={() => setDetailsOpen(true)} title="Edit opponent, date and time"
                  style={{ display: 'block', maxWidth: '100%', textAlign: 'left', marginTop: 4 }}>
                  <span className="ellipsis" style={{ display: 'block', fontSize: 28, fontWeight: 700, letterSpacing: '-0.015em' }}>{gameTitle(w.lineup)}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: SUB, marginTop: 2 }}>
                    {gameWhen(w.lineup.gameDate)}
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.blue, fontWeight: 500 }}>
                      <Icon name="pencil" size={12} color={C.blue} />{w.lineup.opponent ? 'Edit' : 'Add opponent'}
                    </span>
                  </span>
                </button>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="num" style={{ fontSize: 28, fontWeight: 700 }}>{st.readiness}%</div>
                <div style={{ fontSize: 13, color: SUB }}>ready</div>
              </div>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: C.gray6, margin: '18px 0 14px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${st.readiness}%`, background: C.green, borderRadius: 3, transition: 'width .3s ease' }} />
            </div>
            {checklist.map((c) => (
              <button key={c.label} onClick={() => w.goStep(c.step)} className="h-row2"
                style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '13px 4px', borderTop: HAIR }}>
                <Icon name={c.state === 'done' ? 'checkmark.circle.fill' : c.state === 'warn' ? 'exclamationmark.triangle.fill' : 'plus.circle'}
                  size={20} color={c.state === 'done' ? C.green : c.state === 'warn' ? C.red : 'rgba(60,60,67,0.3)'} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{c.label}</span>
                  <span style={{ display: 'block', fontSize: 13, color: c.state === 'warn' ? C.red : SUB }}>{c.meta}</span>
                </span>
                <span style={{ fontSize: 14, fontWeight: 500, color: C.blue }}>{c.cta}</span>
              </button>
            ))}
            {detailsOpen && <GameModal onClose={() => setDetailsOpen(false)} />}
          </section>}

          <section style={card} aria-label="Innings this season">
            <CardTitle right={plural(w.gameLogs.length, 'game')}>Innings this season</CardTitle>
            <div style={{ fontSize: 13, color: SUB, marginTop: 2, marginBottom: 14 }}>Infield, outfield and bench innings in archived games.</div>
            {!season.open ? <SeasonLocked /> : w.gameLogs.length === 0 ? <Empty>Archive a game and innings accumulate.</Empty> : <ZoneBars totals={totals} />}
          </section>

          <ScheduleCard pill={st.finalized ? ['green', 'Finalized'] : !st.started ? ['gray', 'Not started'] : st.fpOk ? ['green', 'Ready'] : ['red', plural(st.issueCount, 'issue')]} />

          <section style={card} aria-label="Position coverage">
            <CardTitle>Position coverage</CardTitle>
            <div style={{ fontSize: 13, color: SUB, marginTop: 2, marginBottom: 16 }}>How many players have played each position this season.</div>
            {!season.open ? <SeasonLocked /> : w.gameLogs.length === 0 ? <Empty>Coverage fills in as you archive games.</Empty> : <Coverage totals={totals} />}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Asks about a finished game that hasn't been archived. "Not yet" puts it off for a day. */
function ArchiveNudge() {
  const w = useWorkbench();
  const nudge = useArchiveNudge();
  if (!nudge) return null;
  return (
    <section aria-label="Archive reminder" style={{ ...card, padding: '16px 22px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 14 }}>
      <Icon name="archivebox" size={24} color={C.teal} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{nudge.message}</div>
        <div style={{ fontSize: 13, color: SUB, marginTop: 2 }}>Season stats and pitcher rest only count archived games.</div>
      </div>
      <SecondaryButton onClick={nudge.dismiss}>Not yet</SecondaryButton>
      <PrimaryButton onClick={() => { nudge.accept(); w.setNewGameOpen('archive'); }}>Archive now</PrimaryButton>
    </section>
  );
}

/** Upcoming games from the imported schedule (SchedulePickerView), the open lineup, and games already played. */
function ScheduleCard({ pill }: { pill: [PillKind, string] }) {
  const w = useWorkbench();
  const { data, openScheduledGame, syncCalendar } = useTeam();
  const [opening, setOpening] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const editable = !!data && canEdit(data.access);
  const linked = !!data?.calendar.url;

  // GameChanger refreshes its feed every few hours, so a schedule older than
  // that is pulled again, quietly, once per visit to the team.
  const autoSynced = useRef<string | null>(null);
  const teamId = data?.team.id;
  const syncedAt = data?.calendar.syncedAt?.getTime() ?? 0;
  useEffect(() => {
    if (!teamId || !linked || !editable || autoSynced.current === teamId) return;
    autoSynced.current = teamId;
    if (Date.now() - syncedAt < STALE_MS) return;
    const run = async () => {
      setSyncing(true);
      await syncCalendar();
      setSyncing(false);
    };
    run();
  }, [teamId, linked, editable, syncedAt, syncCalendar]);

  const games = upcomingGames(data?.scheduledGames ?? []);
  const currentId = data?.currentGameId;
  const openIsListed = !!currentId && games.some((g) => g.id === currentId);
  const shown = showAll ? games : games.slice(0, 5);
  const open = (id: string, title: string) => w.leave(() => {
    setOpening(id);
    openScheduledGame(id).then(() => { setOpening(null); w.showToast(`Opened ${title}`); });
  });
  const current = (
    <ScheduleRow date={w.lineup.gameDate} upcoming title={gameTitle(w.lineup)} onClick={() => w.goStep(1)}
      meta={`${gameWhen(w.lineup.gameDate).split(' · ')[1]} · Open now`} pill={pill} />
  );
  return (
    <section style={card} aria-label="Schedule">
      <CardTitle right={editable && (
        <button className="h-link" onClick={() => setSyncOpen(true)} disabled={syncing}
          title={linked ? 'Pull the latest from GameChanger' : 'Import your GameChanger schedule'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: C.blue, fontSize: 14 }}>
          <Icon name="calendar.badge.plus" size={14} color={C.blue} />{syncing ? 'Syncing…' : linked ? 'Sync' : 'Sync calendar'}
        </button>
      )}>Schedule</CardTitle>
      {games.length > 0 ? (
        <div style={{ fontSize: 13, color: SUB, marginTop: 2 }}>Each game keeps its own lineup. Pick one to build it.</div>
      ) : editable && !linked && (
        <div style={{ fontSize: 13, color: SUB, marginTop: 2 }}>Link your GameChanger calendar to pick games from your schedule.</div>
      )}
      {syncOpen && <CalendarSyncDialog onClose={() => setSyncOpen(false)} />}
      <div style={{ marginTop: 10 }}>
        {!openIsListed && current}
        {shown.map((g) => {
          const title = scheduledTitle(g);
          if (g.id === currentId) return <div key={g.id}>{current}</div>;
          const saved = data?.savedGames[g.id];
          const time = g.date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
          return (
            <ScheduleRow key={g.id} date={g.date} title={title} onClick={opening ? undefined : () => open(g.id, title)}
              meta={opening === g.id ? 'Opening…' : g.location ? `${time} · ${g.location}` : time}
              pill={saved?.hasContent ? (saved.status === 'finalized' ? ['green', 'Finalized'] : ['gray', 'Draft']) : undefined} />
          );
        })}
        {games.length > shown.length && (
          <button className="h-link" onClick={() => setShowAll(true)} style={{ fontSize: 14, color: C.blue, padding: '10px 0 2px' }}>
            Show {plural(games.length - shown.length, 'more game')}
          </button>
        )}
        {w.gameLogs.slice(0, 3).map((g) => (
          <ScheduleRow key={g.id} date={g.gameDate} title={g.opponent ? `vs ${g.opponent}` : 'Game'}
            meta={`${g.inningsPlayed} innings`} pill={['teal', 'Archived']} />
        ))}
      </div>
    </section>
  );
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Season numbers are Game History, a Pro feature. Archiving stays free, so nothing is lost. */
function SeasonLocked() {
  return <LockedPanel feature="game_history" compact title="Game History is a Pro feature"
    text="Your archived games are kept. Pro shows the season: innings, bench time and position coverage." />;
}

function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
      <span style={{ fontSize: 16, fontWeight: 600 }}>{children}</span>
      {right && <span style={{ marginLeft: 'auto', fontSize: 13, color: SUB }}>{right}</span>}
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <div style={{ fontSize: 14, color: SUB, lineHeight: '20px', padding: '8px 0' }}>{children}</div>;
}

type Totals = ReturnType<typeof seasonTotals>;

const ZONES = [
  { key: 'infield', label: 'IF', name: 'infield', color: C.blue },
  { key: 'outfield', label: 'OF', name: 'outfield', color: C.green },
  { key: 'bench', label: 'BN', name: 'bench', color: C.gray1 },
] as const;

/** One stacked bar per player, most bench innings first; bar length is total innings. */
function ZoneBars({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const rows = w.players.map((p) => ({ p, t: totals.get(p.id)! })).sort((a, b) => b.t.bench - a.t.bench);
  const max = Math.max(1, ...rows.map(({ t }) => t.infield + t.outfield + t.bench));
  const cols = '92px 1fr repeat(3, 26px)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 10, fontSize: 11, fontWeight: 600, color: SUB }}>
        <span /><span />
        {ZONES.map((z) => <span key={z.key} style={{ textAlign: 'right', color: z.color }}>{z.label}</span>)}
      </div>
      {rows.map(({ p, t }) => (
        <div key={p.id} style={{ display: 'grid', gridTemplateColumns: cols, gap: 10, alignItems: 'center' }}
          title={`${p.firstName}: ${ZONES.map((z) => `${t[z.key]} ${z.name}`).join(', ')}`}>
          <span className="ellipsis" style={{ fontSize: 14 }}>{shortName(p)}</span>
          <span style={{ display: 'flex', gap: 2, height: 10, borderRadius: 5, background: C.gray6, overflow: 'hidden' }}>
            {ZONES.map((z) => t[z.key] > 0 && (
              <span key={z.key} style={{ height: '100%', width: `${(t[z.key] / max) * 100}%`, background: z.color, opacity: z.key === 'bench' ? 0.5 : 0.8 }} />
            ))}
          </span>
          {ZONES.map((z) => <span key={z.key} className="num" style={{ fontSize: 14, textAlign: 'right' }}>{t[z.key]}</span>)}
        </div>
      ))}
    </div>
  );
}

function ScheduleRow({ date, title, meta, pill, upcoming, onClick }: {
  date: Date; title: string; meta: string; pill?: [PillKind, string]; upcoming?: boolean; onClick?(): void;
}) {
  const body = (
    <>
      <span style={{ width: 40, textAlign: 'center', flexShrink: 0 }}>
        <span style={{ display: 'block', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: upcoming ? C.red : SUB }}>{date.toLocaleDateString('en-US', { month: 'short' })}</span>
        <span className="num" style={{ display: 'block', fontSize: 19, fontWeight: 700, lineHeight: '22px' }}>{date.getDate()}</span>
      </span>
      <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <span className="ellipsis" style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{title}</span>
        <span style={{ display: 'block', fontSize: 13, color: SUB }}>{date.toLocaleDateString('en-US', { weekday: 'short' })} · {meta}</span>
      </span>
      {pill && <Pill kind={pill[0]}>{pill[1]}</Pill>}
    </>
  );
  const style = { display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '11px 0', borderTop: HAIR } as const;
  return onClick ? <button className="h-row2" style={style} onClick={onClick}>{body}</button> : <div style={style}>{body}</div>;
}

const VERB: Partial<Record<FieldPosition, string>> = { P: 'pitched', C: 'caught' };

function Coverage({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const counts = w.positions.map((pos) => ({ pos, n: w.players.filter((p) => totals.get(p.id)!.played.has(pos)).length }));
  const thin = counts.reduce((a, b) => (b.n < a.n ? b : a), counts[0]);
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${counts.length}, 1fr)`, gap: 6 }}>
        {counts.map(({ pos, n }) => (
          <div key={pos} style={{ textAlign: 'center' }} title={`${n} players have played ${POSITION_NAMES[pos]}`}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: badgeColor(pos), borderRadius: 6, padding: '4px 0' }}>{pos}</div>
            <div className="num" style={{ fontSize: 18, fontWeight: 700, marginTop: 6 }}>{n}</div>
          </div>
        ))}
      </div>
      {thin && thin.n <= 2 && (
        <div style={{ marginTop: 18, background: 'rgba(255,149,0,0.10)', borderRadius: 10, padding: '12px 14px', fontSize: 14, lineHeight: '19px' }}>
          <b style={{ color: 'rgb(133,79,10)', fontWeight: 600 }}>
            {thin.n === 0 ? 'Nobody has' : thin.n === 1 ? 'Only 1 player has' : `Only ${thin.n} players have`} {VERB[thin.pos] ?? `played ${POSITION_NAMES[thin.pos]}`}{thin.n === 0 ? ' yet' : ''}.
          </b>{' '}
          Set {POSITION_NAMES[thin.pos].toLowerCase()} preferences on the Roster page to widen the pool.
        </div>
      )}
    </>
  );
}
