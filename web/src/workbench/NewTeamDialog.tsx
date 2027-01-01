// The New team dialog, from the team list and Settings: writes an empty team.
// Also the note both it and the import page show a problem in.

import { useState, type ReactNode } from 'react';

import { DEFAULT_INNING_COUNT } from '@/core/model';
import { createTeam, type ImportOutcome } from '@/data/teams';

import { ColorSwatches, Dialog, GameLength, Group, Row, TextInput } from './controls';
import { Icon } from './Icon';
import { PrimaryButton, SecondaryButton, SUB } from './Shell';
import { C } from './theme';

export function NewTeamDialog({ onClose, onCreated }: { onClose(): void; onCreated(id: string): void }) {
  const [name, setName] = useState('');
  const [coach, setCoach] = useState('');
  const [color, setColor] = useState('1B2C5D');
  const [innings, setInnings] = useState(DEFAULT_INNING_COUNT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length > 0 && !busy;

  const create = async () => {
    if (!ready) return;
    setBusy(true); setError(null);
    const out = await createTeam({ name, coachName: coach, colorHex: color, gameInningCount: innings });
    setBusy(false);
    if (out.ok) onCreated(out.teamId); else setError(outcomeError(out));
  };

  return (
    <Dialog title="New team" subtitle="You can make changes in Settings." onClose={onClose} width={600}
      footer={<span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
        <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        <PrimaryButton height={32} onClick={create} disabled={!ready}>{busy ? 'Creating…' : 'Create team'}</PrimaryButton>
      </span>}>
      <form onSubmit={(e) => { e.preventDefault(); void create(); }} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <Group label="Team">
          <Row label="Team name"><TextInput value={name} onChange={setName} placeholder="e.g. Mudcats 10U" label="Team name" autoFocus width={260} /></Row>
          <Row label="Your name" help="See who finalized the lineup."><TextInput value={coach} onChange={setCoach} placeholder="Coach name" label="Your name" width={260} /></Row>
          <Row label="Team color" stacked><div style={{ marginTop: 12 }}><ColorSwatches value={color} onChange={setColor} /></div></Row>
          <Row label="Game length" help="Innings in a regular game."><GameLength value={innings} onChange={setInnings} /></Row>
        </Group>
        {error && <Note kind="error">{error}</Note>}
        <p style={{ margin: '-8px 4px 0', fontSize: 13, color: SUB, lineHeight: 1.45 }}>
          Fair play starts with: no back-to-back bench, 4 innings in the field, 1 infield and 1 outfield. Add players next, on the Roster page.
        </p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function Note({ kind, children }: { kind: 'warn' | 'error'; children: ReactNode }) {
  const [bg, fg] = kind === 'error' ? ['rgba(255,59,48,0.08)', C.red] : ['rgba(255,149,0,0.10)', 'rgb(133,79,10)'];
  return (
    <div role={kind === 'error' ? 'alert' : undefined} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 8, background: bg, color: fg, fontSize: 13, lineHeight: 1.4 }}>
      <Icon name="exclamationmark.triangle.fill" size={15} color={fg} style={{ marginTop: 1 }} />
      <span>{children}</span>
    </div>
  );
}

const outcomeError = (o: Exclude<ImportOutcome, { ok: true }>) => (o.reason === 'error' ? o.message : "Couldn't create the team. Try again.");
