// Android: the team's players, with add, edit, and importing a pasted list or
// a GameChanger CSV.

import * as DocumentPicker from 'expo-document-picker';
import { ChevronDown, ChevronRight, ChevronUp, CircleUserRound, ClipboardList, FileDown, Search, UserPlus, Users, UserX } from 'lucide-react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import type { Player, PositionPreferenceTier } from '@/core/model';
import { matchKey, parseRosterCsv, ROSTER_CSV_ERRORS, type ImportedPlayer } from '@/core/rosterCsv';
import { signal } from '@/data/analytics';
import { isOwner, ownerDisplayName } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { Text, TextInput } from '@/ui/text';
import { plural } from '@/workbench/gameStatus';
import type { GateState, ProFeature } from '@/workbench/proGate';
import { parseRosterList } from '@/workbench/rosterList';
import { useWorkbench } from '@/workbench/state';
import { draftFromTeam, railStatus } from '@/workbench/teamSettings';
import { playerAvatar, TIER_STYLE } from '@/workbench/theme';

import { CoachesForm } from './CoachesForm';
import { Dismissible, Form, Line, Pill, Section, ToggleLine, useCanSave } from './parts';
import { PlayerForm } from './PlayerForm';
import { Screen, Tool } from './Screen';
import { SettingsForm } from './Settings';
import { Sheet } from './Sheet';
import { TeamSettingsForm } from './TeamSettings';

const byLastName = (a: Player, b: Player) =>
  a.lastName.localeCompare(b.lastName, undefined, { sensitivity: 'base' }) || a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' });

type RosterOpen = 'import' | 'paste' | { csv: ImportedPlayer[] } | { player: string } | 'new' | 'settings' | 'account' | null;

