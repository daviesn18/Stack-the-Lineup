// Android: team settings, laid out like the iPhone's Edit Team sheet. Fair play
// and pitching rules open on their own pages, each with its own Save. The draft
// rules (what counts as a change, what can't be saved) are the web's, in
// workbench/teamSettings. Assistants can look but not change.

import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronRight, ChevronUp, Minus, Plus, Share2, Trash2 } from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { lastAssignedInning } from '@/core/lineupOps';
import type { FairPlayConfig, PitchingAgeBracket } from '@/core/model';
import { signal } from '@/data/analytics';
import { useAuth } from '@/data/auth';
import { forgetTeam } from '@/data/phoneCopy';
import { canChangeSettings, isOwner, ownerDisplayName } from '@/data/sharing';
import { teamFile } from '@/data/teamExport';
import { deleteTeam } from '@/data/teams';
import { useTeam } from '@/data/teamStore';
import { shareTeamFile } from '@/print/openPdf';
import { Button, Field, Notice, usePalette } from '@/ui/kit';
import { Text, TextInput } from '@/ui/text';
import { useWorkbench } from '@/workbench/state';
import {
  changeCount, clampToGame, draftFromTeam, draftProblems, littleLeagueRows, nextBracket, railStatus, resetFairPlay,
  sortBrackets, TEAM_COLORS, teamBracket, teamFromDraft, tierCells, type BracketRow, type SettingsDraft,
} from '@/workbench/teamSettings';

import { plainError } from './connection';
import { Body, Form, Line, Pill, Section, Segmented, ToggleLine, useBusy, useCanSave } from './parts';

const LENGTHS = [3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), String(n)] as const);
const innings = (n: number) => `${n} ${n === 1 ? 'inning' : 'innings'}`;

/**
 * The team's settings with this page's edits on top. Only what the coach
 * touched is kept, so saving one page never puts back an old value on another.
 */
function useSettingsDraft() {
  const w = useWorkbench();
  const { updateTeam } = useTeam();
  const canSave = useCanSave();
  const [edits, setEdits] = useState<Partial<SettingsDraft>>({});
  const saved = useMemo(() => draftFromTeam(w.team), [w.team]);
  const draft: SettingsDraft = { ...saved, ...edits };
  return {
    saved, draft,
    dirty: changeCount(saved, draft) > 0,
    locked: !canChangeSettings(w.access),
    set: (p: Partial<SettingsDraft>) => setEdits((e) => ({ ...e, ...p })),
    /** False when there's no connection; the coach has been told. */
    save: () => {
      if (!canSave()) return false;
      const fair = draft.gameLen === saved.gameLen ? draft.fair : clampToGame(draft.fair, draft.gameLen);
      updateTeam(teamFromDraft(w.team, { ...draft, fair }));
      w.showToast('Team settings saved');
      return true;
    },
  };
}

