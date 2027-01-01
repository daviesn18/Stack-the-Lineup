// Android: one team's pages in Settings, laid out like the iPhone's: the team
// (its name, how it plays, its coaches), then a page for each. They save as the
// coach goes; the rules for what can be saved yet are shared with the web
// (workbench/teamSettings, workbench/useTeamDraft). Assistants can look but not
// change.
//
// Everything here reads useTeam(), never the workbench: the team may not be the
// one the coach is working on (see Settings).

import Constants from 'expo-constants';
import { Archive, ChevronDown, ChevronUp, Diamond, LogOut, Minus, Plus, Share2, ShieldCheck, Target, Trash2, Users, UserX } from 'lucide-react-native';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { lastAssignedInning } from '@/core/lineupOps';
import { POSITION_NAMES, type FairPlayConfig, type PitchingAgeBracket } from '@/core/model';
import { signal } from '@/data/analytics';
import { canChangeSettings, isOwner, isShared, leaveTeam, ownerDisplayName } from '@/data/sharing';
import { teamFile } from '@/data/teamExport';
import { deleteTeam } from '@/data/teams';
import { useTeam } from '@/data/teamStore';
import { shareTeamFile } from '@/print/openPdf';
import { Button, Field, Notice, usePalette } from '@/ui/kit';
import { Text, TextInput } from '@/ui/text';
import { plural } from '@/workbench/gameStatus';
import {
  clampToGame, littleLeagueRows, missingAgesNote, nextBracket, positionsCleared, resetFairPlay, sortBrackets, TEAM_COLORS, teamBracket,
  teamSummary, tierCells, type BracketRow,
} from '@/workbench/teamSettings';
import { useMyName, useTeamDraft } from '@/workbench/useTeamDraft';

import { CoachesPage } from './CoachesPage';
import { plainError, saveErrorText } from './connection';
import { Body, Dismissible, Line, Pill, Section, Segmented, ToggleLine, useBusy, useCanSave } from './parts';
import { Group, NavRow, Pane, TextLine, useSettingsNav, type TeamPageName } from './settingsFrame';

const LENGTHS = [3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), String(n)] as const);
const innings = (n: number) => plural(n, 'inning');

export function TeamPages({ page }: { page: TeamPageName }) {
  switch (page) {
    case 'team': return <TeamPage />;
    case 'info': return <InfoPage />;
    case 'format': return <FormatPage />;
    case 'fair': return <FairPlayPage />;
    case 'pitch': return <PitchCountsPage />;
    case 'coaches': return <CoachesPage />;
    case 'backup': return <BackupPage />;
    case 'delete': return <DeleteTeamPage />;
  }
}

/** A page that edits the team: the draft, and what its header says about saving. */
function useDraftPage(title: string) {
  const { data, saving, saveError, dismissSaveError } = useTeam();
  const nav = useSettingsNav();
  const { draft, problems, unsaved, set } = useTeamDraft(nav.setProblems);
  return {
    draft,
    set: (change: Parameters<typeof set>[0]) => {
      // A message about an earlier change would read as if it were about this one.
      if (saveError) dismissSaveError();
      if (nav.saveError) nav.dismissSaveError();
      set(change);
    },
    locked: !canChangeSettings(data!.access),
    pane: { title, status: !problems.length && (unsaved || saving) ? 'Saving…' : null },
  };
}

function OwnerOnly() {
  const { access } = useTeam().data!;
  return <Notice>Only {ownerDisplayName(access)} can change these.</Notice>;
}

/** A save that failed on the open team, which the screen underneath would otherwise keep to itself. */
function SaveError() {
  const { saveError, dismissSaveError } = useTeam();
  return saveError ? <Dismissible kind="error" text={saveErrorText(saveError)} onPress={dismissSaveError} /> : null;
}

// MARK: - The team