export function RosterScreen({ editable, gateOf }: { editable: boolean; gateOf(f: ProFeature): GateState }) {
  const [open, setOpen] = useState<RosterOpen>(null);
  const w = useWorkbench();
  const c = usePalette();
  const { clearRoster } = useTeam();
  const canSave = useCanSave();
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const t = q.trim().toLowerCase();
  const shown = w.players.filter((p) => !t || `${p.firstName} ${p.lastName}`.toLowerCase().includes(t)).sort(byLastName);
  const close = () => setOpen(null);
  const prefs = gateOf('player_preferences') === 'open';

  const askClear = () => Alert.alert('Clear all players?', `This takes ${w.players.length === 1 ? 'your one player' : `all ${w.players.length} players`} off the roster and empties your lineups. Archived games keep them. You can't undo this.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Clear all', style: 'destructive', onPress: () => {
      if (!canSave()) return;
      clearRoster();
      w.showToast('Roster cleared');
    } },
  ]);

  const pickCsv = async () => {
    close();
    setError(null);
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    if (r.canceled) return;
    signal('roster.import.started');
    try {
      const parsed = parseRosterCsv(await (await fetch(r.assets[0].uri)).text());
      if (parsed.ok) setOpen({ csv: parsed.players });
      else { signal('roster.import.failed', { reason: parsed.error }); setError(ROSTER_CSV_ERRORS[parsed.error]); }
    } catch {
      signal('roster.import.failed', { reason: 'read_error' });
      setError("Couldn't read the file. It may be corrupted.");
    }
  };
  const editing = open && typeof open === 'object' && 'player' in open ? w.byId.get(open.player) : undefined;

  // Forms sit outside the scroll view, or the first tap with the keyboard up is lost.
  return (
    <>
    <Screen title="Players" tools={<Tool label="Account and settings" onPress={() => setOpen('account')}><CircleUserRound size={24} color={c.accent} /></Tool>}>
      <TeamCard gateOf={gateOf} onSettings={() => setOpen('settings')} />
      {editable && (
        <Section>
          <Line first onPress={() => setOpen('import')}>
            <View style={[styles.addIcon, { backgroundColor: c.accentSoft }]}><UserPlus size={19} color={c.accent} /></View>
            <Text style={{ flex: 1, color: c.ink, fontSize: 17 }}>Add players</Text>
            <ChevronDown size={20} color={c.muted} />
          </Line>
        </Section>
      )}
      {error && <Dismissible kind="error" text={error} onPress={() => setError(null)} />}
      {w.players.length > 8 && (
        <View style={[styles.search, { backgroundColor: c.surface }]}>
          <Search size={18} color={c.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search players" accessibilityLabel="Search players" placeholderTextColor={c.muted}
            autoCorrect={false} style={{ flex: 1, minHeight: 48, color: c.ink, fontSize: 16 }} />
        </View>
      )}
      {w.players.length === 0 && <Notice>{editable ? 'No players yet. Add them one at a time, or import a list.' : 'No players yet.'}</Notice>}
      {w.players.length > 0 && shown.length === 0 && <Text style={{ color: c.muted, fontSize: 15, padding: 8 }}>No players match “{q.trim()}”.</Text>}
      {shown.length > 0 && (
        <Section title={`Roster · ${plural(w.players.length, 'player')}`}>
          {shown.map((p, i) => <PlayerRow key={p.id} p={p} first={i === 0} prefs={prefs} onPress={editable ? () => setOpen({ player: p.id }) : undefined} />)}
        </Section>
      )}
      {isOwner(w.access) && w.players.length > 0 && !t && (
        <Section>
          <Line first onPress={askClear} label="Clear all players">
            <UserX size={21} color={c.danger} />
            <Text style={{ flex: 1, color: c.danger, fontSize: 17 }}>Clear all players</Text>
          </Line>
        </Section>
      )}
    </Screen>

      {open === 'import' && (
        <Sheet title="Add players" onClose={close}>
          <Line first onPress={() => setOpen('new')}>
            <UserPlus size={22} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Add one player</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>Name, number and positions</Text>
            </View>
          </Line>
          <Line onPress={() => setOpen('paste')}>
            <ClipboardList size={22} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Paste a list of names</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>One player per line</Text>
            </View>
          </Line>
          <Line onPress={() => void pickCsv()}>
            <FileDown size={22} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Import from GameChanger</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>Choose the roster or season stats CSV</Text>
            </View>
          </Line>
        </Sheet>
      )}
      {open === 'paste' && <PasteForm onClose={close} />}
      {open && typeof open === 'object' && 'csv' in open && <CsvForm players={open.csv} onClose={close} />}
      {open === 'new' && <PlayerForm gateOf={gateOf} onClose={close} />}
      {editing && <PlayerForm key={editing.id} player={editing} gateOf={gateOf} onClose={close} />}
      {open === 'account' && <SettingsForm onClose={close} />}
      {open === 'settings' && <TeamSettingsForm onClose={close} />}
    </>
  );
}

/** Which team this is, its settings, the way to the others, and who coaches it. */
function TeamCard({ gateOf, onSettings }: { gateOf(f: ProFeature): GateState; onSettings(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const router = useRouter();
  const [coaches, setCoaches] = useState(false);
  const [setup, setSetup] = useState(false);
  const status = railStatus(draftFromTeam(w.team));
  const name = w.team.name || 'Untitled team';
  const Chevron = setup ? ChevronUp : ChevronDown;
  const others = w.access.coaches.length;
  const who = !isOwner(w.access) ? `Shared by ${ownerDisplayName(w.access)}` : others ? `You and ${others} ${others === 1 ? 'assistant' : 'assistants'}` : 'Invite an assistant';
  return (
    <Section>
      <View style={styles.team}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}, team settings`} onPress={onSettings} style={({ pressed }) => [styles.teamName, { opacity: pressed ? 0.5 : 1 }]}>
          <View style={[styles.color, { backgroundColor: `#${w.team.colorHex}`, borderColor: c.line }]} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: c.ink, fontSize: 20, fontWeight: '700', letterSpacing: -0.3 }}>{name}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>Team settings</Text>
          </View>
          <ChevronRight size={20} color={c.muted} />
        </Pressable>
        <View style={{ width: StyleSheet.hairlineWidth, height: 32, backgroundColor: c.line }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Switch team" hitSlop={14} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
          <Text style={{ color: c.accent, fontSize: 16, fontWeight: '500' }}>Switch</Text>
        </Pressable>
      </View>
      <Line onPress={() => setCoaches(true)} label={`Coaches, ${who}`}>
        <Users size={21} color={c.accent} />
        <Text style={{ color: c.ink, fontSize: 17 }}>Coaches</Text>
        <Text numberOfLines={1} style={{ flex: 1, textAlign: 'right', color: c.muted, fontSize: 15 }}>{who}</Text>
        <ChevronRight size={20} color={c.muted} />
      </Line>
      <Pressable accessibilityRole="button" accessibilityLabel="Team setup" accessibilityState={{ expanded: setup }} onPress={() => setSetup(!setup)}
        style={[styles.setup, { borderTopColor: c.line }]}>
        <Text style={{ color: c.muted, fontSize: 15, fontWeight: '500' }}>Team setup</Text>
        <Chevron size={18} color={c.muted} />
      </Pressable>
      {setup && (
        <View style={styles.pills}>
          <Pill text={`${w.team.gameInningCount} innings`} color="teal" />
          <Pill text={`Fair play: ${status.fair}`} color={status.fair === 'Paused' ? 'gray' : 'green'} />
          <Pill text={`Pitching: ${status.pitch}`} color={status.pitch === 'Paused' ? 'gray' : 'green'} />
        </View>
      )}
      {coaches && <CoachesForm gateOf={gateOf} onClose={() => setCoaches(false)} />}
    </Section>
  );
}