export function TeamSettingsForm({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { saved, draft: d, dirty, locked, set, save } = useSettingsDraft();
  const [page, setPage] = useState<'fair' | 'pitch' | 'delete' | null>(null);
  const [exporting, exportTeam] = useExport();
  const status = railStatus(d);
  const colors = TEAM_COLORS.some(([, hex]) => hex === saved.color) ? TEAM_COLORS : [...TEAM_COLORS, ['Current color', saved.color] as [string, string]];

  const commit = () => { if (save()) onClose(); };
  const trySave = () => {
    const through = lastAssignedInning(w.lineup);
    if (d.gameLen >= w.lineup.innings.length || through <= d.gameLen) { commit(); return; }
    Alert.alert('Shorten the game?', `Your lineup has positions through inning ${through}. Shortening to ${d.gameLen} removes the ones after inning ${d.gameLen}. Archived games aren't affected.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Shorten', style: 'destructive', onPress: commit },
    ]);
  };

  return (
    <>
      <Form title="Team settings" save={locked ? undefined : 'Save'} saveDisabled={!dirty || !d.name.trim()} dirty={dirty} onSave={trySave} onClose={onClose}>
        {locked && <Notice>Only {ownerDisplayName(w.access)} can change team settings.</Notice>}
        <Section title="Team info">
          <TextLine first label="Team name" value={d.name} placeholder="e.g. Mudcats 10U" disabled={locked} onChange={(name) => set({ name })} />
          {isOwner(w.access) && <TextLine label="Your name" value={d.coach} placeholder="Coach name" onChange={(coach) => set({ coach })} />}
          <Line>
            <View style={{ flex: 1, gap: 8, paddingVertical: 4 }}>
              <Text style={{ color: c.ink, fontSize: 16 }}>Team color</Text>
              <View accessibilityRole="radiogroup" accessibilityLabel="Team color" style={styles.colors}>
                {colors.map(([name, hex]) => (
                  <Pressable key={hex} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: hex === d.color, disabled: locked }}
                    disabled={locked} onPress={() => set({ color: hex })} style={[styles.ring, { borderColor: hex === d.color ? c.accent : 'transparent' }]}>
                    <View style={[styles.color, { backgroundColor: `#${hex}`, borderColor: c.line }]} />
                  </Pressable>
                ))}
              </View>
            </View>
          </Line>
        </Section>

        <Group title="Game settings" note="A new game length changes the lineup you're building now. Archived games keep theirs.">
          <Line first>
            <View style={{ flex: 1, gap: 8, paddingVertical: 4 }}>
              <Text style={{ color: c.ink, fontSize: 16 }}>Game length · {innings(d.gameLen)}</Text>
              <Segmented label="Innings" value={String(d.gameLen)} options={LENGTHS} disabled={locked} onChange={(v) => set({ gameLen: Number(v) })} />
            </View>
          </Line>
          <PageLine title="Fair play rules" detail={status.fair} onPress={() => setPage('fair')} />
          <PageLine title="Pitching rules" detail={status.pitch} onPress={() => setPage('pitch')} />
        </Group>

        {isOwner(w.access) && (
          <>
            <Group title="Backup and transfer" note="Saves the roster, rules, schedule, templates and game history to a .stlteam file. The lineup you're building now isn't included.">
              <Line first onPress={exportTeam} disabled={exporting} label="Export team file">
                <Share2 size={21} color={c.accent} />
                <Text style={{ flex: 1, color: c.ink, fontSize: 16 }}>{exporting ? 'Exporting…' : 'Export team file'}</Text>
              </Line>
            </Group>
            <Section>
              <Line first onPress={() => setPage('delete')} label="Delete team">
                <Trash2 size={21} color={c.danger} />
                <Text style={{ flex: 1, color: c.danger, fontSize: 16 }}>Delete team</Text>
              </Line>
            </Section>
          </>
        )}
      </Form>
      {page === 'fair' && <FairPlayForm onClose={() => setPage(null)} />}
      {page === 'pitch' && <PitchingForm onClose={() => setPage(null)} />}
      {page === 'delete' && <DeleteTeamForm onClose={() => setPage(null)} />}
    </>
  );
}

/** Builds the team's .stlteam file and opens Android's share screen with it. */
function useExport(): [boolean, () => void] {
  const { data } = useTeam();
  const [busy, run] = useBusy();
  return [busy, () => run(async () => {
    if (!data) return;
    try {
      const { filename, text } = await teamFile(data, `${Constants.expoConfig?.version ?? '1.0'}-android`);
      await shareTeamFile(text, filename);
      signal('team.exported', { player_count: String(data.players.length), game_count: String(data.gameLogs.length) });
    } catch (e) {
      Alert.alert("Couldn't export the team", plainError((e as Error).message));
    }
  })];
}

