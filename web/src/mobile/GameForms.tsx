// Android: the forms around a game. Its details, starting the next one (and
// archiving this one first), pitch counts, notes, and linking a calendar. The
// rules are the web dialogs' (NewGameDialog, CalendarSyncDialog, GameLogDetail).

import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import { Archive, Minus, Plus, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { displayName } from '@/core/lineupOps';
import type { GameLog } from '@/core/model';
import { hasGameDetails, pitchersIn } from '@/core/newGame';
import { canChangeSettings } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';
import { Button, Field, Notice, usePalette } from '@/ui/kit';
import { Text, TextInput } from '@/ui/text';
import { gameWhen } from '@/workbench/gameStatus';
import type { GateState, ProFeature } from '@/workbench/proGate';
import {
  countsToSave, defaultNextDate, importedMessage, MAX_PITCHES, overLimit, peopleIn, pitchersToCount, syncedMessage, type Counts,
} from '@/workbench/season';
import { useWorkbench } from '@/workbench/state';

import { plainError } from './connection';
import { Form, Line, Section, SeePro, ToggleLine, useCanSave } from './parts';
import { Tool } from './Screen';
import { Sheet } from './Sheet';

/** Date and time, each opening Android's own picker. */
function WhenRow({ value, onChange }: { value: Date; onChange(d: Date): void }) {
  const c = usePalette();
  const pick = (mode: 'date' | 'time') => DateTimePickerAndroid.open({
    value, mode,
    onValueChange: (_, picked) => {
      const d = new Date(value);
      if (mode === 'date') d.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
      else d.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
      onChange(d);
    },
  });
  const parts = [
    ['date', 'Date', value.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })],
    ['time', 'Time', value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })],
  ] as const;
  return (
    <Section>
      {parts.map(([mode, label, text], i) => (
        <Line key={mode} first={i === 0} onPress={() => pick(mode)} label={`${label}, ${text}`}>
          <Text style={{ flex: 1, color: c.ink, fontSize: 16 }}>{label}</Text>
          <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>{text}</Text>
        </Line>
      ))}
    </Section>
  );
}

/** Opponent, date and time of the open game. Part of the lineup, so it can be changed offline. */
export function GameDetailsForm({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const [opponent, setOpponent] = useState(w.lineup.opponent);
  const [when, setWhen] = useState(w.lineup.gameDate);
  const dirty = opponent.trim() !== w.lineup.opponent || when.getTime() !== w.lineup.gameDate.getTime();
  return (
    <Form title="Game details" save="Save" dirty={dirty} onClose={onClose}
      onSave={() => { if (dirty) w.edit((l) => ({ ...l, opponent: opponent.trim(), gameDate: when, gameDateChosen: true })); onClose(); }}>
      <Field label="Opponent" value={opponent} onChangeText={setOpponent} placeholder="Who you're playing" autoCapitalize="words" />
      <WhenRow value={when} onChange={setWhen} />
    </Form>
  );
}

/** What archiving the open game asks for: innings played, pitch counts and notes. */
function useArchive(gateOf: (f: ProFeature) => GateState) {
  const w = useWorkbench();
  const c = usePalette();
  const l = w.lineup;
  // The server caps innings played at the team's game length, so offer no more than that.
  const most = Math.min(l.innings.length, w.team.gameInningCount);
  const [innings, setInnings] = useState(most);
  const [pitchers, setPitchers] = useState<string[]>(() => pitchersIn(l).filter((id) => w.byId.has(id)));
  const [counts, setCounts] = useState<Counts>({});
  const [notes, setNotes] = useState('');
  const pitch = gateOf('pitch_tracking');
  const day = gameWhen(l.gameDate).split(' · ')[0];
  return {
    day,
    /** "Archived the Tigers game", or "Archived the Sat, May 16 game" with no opponent. */
    done: `Archived the ${l.opponent || day} game`,
    saves: `Saves its positions, innings played${pitch === 'open' ? ' and pitch counts' : ''} to season history.`,
    over: pitch === 'open' && overLimit(pitchers, counts).length > 0,
    dirty: !!notes.trim() || Object.values(counts).some((n) => n !== ''),
    input: () => ({ inningsPlayed: innings, notes, pitchCounts: pitch === 'open' ? countsToSave(pitchers, counts) : {} }),
    inningsRow: (
      <Line>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.ink, fontSize: 16 }}>Innings played</Text>
          <Text style={{ color: c.muted, fontSize: 14 }}>Only these count toward season stats.</Text>
        </View>
        <Step icon="minus" label="One inning fewer" disabled={innings <= 1} onPress={() => setInnings(innings - 1)} />
        <Text accessibilityLabel={`${innings} innings played`} style={{ color: c.ink, fontSize: 18, fontWeight: '700', minWidth: 22, textAlign: 'center' }}>{innings}</Text>
        <Step icon="plus" label="One inning more" disabled={innings >= most} onPress={() => setInnings(innings + 1)} />
      </Line>
    ),
    rest: <>
      {pitch === 'locked' && (
        <View>
          <Text style={{ color: c.muted, fontSize: 14 }}>Pitch counts, with weekly limits and rest days, are part of Pro.</Text>
          <SeePro feature="pitch_tracking" />
        </View>
      )}
      {pitch === 'open' && (
        <PitchCounts ids={pitchers} setIds={setPitchers} counts={counts} setCounts={setCounts}
          people={w.players.map((p) => ({ id: p.id, name: displayName(p), warning: p.leagueAge === undefined ? 'Add a league age on the Players tab to track rest' : undefined }))}
          empty="Nobody pitched in this lineup. Add a pitcher to record a count." />
      )}
      <NotesBox value={notes} onChange={setNotes} />
    </>,
  };
}