function PlayerRow({ p, first, prefs, onPress }: { p: Player; first: boolean; prefs: boolean; onPress?(): void }) {
  const c = usePalette();
  const av = playerAvatar(prefs ? p : { positionPreferences: {} });
  const at = (tier: PositionPreferenceTier) => Object.entries(p.positionPreferences).filter(([, t]) => t === tier).map(([pos]) => pos).join(', ');
  const plays = [['Strength', at('Strength')], ['Capable', at('Capable')]] as const;
  const avoid = [['Never', at('Never')], ['Emergency', at('Emergency') && `${at('Emergency')}*`]] as const;
  const label = [`${p.firstName} ${p.lastName}`.trim(), p.number && `#${p.number}`, p.leagueAge !== undefined && `Age ${p.leagueAge}`,
    ...(prefs ? [...plays, ...avoid].map(([tier, list]) => list && `${tier} ${list}`) : [])].filter(Boolean).join(', ');
  return (
    <Line first={first} onPress={onPress} label={label}>
      <View style={[styles.avatar, { backgroundColor: av.bg }]}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: av.fg, fontSize: 15, fontWeight: '600' }}>{`${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase() || '?'}</Text>
      </View>
      <View style={{ flex: 1, gap: 8, paddingVertical: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, color: c.ink, fontSize: 17 }}>{p.firstName} {p.lastName}</Text>
          {!!p.number && <View style={[styles.number, { backgroundColor: c.line }]}><Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>#{p.number}</Text></View>}
        </View>
        {prefs && [...plays, ...avoid].some(([, list]) => list) && (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Tags title="Plays" tags={plays} />
            <Tags title="Avoid" tags={avoid} />
          </View>
        )}
      </View>
      {onPress && <ChevronRight size={20} color={c.muted} style={{ alignSelf: 'flex-start', marginTop: 8 }} />}
    </Line>
  );
}

/** Positions a player plays, or avoids, colored by how strongly. */
function Tags({ title, tags }: { title: string; tags: readonly (readonly [PositionPreferenceTier, string])[] }) {
  const c = usePalette();
  return (
    <View style={{ flex: 1, gap: 5, alignItems: 'flex-start' }}>
      {tags.some(([, list]) => list) && <Text maxFontSizeMultiplier={1.2} style={{ color: c.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6 }}>{title.toUpperCase()}</Text>}
      {tags.filter(([, list]) => list).map(([tier, list]) => (
        <View key={tier} style={[styles.number, { backgroundColor: TIER_STYLE[tier].bg }]}><Text numberOfLines={1} style={{ color: TIER_STYLE[tier].fg, fontSize: 13, fontWeight: '600' }}>{list}</Text></View>
      ))}
    </View>
  );
}

function useAddAll() {
  const { addPlayer } = useTeam();
  const w = useWorkbench();
  return (list: ImportedPlayer[]) => {
    for (const p of list) addPlayer({ firstName: p.firstName, lastName: p.lastName, number: p.number, positionPreferences: {} });
    w.showToast(`Added ${plural(list.length, 'player')}`);
  };
}

function PasteForm({ onClose }: { onClose(): void }) {
  const c = usePalette();
  const addAll = useAddAll();
  const canSave = useCanSave();
  const [text, setText] = useState('');
  const parsed = parseRosterList(text);
  return (
    <Form title="Paste a list" save={parsed.length ? `Add ${parsed.length}` : 'Add'} saveDisabled={!parsed.length} dirty={!!text.trim()} onClose={onClose}
      onSave={() => {
        if (!canSave()) return;
        addAll(parsed);
        signal('roster.bulk_add.completed', { count: parsed.length, withNumbers: parsed.filter((p) => p.number).length });
        onClose();
      }}>
      <Text style={{ color: c.muted, fontSize: 15 }}>One player per line, with a jersey number if you have it, like “Jake Rivera 4”.</Text>
      <TextInput multiline autoFocus value={text} onChangeText={setText} accessibilityLabel="Players, one per line" textAlignVertical="top" autoCapitalize="words"
        autoCorrect={false} style={[styles.paste, { color: c.ink, backgroundColor: c.surface, borderColor: c.line }]} />
    </Form>
  );
}

/** What the CSV holds, before adding it. Players already on the roster are left out unless the coach says otherwise. */
function CsvForm({ players, onClose }: { players: ImportedPlayer[]; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const addAll = useAddAll();
  const canSave = useCanSave();
  const [skip, setSkip] = useState(true);
  const existing = new Set(w.players.map(matchKey));
  const dupes = players.filter((p) => existing.has(matchKey(p))).length;
  const toAdd = skip ? players.filter((p) => !existing.has(matchKey(p))) : players;
  return (
    <Form title="Import players" save={toAdd.length ? `Add ${toAdd.length}` : 'Add'} saveDisabled={!toAdd.length} dirty={false} onClose={onClose}
      onSave={() => {
        if (!canSave()) return;
        addAll(toAdd);
        signal('roster.import.completed', { count: toAdd.length });
        onClose();
      }}>
      {dupes > 0 && (
        <Section>
          <ToggleLine title={`Skip ${dupes} already on the roster`} on={skip} onChange={setSkip} />
        </Section>
      )}
      <Section title={`Found ${plural(players.length, 'player')}`}>
        {players.map((p, i) => {
          const dupe = existing.has(matchKey(p));
          return (
            <Line key={i} first={i === 0}>
              <Text style={{ flex: 1, color: dupe && skip ? c.muted : c.ink, fontSize: 16 }}>{p.firstName} {p.lastName}</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>{dupe ? 'On roster' : p.number && `#${p.number}`}</Text>
            </Line>
          );
        })}
      </Section>
    </Form>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, paddingHorizontal: 16 },
  team: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 8 },
  teamName: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  setup: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 18, paddingBottom: 16 },
  color: { width: 32, height: 32, borderRadius: 16, borderWidth: 1 },
  addIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  number: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  avatar: { alignSelf: 'flex-start', marginTop: 4, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  paste: { minHeight: 240, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16, lineHeight: 24 },
});
