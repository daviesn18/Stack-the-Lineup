// Android: starting a new team, from the team list and from Settings.

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { DEFAULT_INNING_COUNT } from '@/core/model';
import { createTeam } from '@/data/teams';
import { Button, Card, Field, Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

import { plainError } from './connection';

const COLORS: [hex: string, name: string][] = [
  ['1B2C5D', 'Navy'], ['0A84FF', 'Blue'], ['C62828', 'Red'], ['2E7D32', 'Green'],
  ['EF6C00', 'Orange'], ['6A1B9A', 'Purple'], ['F9A825', 'Gold'], ['212121', 'Black'],
];

/** The form itself; the page around it is the caller's. */
export function NewTeamForm({ onCancel, onCreated }: { onCancel?(): void; onCreated(id: string): void }) {
  const c = usePalette();
  const [name, setName] = useState('');
  const [coach, setCoach] = useState('');
  const [color, setColor] = useState(COLORS[0][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true); setError(null);
    const out = await createTeam({ name, coachName: coach, colorHex: color, gameInningCount: DEFAULT_INNING_COUNT });
    setBusy(false);
    if (out.ok) onCreated(out.teamId);
    else setError(out.reason === 'error' ? plainError(out.message) : "Couldn't create the team. Try again.");
  }

  return (
    <>
      <Card>
        <Field label="Team name" value={name} onChangeText={setName} placeholder="e.g. Mudcats 10U" autoFocus />
        <Field label="Your name" value={coach} onChangeText={setCoach} placeholder="Coach name" autoComplete="name" />
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>TEAM COLOR</Text>
        <View style={styles.colors} accessibilityRole="radiogroup">
          {COLORS.map(([hex, label]) => (
            <Pressable key={hex} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: hex === color }}
              onPress={() => setColor(hex)} style={[styles.colorRing, { borderColor: hex === color ? c.accent : 'transparent' }]}>
              <View style={[styles.color, { backgroundColor: `#${hex}` }]} />
            </Pressable>
          ))}
        </View>
      </Card>
      {error && <Notice kind="error">{error}</Notice>}
      <Button title="Create team" onPress={() => void create()} busy={busy} disabled={!name.trim()} />
      {onCancel && <Button title="Cancel" kind="secondary" onPress={onCancel} disabled={busy} />}
    </>
  );
}

const styles = StyleSheet.create({
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  colorRing: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  color: { width: 36, height: 36, borderRadius: 18 },
});
