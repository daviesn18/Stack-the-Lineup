// Android: the team's players, with add, edit, and importing a pasted list or
// a GameChanger CSV.

import * as DocumentPicker from 'expo-document-picker';
import { ClipboardList, FileDown, Search } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Player } from '@/core/model';
import { matchKey, parseRosterCsv, ROSTER_CSV_ERRORS, type ImportedPlayer } from '@/core/rosterCsv';
import { signal } from '@/data/analytics';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { plural } from '@/workbench/gameStatus';
import type { GateState, ProFeature } from '@/workbench/proGate';
import { parseRosterList } from '@/workbench/rosterList';
import { useWorkbench } from '@/workbench/state';
import { playerAvatar } from '@/workbench/theme';

import { Dismissible, Form, Line, Section, styles as shared, TierPill, ToggleLine, useCanSave } from './parts';
import { PlayerForm } from './PlayerForm';
import { Sheet } from './Sheet';

const byLastName = (a: Player, b: Player) =>
  a.lastName.localeCompare(b.lastName, undefined, { sensitivity: 'base' }) || a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' });

export type RosterOpen = 'import' | 'paste' | { csv: ImportedPlayer[] } | { player: string } | 'new' | null;

export function RosterScreen({ editable, gateOf, open, setOpen }: {
  editable: boolean; gateOf(f: ProFeature): GateState; open: RosterOpen; setOpen(o: RosterOpen): void;
}) {
  const w = useWorkbench();
  const c = usePalette();
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const t = q.trim().toLowerCase();
  const shown = w.players.filter((p) => !t || `${p.firstName} ${p.lastName}`.toLowerCase().includes(t)).sort(byLastName);
  const close = () => setOpen(null);
  const prefs = gateOf('player_preferences') === 'open';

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

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={shared.body}>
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
        <Section title={plural(w.players.length, 'player')}>
          {shown.map((p, i) => <PlayerRow key={p.id} p={p} first={i === 0} prefs={prefs} onPress={editable ? () => setOpen({ player: p.id }) : undefined} />)}
        </Section>
      )}

      {open === 'import' && (
        <Sheet title="Import players" onClose={close}>
          <Line first onPress={() => setOpen('paste')}>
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
    </ScrollView>
  );
}

function PlayerRow({ p, first, prefs, onPress }: { p: Player; first: boolean; prefs: boolean; onPress?(): void }) {
  const c = usePalette();
  const av = playerAvatar(prefs ? p : { positionPreferences: {} });
  const strong = Object.entries(p.positionPreferences).filter(([, t]) => t === 'Strength').map(([pos]) => pos);
  const facts = [p.number && `#${p.number}`, p.leagueAge !== undefined && `Age ${p.leagueAge}`].filter(Boolean).join(' · ');
  return (
    <Line first={first} onPress={onPress} label={[`${p.firstName} ${p.lastName}`.trim(), facts].filter(Boolean).join(', ')}>
      <View style={[styles.avatar, { backgroundColor: av.bg }]}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: av.fg, fontSize: 14, fontWeight: '700' }}>{`${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase() || '?'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16, fontWeight: '500' }}>{p.firstName} {p.lastName}</Text>
        {!!facts && <Text style={{ color: c.muted, fontSize: 14 }}>{facts}</Text>}
      </View>
      {prefs && strong.length > 0 && <TierPill tier="Strength">{strong.length > 3 ? `${strong.slice(0, 3).join(' ')} +${strong.length - 3}` : strong.join(' ')}</TierPill>}
    </Line>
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
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 14 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  paste: { minHeight: 240, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16, lineHeight: 24 },
});
