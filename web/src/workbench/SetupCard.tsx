// Home's first card for a team that has never had a lineup: what to do, in
// order, instead of a readiness score. Every step reads the team itself, so
// there's nothing to dismiss; the first position set brings back Next game.

import { useState, type ReactNode } from 'react';

import { canChangeSettings } from '@/data/sharing';

import { GameModal } from './GameScreen';
import { gameTitle, gameWhen, plural } from './gameStatus';
import { Icon } from './Icon';
import { AddPlayersOptions } from './RosterScreen';
import { PrimaryButton, SecondaryButton, SUB } from './Shell';
import { useWorkbench } from './state';
import { C } from './theme';

export function SetupCard() {
  const w = useWorkbench();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const count = w.players.length;
  const needed = w.positions.length;
  const enough = count >= needed;

  const steps: { title: string; detail: string; done?: boolean; action?: ReactNode; body?: ReactNode }[] = [
    {
      title: 'Add your players', done: enough,
      detail: count === 0 ? 'Start with names. Numbers and positions can come later.'
        : enough ? `${plural(count, 'player')} on the roster`
          : `${plural(count, 'player')} so far. It takes ${needed} to fill the field.`,
      action: count > 0 && <SecondaryButton onClick={() => w.go('roster')}>View roster</SecondaryButton>,
      body: !enough && <AddPlayersOptions />,
    },
    {
      title: 'Set up your next game', done: !!w.lineup.opponent,
      detail: w.lineup.opponent ? `${gameTitle(w.lineup)}, ${gameWhen(w.lineup.gameDate)}` : 'Add the opponent, date and time.',
      action: <SecondaryButton onClick={() => setDetailsOpen(true)}>{w.lineup.opponent ? 'Edit' : 'Add game details'}</SecondaryButton>,
    },
    ...(canChangeSettings(w.access) ? [{
      title: "Check your league's rules",
      detail: 'Fair play starts with common defaults. Change them to match your league.',
      action: <SecondaryButton onClick={() => w.openSettings('fair')}>Review rules</SecondaryButton>,
    }] : []),
    {
      title: 'Build your first lineup',
      detail: count === 0 ? 'Add players first.' : 'Attendance, batting order, then positions for each inning.',
      action: enough
        ? <PrimaryButton height={32} onClick={() => w.goStep(1)}>Start lineup</PrimaryButton>
        : <SecondaryButton disabled={count === 0} onClick={() => w.goStep(1)}>Start lineup</SecondaryButton>,
    },
  ];

  return (
    <section style={{ background: '#fff', borderRadius: 14, padding: 22 }} aria-label="Set up your team">
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: '-0.015em' }}>Get {w.team.name || 'your team'} ready to play</h1>
      <p style={{ margin: '4px 0 14px', fontSize: 14, color: SUB }}>
        {count === 0 ? 'Add your players first. Then you can build a lineup.' : 'Finish these steps to build your first lineup.'}
      </p>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {steps.map((s, i) => (
          <li key={s.title} style={{ borderTop: '1px solid rgba(60,60,67,0.08)', padding: '14px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {s.done ? <Icon name="checkmark.circle.fill" size={26} color={C.green} /> : (
                <span className="num" style={{ width: 26, height: 26, borderRadius: 13, background: i === 0 ? C.blue : C.gray6, color: i === 0 ? '#fff' : SUB, fontSize: 13, fontWeight: 600, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{i + 1}</span>
              )}
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{s.title}</span>
                <span style={{ display: 'block', fontSize: 13, color: SUB }}>{s.detail}</span>
              </span>
              {s.action}
            </div>
            {s.body && <div style={{ margin: '12px 0 0 38px' }}>{s.body}</div>}
          </li>
        ))}
      </ol>
      {detailsOpen && <GameModal onClose={() => setDetailsOpen(false)} />}
    </section>
  );
}