function TeamPage() {
  const c = usePalette();
  const nav = useSettingsNav();
  const { team, players, access } = useTeam().data!;
  const { draft, set, locked, pane } = useDraftPage(team.name || 'Untitled team');
  const owner = ownerDisplayName(access);
  const mine = isOwner(access);
  const summary = teamSummary(team);
  const go = (page: TeamPageName) => nav.push({ page, teamId: team.id });
  const line = mine ? `${plural(players.length, 'player')}. You are the head coach.`
    : `${owner === 'the head coach' ? 'Shared by the head coach.' : `${owner} is the head coach.`} You can ${access.role === 'viewer' ? 'view' : 'edit'} lineups.`;
  const head = (
    <>
      <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: `#${team.colorHex}`, borderWidth: 1, borderColor: c.line }} />
      <View style={{ flex: 1, paddingVertical: 6 }}>
        <Text style={{ color: c.ink, fontSize: 20, fontWeight: '700', letterSpacing: -0.3 }}>{team.name || 'Untitled team'}</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>{line}</Text>
      </View>
      {!locked && <Text style={{ color: c.accent, fontSize: 16 }}>Edit</Text>}
    </>
  );
  const plays = (
    <Group key="plays" title={locked ? `Set by ${owner}` : 'How this team plays'} note={locked ? 'Only the head coach can change these.' : undefined}>
      <NavRow first icon={Diamond} title="Game format" value={summary.format} onPress={() => go('format')} />
      <NavRow icon={ShieldCheck} title="Fair play" value={summary.fair} onPress={() => go('fair')} />
      <NavRow icon={Target} title="Pitch counts" value={summary.pitch} onPress={() => go('pitch')} />
    </Group>
  );
  const coaches = (
    <Group key="coaches" title="Coaches" note={mine ? 'Other coaches see your name on lineups you finalize.' : undefined}>
      <NavRow first icon={Users} title={mine ? 'Assistant coaches' : 'Shared with you'}
        value={mine && !isShared(access) && nav.gateOf('shared_teams') === 'locked' ? 'Pro' : access.coaches.length ? String(access.coaches.length) : undefined} onPress={() => go('coaches')} />
      {mine ? <TextLine label="Your name here" value={draft.coach} placeholder="Coach name" onChange={(coach) => set({ coach })} /> : <MyName />}
    </Group>
  );
  return (
    <Pane {...pane}>
      <SaveError />
      <Section>
        {locked ? <Line first>{head}</Line> : <Line first onPress={() => go('info')} label={`${team.name || 'Untitled team'}. ${line} Edit name and color`}>{head}</Line>}
      </Section>
      {locked ? [coaches, plays] : [plays, coaches]}
      <Section><NavRow first icon={Archive} title={mine ? 'Backup and delete' : 'Backup and leave'} onPress={() => go('backup')} /></Section>
    </Pane>
  );
}

function MyName() {
  const c = usePalette();
  const { demo, setProblems } = useSettingsNav();
  const name = useMyName(demo);
  const { waiting } = name;
  useEffect(() => { setProblems(waiting ? [waiting] : []); }, [waiting, setProblems]);
  return (
    <>
      <TextLine label="Your name here" value={name.value} placeholder="Coach name" onChange={name.set} />
      <Text style={{ color: c.muted, fontSize: 14, paddingHorizontal: 18, paddingBottom: 12 }}>{name.help}</Text>
    </>
  );
}

function InfoPage() {
  const c = usePalette();
  const { team } = useTeam().data!;
  const { draft: d, locked, set, pane } = useDraftPage('Name and color');
  const current = team.colorHex.toUpperCase();
  const colors = TEAM_COLORS.some(([, hex]) => hex === current) ? TEAM_COLORS : [...TEAM_COLORS, ['Current color', current] as [string, string]];
  return (
    <Pane {...pane}>
      <SaveError />
      <Group note="Name and color print on every PDF.">
        <TextLine first label="Team name" value={d.name} placeholder="e.g. Mudcats 10U" disabled={locked} onChange={(name) => set({ name })} />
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
      </Group>
    </Pane>
  );
}

// MARK: - Game format

