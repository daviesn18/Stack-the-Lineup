// History: season stats from archived games only (Team coverage and bench
// innings, the games list, per-player totals). A game in the list opens its
// detail page (GameLogDetail).

import { useMemo } from 'react';

import { shortName } from '@/core/lineupOps';

import { useReadyToArchive } from './archiveReminder';
import { GameLogDetail, gameTitle } from './GameLogDetail';
import { gameWhen } from './gameStatus';
import { Icon } from './Icon';
import { LockedPanel, useGate } from './pro';
import { seasonTotals } from './season';
import { useWorkbench } from './state';
import { C, TIER_STYLE } from './theme';
import { PageHeader, PrimaryButton } from './Shell';
import { card, Segmented } from './ui';

export function HistoryScreen() {
  const w = useWorkbench();
  const season = useGate('game_history');
  const open = w.gameLogs.find((g) => g.id === w.gameLogId);
  if (!season.open) return <HistoryLocked />;
  return open ? <GameLogDetail log={open} /> : <SeasonStats />;
}

/** The finished game waiting to be archived. Shown without Pro too: archiving is free. */
function ReadyToArchive() {
  const w = useWorkbench();
  if (!useReadyToArchive()) return null;
  return (
    <section aria-label="Ready to archive" style={{ marginBottom: 20 }}>
      <Heading>Ready to archive</Heading>
      <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px' }}>
        <Icon name="archivebox" size={22} color={C.teal} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="ellipsis" style={{ display: 'block', fontSize: 17 }}>{w.lineup.opponent ? `vs ${w.lineup.opponent}` : 'No opponent'}</span>
          <span style={{ display: 'block', fontSize: 13, color: C.label2 }}>{gameWhen(w.lineup.gameDate).split(' · ')[0]}</span>
        </span>
        <PrimaryButton onClick={() => w.setNewGameOpen('archive')}>Archive</PrimaryButton>
      </div>
    </section>
  );
}

/** Game History is Pro (iOS GameLogsView's teaser). Archived games are still saved, and come back with Pro. */
function HistoryLocked() {
  const w = useWorkbench();
  const n = w.gameLogs.length;
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: C.grouped }}>
      <PageHeader><span style={{ fontSize: 15, fontWeight: 600 }}>Season stats</span></PageHeader>
      <div style={{ maxWidth: 640, width: '100%', margin: '0 auto', padding: '24px 24px 36px' }}>
        <ReadyToArchive />
        <LockedPanel feature="game_history" onGray title="Game History is a Pro feature"
          text={`${n ? `You have ${n} archived ${n === 1 ? 'game' : 'games'}, and they're kept. ` : 'Archiving a game is free, and every game you archive is kept. '}Pro shows the season: each player's innings and bench time, position coverage, and every game's lineup, notes and recap.`} />
      </div>
    </div>
  );
}