/** Saves the open game to History and clears it for the next one, without setting that one up (iOS ArchiveGameSheet). */
export function ArchiveForm({ gateOf, onClose }: { gateOf(f: ProFeature): GateState; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { startNewGame } = useTeam();
  const canSave = useCanSave();
  const a = useArchive(gateOf);
  const l = w.lineup;
  // Never the old date: pitcher rest is worked out for the open game's day, so
  // today's pitchers would still look fresh.
  const [next] = useState(() => defaultNextDate(l.gameDate));
  const save = () => {
    if (!canSave()) return;
    startNewGame({ opponent: '', gameDate: next }, a.input());
    w.clearFillNotes();
    w.setInning(0);
    w.showToast(`${a.done}. It's in History.`);
    onClose();
  };
  return (
    <Form title="Archive game" save="Archive" saveDisabled={a.over} dirty={a.dirty} onSave={save} onClose={onClose}>
      <Section>
        <Line first>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontSize: 17, fontWeight: '600' }}>{l.opponent ? `vs ${l.opponent}` : 'No opponent'}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>{a.day} · {w.active.length === 1 ? '1 player' : `${w.active.length} players`}</Text>
          </View>
        </Line>
        {a.inningsRow}
      </Section>
      {a.rest}
      <Text style={{ color: c.muted, fontSize: 14, paddingHorizontal: 4 }}>
        Archiving saves this game to History and clears the positions. The batting order stays. Your next game is set for {gameWhen(next).split(' · ')[0]}, and you can change that in game details.
      </Text>
    </Form>
  );
}

/** Opens ArchiveForm, or says why there's nothing to archive. */
export function ArchiveTool({ onOpen }: { onOpen(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <Tool label="Archive game" onPress={() => (hasGameDetails(w.lineup) ? onOpen() : w.showToast('Add an opponent or positions before archiving'))}>
      <Archive size={23} color={c.accent} />
    </Tool>
  );
}

export function NewGameForm({ gateOf, onClose, onStarted }: { gateOf(f: ProFeature): GateState; onClose(): void; onStarted(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { startNewGame } = useTeam();
  const canSave = useCanSave();
  const a = useArchive(gateOf);
  const l = w.lineup;
  const canArchive = hasGameDetails(l);
  const [opponent, setOpponent] = useState('');
  const [when, setWhen] = useState(() => defaultNextDate(l.gameDate));
  const [archive, setArchive] = useState(false);
  const archiving = archive && canArchive;

  const start = () => {
    if (!canSave()) return;
    startNewGame({ opponent, gameDate: when }, archiving ? a.input() : undefined);
    const next = opponent.trim() ? `vs ${opponent.trim()}` : 'the next game';
    w.showToast(archiving ? `${a.done}. Set up ${next}.` : `Set up ${next}.`);
    onStarted();
  };

  return (
    <Form title="New game" save="Start" saveDisabled={archiving && a.over} dirty={!!opponent.trim() || a.dirty} onSave={start} onClose={onClose}>
      <View style={{ gap: 6 }}>
        <Field label="Next opponent" value={opponent} onChangeText={setOpponent} placeholder="Who you're playing" autoCapitalize="words" />
        <Text style={{ color: c.muted, fontSize: 13 }}>The batting order carries over.</Text>
      </View>
      <WhenRow value={when} onChange={setWhen} />

      {canArchive && (
        <Section title={l.opponent ? `Last game · vs ${l.opponent}, ${a.day}` : `Last game · ${a.day}`}>
          <ToggleLine title={`Archive ${l.opponent ? `vs ${l.opponent}` : 'this game'}`} on={archive} onChange={setArchive}
            detail={archiving ? a.saves : 'Season stats and pitcher rest only count archived games.'} />
          {archiving && a.inningsRow}
        </Section>
      )}
      {canArchive && !archiving && (
        <Notice kind="warn">Unless you archive it, the last game&apos;s positions are cleared for good and it won&apos;t count toward season stats or pitcher rest.</Notice>
      )}
      {archiving && a.rest}
    </Form>
  );
}

function Step({ icon, label, disabled, onPress }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress(): void }) {
  const c = usePalette();
  const Icon = icon === 'plus' ? Plus : Minus;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={[styles.step, { backgroundColor: c.accentSoft, opacity: disabled ? 0.4 : 1 }]}><Icon size={20} color={c.accent} /></Pressable>
  );
}

function NotesBox({ value, onChange, autoFocus }: { value: string; onChange(v: string): void; autoFocus?: boolean }) {
  const c = usePalette();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600', paddingHorizontal: 4 }}>Notes</Text>
      <TextInput multiline autoFocus={autoFocus} value={value} onChangeText={onChange} textAlignVertical="top" accessibilityLabel="Game notes" autoCapitalize="sentences"
        placeholder="Score, standout moments, reminders" placeholderTextColor={c.muted}
        style={[styles.notes, { color: c.ink, backgroundColor: c.surface, borderColor: c.line }]} />
    </View>
  );
}