function FormatPage() {
  const { team, lineup } = useTeam().data!;
  const { draft: d, locked, set, pane } = useDraftPage('Game format');
  const ask = (title: string, text: string, action: string, change: Parameters<typeof set>[0]) => Alert.alert(title, text, [
    { text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: () => set(change) },
  ]);
  const setLength = (n: number) => {
    const change = { gameLen: n, fair: clampToGame(d.fair, n) };
    const through = lastAssignedInning(lineup);
    if (n >= lineup.innings.length || through <= n) { set(change); return; }
    ask('Shorten the game?', `The lineup you're building has positions through inning ${through}. Shortening to ${n} innings removes the ones after that. Archived games aren't affected.`, 'Shorten', change);
  };
  const setField = (p: Partial<FairPlayConfig>) => {
    const fair = { ...d.fair, ...p };
    const gone = positionsCleared(lineup.innings, team.fairPlayConfig, fair).map((pos) => POSITION_NAMES[pos].toLowerCase());
    if (!gone.length) { set({ fair }); return; }
    const spots = gone.length > 1 ? `${gone.slice(0, -1).join(', ')} and ${gone[gone.length - 1]}` : gone[0];
    ask('Change the positions?', `The lineup you're building has players at ${spots}. This takes them out of ${gone.length > 1 ? 'those spots' : 'that spot'}. Archived games aren't affected.`, 'Change', { fair });
  };
  return (
    <Pane {...pane}>
      <SaveError />
      {locked && <OwnerOnly />}
      <Group title="Game length" note="Archived games keep their original length.">
        <Stacked first title={innings(d.gameLen)}>
          <Segmented label="Innings" value={String(d.gameLen)} options={LENGTHS} disabled={locked} onChange={(v) => setLength(Number(v))} />
        </Stacked>
      </Group>
      <Group title="Positions on the field" note="Turn a position off if your league doesn't use it, as in coach pitch or tee ball. Auto-Fill skips it and it won't show as an open spot.">
        <ToggleLine title="Pitcher" on={!d.fair.noPitcher} disabled={locked} onChange={(on) => setField({ noPitcher: !on })} />
        <ToggleLine title="Catcher" on={!d.fair.noCatcher} disabled={locked} onChange={(on) => setField({ noCatcher: !on })} />
        <Stacked title="Outfielders">
          <Segmented label="Outfielders" value={String(d.fair.outfielderCount)} disabled={locked} onChange={(v) => setField({ outfielderCount: Number(v) })}
            options={[['3', '3 · LF CF RF'], ['4', '4 · LF LCF RCF RF']]} />
        </Stacked>
      </Group>
    </Pane>
  );
}

// MARK: - Backup and delete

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

function BackupPage() {
  const c = usePalette();
  const nav = useSettingsNav();
  const { data, clearRoster } = useTeam();
  const { team, players, access } = data!;
  const canSave = useCanSave();
  const [exporting, exportTeam] = useExport();
  const [leaving, run] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const mine = isOwner(access);
  const name = team.name || 'Untitled team';
  const owner = ownerDisplayName(access);

  const askClear = () => Alert.alert(`Clear the ${name} roster?`, `This removes ${plural(players.length, 'player')} and empties your lineups. Archived games keep them. You can't undo this.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Clear the roster', style: 'destructive', onPress: () => { if (canSave()) clearRoster(); } },
  ]);
  const leave = () => run(async () => {
    if (!canSave()) return;
    setError(null);
    nav.setHeld(true);
    try {
      await leaveTeam(team.id);
      signal('sharing.account.left');
      nav.onGone(team.id);
    } catch (e) {
      setError(plainError((e as Error).message));
    } finally {
      nav.setHeld(false);
    }
  });
  const askLeave = () => Alert.alert(`Leave ${name}?`, `You lose access on every device. The team, its players and its history stay with ${owner}.`, [
    { text: 'Cancel', style: 'cancel' }, { text: 'Leave team', style: 'destructive', onPress: leave },
  ]);

  return (
    <Pane title={mine ? 'Backup and delete' : 'Backup and leave'}>
      <SaveError />
      {error && <Notice kind="error">{error}</Notice>}
      <Group title="Save a copy" note="Saves the roster, rules, schedule, templates and game history to a .stlteam file. The lineup you're building now isn't included.">
        <NavRow first icon={Share2} title={exporting ? 'Exporting…' : `Export ${name}`} chevron={false} disabled={exporting} onPress={exportTeam} />
      </Group>
      {mine && players.length > 0 && (
        <Group title="Start over" note="Clearing the roster keeps your game history.">
          <NavRow first icon={UserX} title="Clear the roster" color={c.danger} chevron={false} onPress={askClear} />
        </Group>
      )}
      {mine ? (
        <Group note={`Removes the players, lineups and game history for ${name}. Your other teams aren't affected.`}>
          <NavRow first icon={Trash2} title="Delete team" color={c.danger} chevron={false} onPress={() => nav.push({ page: 'delete', teamId: team.id })} />
        </Group>
      ) : (
        <Group note={`You lose access on every device. ${owner.charAt(0).toUpperCase()}${owner.slice(1)} can invite you again.`}>
          <NavRow first icon={LogOut} title={leaving ? 'Leaving…' : 'Leave team'} color={c.danger} chevron={false} disabled={leaving} onPress={askLeave} />
        </Group>
      )}
    </Pane>
  );
}