function SeasonStats() {
  const w = useWorkbench();
  const totals = useMemo(() => seasonTotals(w.players, w.gameLogs), [w.players, w.gameLogs]);
  const empty = w.gameLogs.length === 0;
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: C.grouped }}>
      <PageHeader><span style={{ fontSize: 15, fontWeight: 600 }}>Season stats</span></PageHeader>
      <div style={{ flex: 1, overflowY: 'auto' }}>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 24px 36px' }}>
        <ReadyToArchive />
        <Segmented value={w.histView} onChange={w.setHistView} options={[['players', 'Players'], ['games', 'Games'], ['team', 'Team']]} />
        {empty ? (
          <div style={{ ...card, marginTop: 20, padding: '18px 16px', fontSize: 15, color: C.label2, lineHeight: '21px' }}>
            No archived games yet. After a game, archive it to start compiling your history.
          </div>
        ) : (
          <div style={{ marginTop: 20 }}>
            {w.histView === 'team' && <TeamView totals={totals} />}
            {w.histView === 'games' && <GamesView />}
            {w.histView === 'players' && <PlayersView totals={totals} />}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}

type Totals = ReturnType<typeof seasonTotals>;

function Heading({ children }: { children: string }) {
  return <div style={{ fontSize: 20, fontWeight: 600, color: C.label2, margin: '4px 4px 10px' }}>{children}</div>;
}

function TeamView({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const bench = w.players.map((p) => ({ p, n: totals.get(p.id)!.bench })).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...bench.map((b) => b.n));
  const cols = `110px repeat(${w.positions.length}, 1fr)`;
  return (
    <>
      <Heading>Position coverage</Heading>
      <div style={{ ...card, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 18, fontSize: 13, color: C.label2, marginBottom: 12 }}>
          <Dot kind="played">Played</Dot><Dot kind="yet">Yet to play</Dot><Dot kind="na">N/A (Never)</Dot>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: cols, fontSize: 13, color: C.label2, height: 24, alignItems: 'center' }}>
          <span />{w.positions.map((pos) => <span key={pos} style={{ textAlign: 'center' }}>{pos}</span>)}
        </div>
        {w.players.map((p) => (
          <div key={p.id} className="h-cov" style={{ display: 'grid', gridTemplateColumns: cols, height: 30, alignItems: 'center', borderRadius: 6 }}>
            <span className="ellipsis" style={{ fontSize: 14, color: C.label2, paddingLeft: 4 }}>{shortName(p)}</span>
            {w.positions.map((pos) => {
              const kind = p.positionPreferences[pos] === 'Never' ? 'na' : totals.get(p.id)!.played.has(pos) ? 'played' : 'yet';
              return <span key={pos} style={{ display: 'grid', placeItems: 'center' }} title={`${p.firstName} at ${pos}: ${kind === 'na' ? 'N/A' : kind === 'played' ? 'played' : 'yet to play'}`}><Dot kind={kind} /></span>;
            })}
          </div>
        ))}
      </div>

      <div style={{ marginTop: 26 }}><Heading>Bench innings this season</Heading></div>
      <div style={{ ...card, padding: '4px 16px' }}>
        {bench.map(({ p, n }, i) => (
          <div key={p.id} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 32px', gap: 12, alignItems: 'center', height: 42, borderTop: i ? C.hair : 'none' }}>
            <span className="ellipsis" style={{ fontSize: 15, color: C.label2 }}>{shortName(p)}</span>
            <span style={{ height: 8, borderRadius: 4, background: C.gray5, overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${(n / max) * 100}%`, background: C.red, opacity: 0.75, borderRadius: 4 }} />
            </span>
            <span className="num" style={{ fontSize: 15, textAlign: 'right', color: C.label2 }}>{n}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Dot({ kind, children }: { kind: 'played' | 'yet' | 'na'; children?: string }) {
  const s = kind === 'played' ? { width: 10, height: 10, background: C.blue }
    : kind === 'na' ? { width: 10, height: 10, background: C.gray4 }
      : { width: 9, height: 9, border: `1.5px solid ${C.orange}` };
  const dot = <span style={{ display: 'inline-block', borderRadius: 5, flexShrink: 0, ...s }} />;
  return children ? <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{dot}{children}</span> : dot;
}

function GamesView() {
  const w = useWorkbench();
  return (
    <>
      <div style={{ ...card, overflow: 'hidden' }}>
        {w.gameLogs.map((g, i) => {
          const pitchers = Object.values(g.pitchCounts).filter((n) => n > 0).length;
          return (
            <button key={g.id} className="h-row" onClick={() => w.openGameLog(g.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '12px 16px', textAlign: 'left', borderTop: i ? C.hair : 'none' }}>
              <Icon name="archivebox" size={22} color={C.teal} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 17 }}>{gameTitle(g)}</span>
                <span style={{ display: 'block', fontSize: 13, color: C.label2 }}>
                  {g.gameDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · {g.inningsPlayed} {g.inningsPlayed === 1 ? 'inning' : 'innings'}
                  {pitchers > 0 && ` · ${pitchers} ${pitchers === 1 ? 'pitcher' : 'pitchers'}`}
                </span>
                {g.notes && <span className="ellipsis" style={{ display: 'block', fontSize: 13, color: C.label2 }}>{g.notes}</span>}
              </span>
              <Icon name="chevron.right" size={16} color={C.gray2} />
            </button>
          );
        })}
      </div>
      <p style={{ fontSize: 13, color: C.label2, margin: '10px 16px' }}>Season stats only count archived games. Open a game to add pitch counts or notes.</p>
    </>
  );
}

function PlayersView({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const cols = '1fr 100px 100px 100px';
  const head = { fontSize: 12, fontWeight: 500, letterSpacing: 0.6, color: C.label2, textAlign: 'right' as const };
  return (
    <div style={{ ...card, overflow: 'hidden' }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, padding: '10px 18px', boxShadow: `inset 0 -0.5px 0 ${C.sep}` }}>
        <span style={{ ...head, textAlign: 'left' }}>PLAYER</span><span style={head}>INFIELD</span><span style={head}>OUTFIELD</span><span style={head}>BENCH</span>
      </div>
      {w.players.map((p, i) => {
        const t = totals.get(p.id)!;
        return (
          <div key={p.id} className="num" style={{ display: 'grid', gridTemplateColumns: cols, padding: '11px 18px', fontSize: 17, borderTop: i ? C.hair : 'none' }}>
            <span className="ellipsis">{p.firstName} {p.lastName}</span>
            <span style={{ textAlign: 'right', color: TIER_STYLE.Capable.fg, fontWeight: 600 }}>{t.infield}</span>
            <span style={{ textAlign: 'right', color: TIER_STYLE.Strength.fg, fontWeight: 600 }}>{t.outfield}</span>
            <span style={{ textAlign: 'right', color: C.label2 }}>{t.bench}</span>
          </div>
        );
      })}
    </div>
  );
}