function PitchCounts({ people, ids, setIds, counts, setCounts, empty }: {
  people: { id: string; name: string; warning?: string }[];
  ids: string[]; setIds(v: string[]): void; counts: Counts; setCounts(c: Counts): void; empty: string;
}) {
  const c = usePalette();
  const [adding, setAdding] = useState(false);
  const over = overLimit(ids, counts);
  const others = people.filter((p) => !ids.includes(p.id));
  return (
    <Section title="Pitches thrown" action={others.length ? 'Add pitcher' : undefined} onAction={() => setAdding(true)}>
      {ids.length === 0 && <Line first><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>{empty}</Text></Line>}
      {ids.map((id, i) => {
        const p = people.find((x) => x.id === id) ?? { id, name: 'Former player', warning: undefined };
        return (
          <Line key={id} first={i === 0}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16 }}>{p.name}</Text>
              {over.includes(id) ? <Text style={{ color: c.danger, fontSize: 13 }}>Up to {MAX_PITCHES} pitches</Text>
                : !!p.warning && <Text style={{ color: c.warn, fontSize: 13 }}>{p.warning}</Text>}
            </View>
            <TextInput keyboardType="number-pad" accessibilityLabel={`${p.name} pitches`} placeholder="0" placeholderTextColor={c.muted}
              value={counts[id] === undefined ? '' : String(counts[id])}
              onChangeText={(t) => { const n = t.replace(/\D/g, '').slice(0, 3); setCounts({ ...counts, [id]: n === '' ? '' : Number(n) }); }}
              style={[styles.count, { color: c.ink, borderColor: over.includes(id) ? c.danger : c.line }]} />
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name}`} hitSlop={10} onPress={() => setIds(ids.filter((x) => x !== id))}>
              <X size={20} color={c.muted} />
            </Pressable>
          </Line>
        );
      })}
      {adding && (
        <Sheet title="Add pitcher" onClose={() => setAdding(false)}>
          {others.map((p, i) => (
            <Line key={p.id} first={i === 0} onPress={() => { setAdding(false); setIds([...ids, p.id]); }}>
              <Text style={{ flex: 1, color: c.ink, fontSize: 16, paddingLeft: 6 }}>{p.name}</Text>
            </Line>
          ))}
        </Sheet>
      )}
    </Section>
  );
}

/** Pitch counts on an archived game, added or fixed later. */
export function PitchCountsForm({ log, onClose }: { log: GameLog; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { updateGameLog } = useTeam();
  const canSave = useCanSave();
  const [ids, setIds] = useState(() => pitchersToCount(log));
  const [counts, setCounts] = useState<Counts>(() => ({ ...log.pitchCounts }));
  const [dirty, setDirty] = useState(false);
  return (
    <Form title="Pitch counts" save="Save" saveDisabled={overLimit(ids, counts).length > 0} dirty={dirty} onClose={onClose}
      onSave={() => {
        if (!canSave()) return;
        updateGameLog(log.id, { pitchCounts: countsToSave(ids, counts) });
        w.showToast('Saved pitch counts');
        onClose();
      }}>
      <PitchCounts people={peopleIn(log, w.byId).grid} ids={ids} counts={counts} empty="No pitchers listed. Add a pitcher to record a count."
        setIds={(v) => { setDirty(true); setIds(v); }} setCounts={(v) => { setDirty(true); setCounts(v); }} />
      <Text style={{ color: c.muted, fontSize: 14 }}>Remove a pitcher to clear their count. Changes update pitcher rest from now on.</Text>
    </Form>
  );
}

export function NotesForm({ log, onClose }: { log: GameLog; onClose(): void }) {
  const w = useWorkbench();
  const { updateGameLog } = useTeam();
  const canSave = useCanSave();
  const [notes, setNotes] = useState(log.notes);
  const dirty = notes.trim() !== log.notes;
  return (
    <Form title="Game notes" save="Save" saveDisabled={!dirty} dirty={dirty} onClose={onClose}
      onSave={() => {
        if (!canSave()) return;
        updateGameLog(log.id, { notes });
        w.showToast('Saved notes');
        onClose();
      }}>
      <NotesBox value={notes} onChange={setNotes} autoFocus />
    </Form>
  );
}

const STEPS = [
  'In GameChanger, open your team and go to Settings.',
  'Tap Schedule Sync, then Sync Schedule to your calendar.',
  'Tap Copy Calendar Link.',
  'Paste the link below.',
];

/** `onDone` gets what to tell the coach; the page underneath shows it. */
export function CalendarForm({ onDone, onClose }: { onDone(message: string): void; onClose(): void }) {
  const c = usePalette();
  const { data, syncCalendar, importCalendarFile, unlinkCalendar } = useTeam();
  const canSave = useCanSave();
  const stored = data?.calendar.url ?? null;
  const owner = !!data && canChangeSettings(data.access);
  const [url, setUrl] = useState(stored ?? '');
  const [busy, setBusy] = useState<'sync' | 'file' | 'unlink' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const typed = url.trim();
  const fresh = owner && typed !== '' && typed !== stored;

  const run = async (kind: 'sync' | 'unlink') => {
    if (!canSave()) return;
    setBusy(kind);
    setError(null);
    const r = await (kind === 'sync' ? syncCalendar(fresh ? typed : undefined) : unlinkCalendar());
    setBusy(null);
    if (!r.ok) { setError(plainError(r.error) || "Couldn't reach the calendar. Try again."); return; }
    onDone(kind === 'sync' ? syncedMessage(r) : 'Stopped syncing your calendar. Imported games stay.');
    onClose();
  };

  const pickFile = async () => {
    if (!canSave()) return;
    setError(null);
    // Any type: phones often save an .ics file without its calendar type.
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    if (picked.canceled) return;
    setBusy('file');
    let r: Awaited<ReturnType<typeof importCalendarFile>>;
    try {
      r = await importCalendarFile(await (await fetch(picked.assets[0].uri)).text());
    } catch {
      r = { ok: false, error: "Couldn't read that file. Try downloading it again." };
    }
    setBusy(null);
    if (!r.ok) { setError(plainError(r.error) || "Couldn't import the file. Try again."); return; }
    onDone(importedMessage(r));
    onClose();
  };

  return (
    <Form title={stored ? 'Sync calendar' : 'Import your schedule'} save={busy === 'sync' ? 'Syncing…' : stored && !fresh ? 'Sync now' : 'Import'}
      saveDisabled={!!busy || !(fresh || stored)} dirty={fresh && !busy} onSave={() => void run('sync')} onClose={onClose}>
      {error && <Notice kind="error">{error}</Notice>}
      {!stored && (
        <Section title="From GameChanger">
          {STEPS.map((s, i) => (
            <Line key={s} first={i === 0}>
              <Text style={{ color: c.accent, fontSize: 16, fontWeight: '700', width: 18 }}>{i + 1}</Text>
              <Text style={{ flex: 1, color: c.ink, fontSize: 15 }}>{s}</Text>
            </Line>
          ))}
        </Section>
      )}
      <Field label="Calendar link" value={url} onChangeText={setUrl} editable={owner} placeholder="webcal://…" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20 }}>
        {!owner && 'Only the head coach can change the link. '}
        New games and reschedules update in place. Lineups you&apos;ve already planned aren&apos;t touched, and we check for changes each time you open the team.
      </Text>
      <Button title={busy === 'file' ? 'Importing…' : 'Choose .ics file instead'} kind="secondary" disabled={!!busy} onPress={() => void pickFile()} />
      {stored && owner && <Button title={busy === 'unlink' ? 'Stopping…' : 'Stop syncing'} kind="secondary" disabled={!!busy} onPress={() => void run('unlink')} />}
    </Form>
  );
}

const styles = StyleSheet.create({
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  notes: { minHeight: 110, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16, lineHeight: 23 },
  count: { width: 72, minHeight: 44, borderWidth: 1, borderRadius: 8, textAlign: 'center', fontSize: 16 },
});
