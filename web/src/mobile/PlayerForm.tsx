// Android: add or edit a player. The same fields and rules as the web's player
// panel (workbench/RosterScreen).

import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import type { FieldPosition, HittingArchetype, Player, PositionPreferenceTier } from '@/core/model';
import { signal } from '@/data/analytics';
import { useTeam } from '@/data/teamStore';
import { Field, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import type { GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';
import { badgeColor, TIER_STYLE } from '@/workbench/theme';

import { Form, Line, Section, SeePro, Segmented, useCanSave } from './parts';

const TIERS: [PositionPreferenceTier | undefined, string][] = [
  ['Strength', 'Strength'], ['Capable', 'Capable'], [undefined, 'No pref'], ['Emergency', 'Emerg.'], ['Never', 'Never'],
];
const AXES = [
  { key: 'hitting', label: 'Hitting', options: ['Power', 'Gap', 'Singles'] },
  { key: 'speed', label: 'Speed', options: ['Fast', 'Medium', 'Slow'] },
  { key: 'onBase', label: 'OBP', options: ['High', 'Medium', 'Low'] },
] as const;
const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n);

export function PlayerForm({ player, gateOf, onClose }: { player?: Player; gateOf(f: ProFeature): GateState; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { addPlayer, updatePlayer, deletePlayer } = useTeam();
  const canSave = useCanSave();
  const [first, setFirst] = useState(player?.firstName ?? '');
  const [last, setLast] = useState(player?.lastName ?? '');
  const [num, setNum] = useState(player?.number ?? '');
  const [age, setAge] = useState(player?.leagueAge === undefined ? '' : String(player.leagueAge));
  const [prefs, setPrefs] = useState<Player['positionPreferences']>({ ...player?.positionPreferences });
  const [arch, setArch] = useState<HittingArchetype>({ ...player?.hittingArchetype });
  const [dirty, setDirty] = useState(false);
  const change = <T,>(set: (v: T) => void) => (v: T) => { setDirty(true); set(v); };
  const name = `${first.trim()} ${last.trim()}`.trim();
  const prefsOn = gateOf('player_preferences');

  const save = () => {
    if (!canSave()) return;
    const fields: Omit<Player, 'id'> = {
      firstName: first.trim(), lastName: last.trim(), number: num.trim(), positionPreferences: prefs,
      ...(age ? { leagueAge: Number(age) } : {}),
      ...(arch.hitting || arch.speed || arch.onBase ? { hittingArchetype: arch } : {}),
    };
    if (player) updatePlayer({ ...fields, id: player.id }); else addPlayer(fields);
    const tiers = Object.values(prefs);
    if (tiers.length) {
      signal('player.preferences.set', {
        strengthCount: tiers.filter((t) => t === 'Strength').length, neverCount: tiers.filter((t) => t === 'Never').length,
      });
    }
    w.showToast(`${player ? 'Saved' : 'Added'} ${name}`);
    onClose();
  };
  const remove = () => Alert.alert(`Remove ${name || 'this player'}?`, 'They come off the roster, the batting order and this lineup. Archived games keep them.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => {
      if (!player || !canSave()) return;
      deletePlayer(player.id);
      w.showToast(`Removed ${player.firstName} ${player.lastName}`.trim());
      onClose();
    } },
  ]);
  const setTier = (pos: FieldPosition, t: PositionPreferenceTier | undefined) => {
    const next = { ...prefs };
    if (t) next[pos] = t; else delete next[pos];
    change(setPrefs)(next);
  };
  const setAxis = (key: keyof HittingArchetype, v: string | undefined) => {
    const next = { ...arch } as Record<string, string | undefined>;
    if (v) next[key] = v; else delete next[key];
    change(setArch)(next as HittingArchetype);
  };

  return (
    <Form title={player ? 'Edit player' : 'Add player'} save={player ? 'Save' : 'Add'} saveDisabled={!first.trim()} dirty={dirty} onSave={save} onClose={onClose}>
      <View style={styles.pair}>
        <View style={{ flex: 1 }}><Field label="First name" value={first} onChangeText={change(setFirst)} autoCapitalize="words" autoFocus={!player} /></View>
        <View style={{ flex: 1 }}><Field label="Last name" value={last} onChangeText={change(setLast)} autoCapitalize="words" /></View>
      </View>
      <View style={{ gap: 6 }}>
        <View style={styles.pair}>
          <View style={{ flex: 1 }}><Field label="Number" value={num} onChangeText={(v) => change(setNum)(digits(v, 3))} keyboardType="number-pad" /></View>
          <View style={{ flex: 1 }}><Field label="League age" value={age} onChangeText={(v) => change(setAge)(digits(v, 2))} keyboardType="number-pad" /></View>
        </View>
        <Text style={{ color: c.muted, fontSize: 13 }}>League age is used for pitch count rules.</Text>
      </View>

      {prefsOn === 'locked' && (
        <Section title="Positions and hitting">
          <Line first><View style={{ flex: 1 }}>
            <Text style={{ color: c.muted, fontSize: 15 }}>Position preferences and hitting archetypes are part of Pro. Anything already set is kept.</Text>
            <SeePro feature="player_preferences" />
          </View></Line>
        </Section>
      )}
      {prefsOn === 'open' && (
        <>
          <Section title="Positions" action={Object.keys(prefs).length ? 'Clear all' : undefined} onAction={() => change(setPrefs)({})}>
            <View style={styles.block}>
              {w.positions.map((pos) => (
                <View key={pos} style={styles.choice}>
                  <View style={[styles.badge, { backgroundColor: badgeColor(pos) }]}><Text maxFontSizeMultiplier={1.2} style={styles.badgeText}>{pos}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Segmented label={pos} value={prefs[pos]} options={TIERS} onChange={(t) => setTier(pos, t)} look={(t) => t && TIER_STYLE[t]} />
                  </View>
                </View>
              ))}
              <Text style={{ color: c.muted, fontSize: 13 }}>
                Auto-Fill prefers Strength and Capable, uses Emergency as a last resort, and never assigns Never.
              </Text>
            </View>
          </Section>
          <Section title="Hitting archetype" action={Object.keys(arch).length ? 'Clear all' : undefined} onAction={() => change(setArch)({})}>
            <View style={styles.block}>
              {AXES.map(({ key, label, options }) => (
                <View key={key} style={{ gap: 4 }}>
                  <Text style={{ color: c.ink, fontSize: 14 }}>{label}</Text>
                  <Segmented<string | undefined> label={label} value={arch[key]} onChange={(v) => setAxis(key, v)}
                    options={[...options.map((o) => [o, o] as const), [undefined, 'No pref'] as const]} />
                </View>
              ))}
            </View>
          </Section>
        </>
      )}
      {player && (
        <Pressable accessibilityRole="button" onPress={remove} style={styles.remove}>
          <Text style={{ color: c.danger, fontSize: 16, fontWeight: '600' }}>Remove player</Text>
        </Pressable>
      )}
    </Form>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 12 },
  block: { padding: 12, gap: 10 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { width: 40, borderRadius: 6, paddingVertical: 6, alignItems: 'center' },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  remove: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