/** Deleting is for good, so it asks for the word, as on the web. */
function DeleteTeamForm({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const router = useRouter();
  const { session } = useAuth();
  const canSave = useCanSave();
  const [typed, setTyped] = useState('');
  const [busy, run] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const name = w.team.name || 'Untitled team';
  const go = () => run(async () => {
    if (!canSave()) return;
    setError(null);
    try {
      const failed = await deleteTeam(w.team.id);
      if (failed) { setError(plainError(failed)); return; }
      router.dismissTo('/');
      if (session) forgetTeam(session.user.id, w.team.id);
    } catch (e) {
      setError(plainError((e as Error).message));
    }
  });
  return (
    <Form title="Delete team" dirty={false} onClose={busy ? () => {} : onClose}>
      <Body>This erases {name} for good, on every device, with its players, lineups and game history. You can&apos;t undo this.</Body>
      {w.access.coaches.length > 0 && <Body>Your assistants lose it too.</Body>}
      <Body>Want to keep a copy? Export the team file first.</Body>
      <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} placeholder="DELETE" autoCapitalize="characters" autoCorrect={false} editable={!busy} />
      {error && <Notice kind="error">Couldn&apos;t delete the team. {error}</Notice>}
      <Button title="Delete team" kind="danger" onPress={go} busy={busy} disabled={typed.trim().toUpperCase() !== 'DELETE'} />
    </Form>
  );
}

function FairPlayForm({ onClose }: { onClose(): void }) {
  const { draft: d, dirty, locked, set, save } = useSettingsDraft();
  const f = d.fair;
  const patch = (p: Partial<FairPlayConfig>) => set({ fair: { ...f, ...p } });
  const off = locked || !d.fp;
  const count = (label: string, key: 'minimumFieldingInnings' | 'minimumInfieldInnings' | 'minimumOutfieldInnings' | 'catcherToPitcherThreshold' | 'pitcherToCatcherThreshold', detail: string, first?: boolean) => (
    <StepperLine first={first} label={label} detail={detail} value={f[key]} max={d.gameLen} disabled={off} onChange={(v) => patch({ [key]: v })} />
  );
  return (
    <Form title="Fair play rules" save={locked ? undefined : 'Save'} saveDisabled={!dirty} dirty={dirty} onSave={() => { if (save()) onClose(); }} onClose={onClose}>
      <Group note="Auto-Fill follows these rules, and the lineup is checked against them. Turning them off keeps your settings for later.">
        <ToggleLine title="Fair play rules" on={d.fp} disabled={locked} onChange={(fp) => set({ fp })} />
      </Group>
      <Group title="Positions" note="For coach pitch or tee ball, take the pitcher or catcher off the field. Anyone playing there now is unassigned when you save.">
        <ToggleLine title="No pitcher" on={f.noPitcher} disabled={locked} onChange={(noPitcher) => patch({ noPitcher })} />
        <ToggleLine title="No catcher" on={f.noCatcher} disabled={locked} onChange={(noCatcher) => patch({ noCatcher })} />
        <Stacked title="Outfielders">
          <Segmented label="Outfielders" value={String(f.outfielderCount)} disabled={locked} onChange={(v) => patch({ outfielderCount: Number(v) })}
            options={[['3', '3 · LF CF RF'], ['4', '4 · LF LCF RCF RF']]} />
        </Stacked>
      </Group>
      <Group title="Bench">
        <ToggleLine title="No back-to-back bench" detail="Nobody sits two innings in a row." on={f.noConsecutiveBench} disabled={off} onChange={(noConsecutiveBench) => patch({ noConsecutiveBench })} />
        <ToggleLine title="Equal bench time" detail="Nobody sits twice until everyone has sat once." on={f.equalBenchTime} disabled={off} onChange={(equalBenchTime) => patch({ equalBenchTime })} />
      </Group>
      <Group title="Fielding minimums">
        {count('Innings in the field', 'minimumFieldingInnings', 'For every player', true)}
        {count('Infield innings', 'minimumInfieldInnings', 'P, C, 1B, 2B, SS or 3B')}
        {count('Outfield innings', 'minimumOutfieldInnings', 'Any outfield spot')}
      </Group>
      <Group title="Catching and pitching">
        {count('Catcher to pitcher', 'catcherToPitcherThreshold', f.catcherToPitcherThreshold ? `A player who caught ${innings(f.catcherToPitcherThreshold)} can't pitch in the same game.` : 'Catchers can pitch later in the game.', true)}
        {count('Pitcher to catcher', 'pitcherToCatcherThreshold', f.pitcherToCatcherThreshold ? `A player who pitched ${innings(f.pitcherToCatcherThreshold)} can't catch in the same game.` : 'Pitchers can catch later in the game.')}
      </Group>
      <Group title="Auto-Fill" note="Auto-Fill gives each player a different spot every inning. If there's no new spot, it repeats one rather than leave it open.">
        <ToggleLine title="No repeat positions" on={f.noRepeatPositions} disabled={off} onChange={(noRepeatPositions) => patch({ noRepeatPositions })} />
      </Group>
      {!locked && (
        <Group note="No back-to-back bench on. 4 innings in the field, 1 infield and 1 outfield. Everything else off.">
          <ActionLine first title="Reset to defaults" danger onPress={() => set({ fair: clampToGame(resetFairPlay(f), d.gameLen), fp: true })} />
        </Group>
      )}
    </Form>
  );
}