/** Deleting is for good, so it asks for the word, as on the web. */
function DeleteTeamPage() {
  const nav = useSettingsNav();
  const { team, access } = useTeam().data!;
  const canSave = useCanSave();
  const [typed, setTyped] = useState('');
  const [busy, run] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const name = team.name || 'Untitled team';
  const go = () => run(async () => {
    if (!canSave()) return;
    setError(null);
    nav.setHeld(true);
    try {
      const failed = await deleteTeam(team.id);
      if (failed) setError(plainError(failed));
      else nav.onGone(team.id);
    } catch (e) {
      setError(plainError((e as Error).message));
    } finally {
      nav.setHeld(false);
    }
  });
  return (
    <Pane title="Delete team">
      <Body>This erases {name} for good, on every device, with its players, lineups and game history. You can&apos;t undo this.</Body>
      {access.coaches.length > 0 && <Body>Your assistants lose it too.</Body>}
      <Body>Want to keep a copy? Export the team file first.</Body>
      <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} placeholder="DELETE" autoCapitalize="characters" autoCorrect={false} editable={!busy} />
      {error && <Notice kind="error">Couldn&apos;t delete the team. {error}</Notice>}
      <Button title="Delete team" kind="danger" onPress={go} busy={busy} disabled={typed.trim().toUpperCase() !== 'DELETE'} />
    </Pane>
  );
}

// MARK: - Fair play

function FairPlayPage() {
  const { draft: d, locked, set, pane } = useDraftPage('Fair play');
  const f = d.fair;
  const patch = (p: Partial<FairPlayConfig>) => set({ fair: { ...f, ...p } });
  const off = locked || !d.fp;
  const count = (label: string, key: 'minimumFieldingInnings' | 'minimumInfieldInnings' | 'minimumOutfieldInnings' | 'catcherToPitcherThreshold' | 'pitcherToCatcherThreshold', detail: string, first?: boolean) => (
    <StepperLine first={first} label={label} detail={detail} value={f[key]} max={d.gameLen} disabled={off} onChange={(v) => patch({ [key]: v })} />
  );
  return (
    <Pane {...pane}>
      {locked && <OwnerOnly />}
      <Group note="Auto-Fill follows these rules, and the lineup is checked against them. Turning them off keeps your settings for later.">
        <ToggleLine title="Fair play rules" on={d.fp} disabled={locked} onChange={(fp) => set({ fp })} />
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
    </Pane>
  );
}

// MARK: - Pitch counts

function PitchCountsPage() {
  const c = usePalette();
  const { players } = useTeam().data!;
  const { draft: d, locked, set, pane } = useDraftPage('Pitch counts');
  const [open, setOpen] = useState<PitchingAgeBracket | null>(null);
  const mine = useMemo(() => teamBracket(players), [players]);
  const add = nextBracket(d.brackets);
  const ages = missingAgesNote(players);

  const preset = () => {
    const replace = () => { setOpen(null); set({ brackets: littleLeagueRows() }); };
    if (!d.brackets.length) { replace(); return; }
    Alert.alert('Use Little League pitch counts?', 'This replaces every age bracket on this page. You can change them after.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Replace', onPress: replace },
    ]);
  };

  return (
    <Pane {...pane}>
      {locked && <OwnerOnly />}
      {d.pc && !!ages && <Notice kind="warn">{ages}</Notice>}
      <Group note="Pitch counts from archived games set each pitcher's rest days. The lineup warns you when a pitcher still needs rest.">
        <ToggleLine title="Pitch counts" on={d.pc} disabled={locked} onChange={(pc) => set({ pc })} />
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
    </Pane>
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

function Stacked({ first, title, children }: { first?: boolean; title: string; children: ReactNode }) {
  const c = usePalette();
  return <Line first={first}><View style={{ flex: 1, gap: 8, paddingVertical: 4 }}><Text style={{ color: c.ink, fontSize: 16 }}>{title}</Text>{children}</View></Line>;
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