function PitchingForm({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { draft: d, dirty, locked, set, save } = useSettingsDraft();
  const [open, setOpen] = useState<PitchingAgeBracket | null>(null);
  const mine = useMemo(() => teamBracket(w.players), [w.players]);
  const add = nextBracket(d.brackets);

  const trySave = () => {
    // The team name has its own page.
    const problems = draftProblems({ ...d, name: d.name || '-' });
    if (problems.length) { Alert.alert('Not ready to save', problems.join('\n')); return; }
    if (save()) onClose();
  };
  const preset = () => {
    const replace = () => { setOpen(null); set({ brackets: littleLeagueRows() }); };
    if (!d.brackets.length) { replace(); return; }
    Alert.alert('Use Little League pitch counts?', 'This replaces every age bracket on this page. You can still change them before you save.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Replace', onPress: replace },
    ]);
  };

  return (
    <Form title="Pitching rules" save={locked ? undefined : 'Save'} saveDisabled={!dirty} dirty={dirty} onSave={trySave} onClose={onClose}>
      <Group note="Pitch counts from archived games set each pitcher's rest days. The lineup warns you when a pitcher still needs rest.">
        <ToggleLine title="Pitching rules" on={d.pc} disabled={locked} onChange={(pc) => set({ pc })} />
      </Group>
      {d.pc && (
        <>
          <Group title="Weekly cap" note={!d.cap ? 'Limits the total pitches a player can throw in a week. Rest days still apply.'
            : d.capReset === 'Calendar Week' ? 'The cap starts over every Monday.' : 'The cap counts any 7 days in a row. A game last Tuesday drops off this Tuesday.'}>
            <ToggleLine title="Weekly pitch cap" on={d.cap} disabled={locked} onChange={(cap) => set({ cap, capN: d.capN || 100 })} />
            {d.cap && (
              <>
                <Line>
                  <Text style={{ flex: 1, color: c.ink, fontSize: 16 }}>Most pitches per week</Text>
                  <NumberBox label="Most pitches per week" value={d.capN} disabled={locked} onChange={(capN) => set({ capN })} />
                </Line>
                <Stacked title="Cap resets">
                  <Segmented label="Cap resets" value={d.capReset} disabled={locked} onChange={(capReset) => set({ capReset })}
                    options={[['Calendar Week', 'Every Monday'], ['Rolling 7 Days', 'Any 7 days']]} />
                </Stacked>
              </>
            )}
          </Group>
          <Group title="Age brackets" note="Tap a bracket to see its daily max and where each rest tier starts.">
            {d.brackets.length === 0 && <Line first><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>No age brackets yet.</Text></Line>}
            {d.brackets.map((r, i) => (
              <Bracket key={r.bracket} first={i === 0} r={r} mine={r.bracket === mine} open={open === r.bracket} locked={locked}
                onToggle={() => setOpen(open === r.bracket ? null : r.bracket)}
                onChange={(next) => set({ brackets: d.brackets.map((x) => (x.bracket === r.bracket ? next : x)) })}
                onRemove={() => { setOpen(null); set({ brackets: d.brackets.filter((x) => x.bracket !== r.bracket) }); }} />
            ))}
            {!locked && add && <ActionLine title="Add age bracket" onPress={() => { set({ brackets: sortBrackets([...d.brackets, add]) }); setOpen(add.bracket); }} />}
            {!locked && <ActionLine title="Use Little League pitch counts" onPress={preset} />}
          </Group>
        </>
      )}
    </Form>
  );
}

function Bracket({ first, r, mine, open, locked, onToggle, onChange, onRemove }: {
  first: boolean; r: BracketRow; mine: boolean; open: boolean; locked: boolean; onToggle(): void; onChange(r: BracketRow): void; onRemove(): void;
}) {
  const c = usePalette();
  const cells = tierCells(r);
  const check = r.max === '' || r.t[0] === '' || r.t[1] === '' || cells.some((x) => x.kind === 'check');
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle}
        accessibilityLabel={`Ages ${r.bracket}, max ${r.max || 'not set'}${mine ? ', your team' : ''}${check ? ', needs a look' : ''}`}
        style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
        <View style={styles.ages}>
          <Text style={{ color: c.ink, fontSize: 16 }}>Ages {r.bracket}</Text>
          {mine && <Pill text="Your team" color="teal" />}
        </View>
        <Text style={{ color: check ? c.danger : c.muted, fontSize: 15 }}>{check ? 'Needs a look' : `Max ${r.max}`}</Text>
        <Chevron size={20} color={c.muted} />
      </Pressable>
      {open && (
        <View style={[styles.bracket, { backgroundColor: c.accentSoft }]}>
          <View style={styles.tier}>
            <Text style={{ flex: 1, color: c.ink, fontSize: 15 }}>Daily max</Text>
            <NumberBox label={`Ages ${r.bracket} daily max`} value={r.max} disabled={locked} onChange={(max) => onChange({ ...r, max })} />
            <Text style={[styles.range, { color: c.muted }]}>per game</Text>
          </View>
          <Text style={{ color: c.muted, fontSize: 13 }}>Pitch count where each rest tier starts. Leave 3 or 4 blank to skip it.</Text>
          {r.t.map((v, i) => {
            const cell = cells[i];
            const days = `${i + 1} rest ${i ? 'days' : 'day'}`;
            return (
              <View key={i} style={styles.tier}>
                <Text style={{ flex: 1, color: c.ink, fontSize: 15 }}>{days}</Text>
                <NumberBox label={`Ages ${r.bracket}, ${days} starts at`} value={v} disabled={locked}
                  onChange={(n) => onChange({ ...r, t: r.t.map((x, j) => (j === i ? n : x)) as BracketRow['t'] })} />
                <Text style={[styles.range, { color: cell.kind === 'check' || (cell.kind === 'skipped' && i < 2) ? c.danger : c.muted }]}>
                  {cell.kind === 'range' ? cell.text : cell.kind === 'check' ? 'Check order' : i < 2 ? 'Needed' : 'Skipped'}
                </Text>
              </View>
            );
          })}
          {!locked && (
            <Pressable accessibilityRole="button" onPress={onRemove} style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: c.danger, fontSize: 15, fontWeight: '600' }}>Remove ages {r.bracket}</Text>
            </Pressable>
          )}
        </View>
      )}
    </>
  );
}

// MARK: - Rows

/** A card with a line of explanation under it, as on the iPhone's forms. */
function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  const c = usePalette();
  return (
    <View style={{ gap: 8 }}>
      <Section title={title}>{children}</Section>
      {note && <Text style={{ color: c.muted, fontSize: 14, lineHeight: 19, paddingHorizontal: 18 }}>{note}</Text>}
    </View>
  );
}

function Stacked({ title, children }: { title: string; children: ReactNode }) {
  const c = usePalette();
  return <Line><View style={{ flex: 1, gap: 8, paddingVertical: 4 }}><Text style={{ color: c.ink, fontSize: 16 }}>{title}</Text>{children}</View></Line>;
}

function TextLine({ first, label, value, placeholder, disabled, onChange }: {
  first?: boolean; label: string; value: string; placeholder: string; disabled?: boolean; onChange(v: string): void;
}) {
  const c = usePalette();
  return (
    <Line first={first}>
      <Text style={{ color: c.ink, fontSize: 16 }}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} placeholder={placeholder} placeholderTextColor={c.muted}
        autoCapitalize="words" autoCorrect={false} style={{ flex: 1, minHeight: 48, textAlign: 'right', color: disabled ? c.muted : c.ink, fontSize: 16 }} />
    </Line>
  );
}

function PageLine({ title, detail, onPress }: { title: string; detail: string; onPress(): void }) {
  const c = usePalette();
  return (
    <Line onPress={onPress} label={`${title}, ${detail}`}>
      <Text style={{ color: c.ink, fontSize: 16 }}>{title}</Text>
      <Text style={{ flex: 1, textAlign: 'right', color: c.muted, fontSize: 15 }}>{detail}</Text>
      <ChevronRight size={20} color={c.muted} />
    </Line>
  );
}

function ActionLine({ first, title, danger, onPress }: { first?: boolean; title: string; danger?: boolean; onPress(): void }) {
  const c = usePalette();
  return <Line first={first} onPress={onPress} label={title}><Text style={{ flex: 1, color: danger ? c.danger : c.accent, fontSize: 16 }}>{title}</Text></Line>;
}

function StepperLine({ first, label, detail, value, max, disabled, onChange }: {
  first?: boolean; label: string; detail: string; value: number; max: number; disabled: boolean; onChange(v: number): void;
}) {
  const c = usePalette();
  const step = (by: 1 | -1) => {
    const stop = disabled || (by < 0 ? value <= 0 : value >= max);
    const Icon = by < 0 ? Minus : Plus;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${by < 0 ? 'Fewer' : 'More'}: ${label}, now ${value || 'off'}`} accessibilityState={{ disabled: stop }}
        disabled={stop} onPress={() => onChange(value + by)} style={styles.step}>
        <View style={[styles.stepDot, { backgroundColor: stop ? c.line : c.accent }]}><Icon size={17} strokeWidth={3} color={stop ? c.muted : c.accentInk} /></View>
      </Pressable>
    );
  };
  return (
    <Line first={first}>
      <View style={{ flex: 1, opacity: disabled ? 0.45 : 1 }}>
        <Text style={{ color: c.ink, fontSize: 16 }}>{label}</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>{detail}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: -10 }}>
        {step(-1)}
        <Text maxFontSizeMultiplier={1.3} style={{ minWidth: 30, textAlign: 'center', color: value && !disabled ? c.ink : c.muted, fontSize: 16, fontWeight: '600' }}>{value || 'Off'}</Text>
        {step(1)}
      </View>
    </Line>
  );
}

function NumberBox({ label, value, disabled, onChange }: { label: string; value: number | ''; disabled: boolean; onChange(v: number | ''): void }) {
  const c = usePalette();
  return (
    <TextInput accessibilityLabel={label} value={String(value)} editable={!disabled} keyboardType="number-pad" selectTextOnFocus maxLength={3}
      placeholder="–" placeholderTextColor={c.muted} maxFontSizeMultiplier={1.3}
      onChangeText={(t) => { const n = t.replace(/\D/g, ''); onChange(n === '' ? '' : Number(n)); }}
      style={[styles.number, { color: disabled ? c.muted : c.accent, backgroundColor: c.ground }]} />
  );
}

const styles = StyleSheet.create({
  colors: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  ring: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  color: { width: 36, height: 36, borderRadius: 18, borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingHorizontal: 18, paddingVertical: 9 },
  ages: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  bracket: { paddingHorizontal: 18, paddingVertical: 12, gap: 10 },
  tier: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  range: { width: 84, fontSize: 14 },
  number: { width: 68, minHeight: 48, borderRadius: 10, textAlign: 'center', fontSize: 16, fontWeight: '600' },
  step: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  stepDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
