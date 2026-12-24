// Android: set the defense one inning at a time. Tap a spot to choose who plays
// it, or a player on the bench to choose where they go. Choosing a player who's
// already on the field swaps the two, as on iOS and the web. Uses the same
// lineup state as the web (workbench/state), without its drag and drop.

import { CircleCheck, TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { openPositions } from '@/core/fairPlay';
import { isInfield, POSITION_NAMES, type FieldPosition, type Player } from '@/core/model';
import { usePalette } from '@/ui/kit';
import { plural } from '@/workbench/gameStatus';
import type { GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';
import { badgeColor, C, TIER_STYLE } from '@/workbench/theme';

import { Dismissible } from './parts';
import { Sheet } from './Sheet';
import { inningState, pickerRows } from './spots';

type Open = { kind: 'spot'; pos: FieldPosition } | { kind: 'player'; id: string } | { kind: 'issues' } | null;

export function DefenseScreen({ editable, gateOf }: { editable: boolean; gateOf(f: ProFeature): GateState }) {
  const w = useWorkbench();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const bench = w.active.filter((p) => { const x = w.posOf(p.id, w.inning); return x === undefined || x === 'Bench'; });
  const away = w.active.filter((p) => w.posOf(p.id, w.inning) === 'ABS');

  return (
    <View style={{ flex: 1 }}>
      <InningStrip />
      <ScrollView contentContainerStyle={styles.body}>
        {w.fillNotes?.incompleteMessage && <Dismissible kind="warn" text={w.fillNotes.incompleteMessage} onPress={w.clearFillNotes} />}
        {w.fillNotes?.noticeMessage && <Dismissible text={w.fillNotes.noticeMessage} onPress={w.clearFillNotes} />}
        <IssuesRow onPress={() => setOpen({ kind: 'issues' })} />
        <Field editable={editable} onPick={(pos) => setOpen({ kind: 'spot', pos })} />
        <Group title={`Bench · Inning ${w.inning + 1}`} empty="Nobody" players={bench} editable={editable} onPick={(id) => setOpen({ kind: 'player', id })} />
        {away.length > 0 && (
          <Group title="Not here this inning" empty="" players={away} editable={editable} onPick={(id) => setOpen({ kind: 'player', id })} />
        )}
      </ScrollView>
      {open?.kind === 'spot' && <SpotSheet pos={open.pos} showPreferences={gateOf('player_preferences') === 'open'} onClose={close} />}
      {open?.kind === 'player' && w.byId.has(open.id) && <PlayerSheet player={w.byId.get(open.id)!} onClose={close} />}
      {open?.kind === 'issues' && <IssuesSheet onClose={close} />}
    </View>
  );
}

function InningStrip() {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <View style={{ backgroundColor: c.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.innings} accessibilityRole="tablist">
        {w.lineup.innings.map((_, i) => {
          const on = i === w.inning;
          const left = openPositions(w.lineup, i, w.players, w.team.fairPlayConfig).length;
          const state = inningState(left, w.positions.length, w.active.length);
          const status = state === 'done' ? 'filled' : state === 'partial' ? `${left} open` : 'empty';
          return (
            <Pressable key={i} accessibilityRole="tab" accessibilityLabel={`Inning ${i + 1}, ${status}`} accessibilityState={{ selected: on }}
              onPress={() => w.setInning(i)} style={[styles.inning, { backgroundColor: on ? c.accent : c.ground }]}>
              <Text style={[styles.inningText, { color: on ? '#fff' : c.ink }]}>{i + 1}</Text>
              <View style={styles.mark}>
                {state === 'done'
                  ? <CircleCheck size={13} color={on ? '#fff' : C.green} strokeWidth={3} />
                  : <View style={[styles.dot, { backgroundColor: on ? 'rgba(255,255,255,0.85)' : state === 'partial' ? C.orange : C.gray3 }]} />}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Where each spot sits, as a percentage of the field's width and height. */
const SPOTS: Partial<Record<FieldPosition, [x: number, y: number]>> = {
  CF: [50, 11], LF: [15, 28], RF: [85, 28], LCF: [35, 11], RCF: [65, 11],
  SS: [32, 45], '2B': [68, 45], '3B': [14, 65], '1B': [86, 65], P: [50, 64], C: [50, 90],
};

function Field({ editable, onPick }: { editable: boolean; onPick(pos: FieldPosition): void }) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <View style={styles.field}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Path d="M50 94 L-4 44 Q50 -44 104 44 Z" fill="rgba(52,199,89,0.14)" />
        <Path d="M50 44 L77 69 L50 94 L23 69 Z" fill="rgba(48,176,199,0.20)" />
      </Svg>
      {w.positions.map((pos) => {
        const at = SPOTS[pos];
        if (!at) return null;
        const p = w.holder(w.inning, pos);
        return (
          <Pressable key={pos} disabled={!editable} onPress={() => onPick(pos)} accessibilityRole="button"
            accessibilityLabel={`${POSITION_NAMES[pos]}: ${p ? `${p.firstName} ${p.lastName}` : 'open'}`}
            style={({ pressed }) => [styles.spot, { left: `${at[0]}%`, top: `${at[1]}%`, opacity: pressed ? 0.6 : 1 }]}>
            <View style={[styles.badge, { backgroundColor: badgeColor(pos) }]}><Text style={styles.badgeText}>{pos}</Text></View>
            <View style={[styles.name, { backgroundColor: c.surface, borderColor: p ? c.line : C.orange, borderStyle: p ? 'solid' : 'dashed' }]}>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 14, fontWeight: '600', color: p ? c.ink : c.warn }}>
                {p ? w.nameOf(p) : 'Open'}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Group({ title, empty, players, editable, onPick }: {
  title: string; empty: string; players: Player[]; editable: boolean; onPick(id: string): void;
}) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <View style={[styles.group, { backgroundColor: c.surface }]}>
      <Text style={[styles.groupTitle, { color: c.muted }]}>{title}</Text>
      <View style={styles.chips}>
        {players.map((p) => {
          const again = w.issues.some((i) => i.pid === p.id && i.cells?.includes(w.inning));
          return (
            <Pressable key={p.id} disabled={!editable} onPress={() => onPick(p.id)} accessibilityRole="button"
              accessibilityLabel={`${p.firstName} ${p.lastName}${again ? ', sits back to back' : ''}`}
              style={({ pressed }) => [styles.chip, { borderColor: again ? c.danger : c.line, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ color: again ? c.danger : c.ink, fontSize: 15, fontWeight: '500' }}>{w.nameOf(p)}</Text>
            </Pressable>
          );
        })}
        {players.length === 0 && <Text style={{ color: c.muted, fontSize: 15 }}>{empty}</Text>}
      </View>
    </View>
  );
}

function SpotSheet({ pos, showPreferences, onClose }: { pos: FieldPosition; showPreferences: boolean; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const holder = w.holder(w.inning, pos);
  const rows = pickerRows({ lineup: w.lineup, active: w.active, inning: w.inning, pos, showPreferences });
  return (
    <Sheet title={`${POSITION_NAMES[pos]} · Inning ${w.inning + 1}`} subtitle={holder ? `Now: ${holder.firstName} ${holder.lastName}` : 'Open'} onClose={onClose}>
      {holder && (
        <Pressable accessibilityRole="button" style={styles.row} onPress={() => { onClose(); w.place(holder.id, w.inning, 'Bench', 'picker'); }}>
          <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>Move {holder.firstName} to the bench</Text>
        </Pressable>
      )}
      {rows.filter((r) => r.player.id !== holder?.id).map(({ player: p, now, tier }) => (
        <Pressable key={p.id} accessibilityRole="button" style={({ pressed }) => [styles.row, { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth, backgroundColor: pressed ? c.accentSoft : 'transparent' }]}
          onPress={() => { onClose(); w.place(p.id, w.inning, pos, 'picker'); }}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontSize: 16 }}>{p.firstName} {p.lastName}</Text>
          {tier && <View style={[styles.tier, { backgroundColor: TIER_STYLE[tier].bg }]}><Text style={{ color: TIER_STYLE[tier].fg, fontSize: 12, fontWeight: '600' }}>{tier}</Text></View>}
          <View style={[styles.now, { backgroundColor: now && now !== 'Bench' ? badgeColor(now) : C.gray5 }]}>
            <Text style={{ color: now && now !== 'Bench' ? '#fff' : '#3C3C43', fontSize: 12, fontWeight: '700' }}>{now ?? '—'}</Text>
          </View>
        </Pressable>
      ))}
    </Sheet>
  );
}

function PlayerSheet({ player: p, onClose }: { player: Player; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const absent = w.posOf(p.id, w.inning) === 'ABS';
  const put = (pos: FieldPosition) => { onClose(); w.place(p.id, w.inning, pos, 'menu'); };
  return (
    <Sheet title={`${p.firstName} ${p.lastName}`.trim()} subtitle={`Inning ${w.inning + 1}: choose a position`} onClose={onClose}>
      <View style={styles.tiles}>
        {w.positions.map((pos) => {
          const holder = w.holder(w.inning, pos);
          return (
            <Pressable key={pos} accessibilityRole="button" onPress={() => put(pos)}
              accessibilityLabel={`${POSITION_NAMES[pos]}, ${holder ? `now ${holder.firstName}` : 'open'}`}
              style={({ pressed }) => [styles.tile, { backgroundColor: isInfield(pos) ? C.infieldTint : C.outfieldTint, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '700' }}>{pos}</Text>
              <Text numberOfLines={1} style={{ color: holder ? c.muted : c.warn, fontSize: 12 }}>{holder ? w.nameOf(holder) : 'Open'}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable accessibilityRole="button" style={styles.row} onPress={() => put(absent ? 'Bench' : 'ABS')}>
        <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>{absent ? 'Here this inning (to bench)' : 'Not here this inning'}</Text>
      </Pressable>
    </Sheet>
  );
}

function IssuesRow({ onPress }: { onPress(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const started = w.lineup.innings.some((inn) => Object.keys(inn.assignments).length > 0);
  if (!started) return null;
  const n = w.issues.length;
  return (
    <Pressable disabled={n === 0} onPress={onPress} accessibilityRole={n ? 'button' : 'text'} style={[styles.issues, { backgroundColor: c.surface }]}>
      {n === 0 ? <CircleCheck size={18} color={C.green} /> : <TriangleAlert size={18} color={c.warn} />}
      <Text style={{ flex: 1, color: c.ink, fontSize: 15 }}>{n === 0 ? 'Fair play looks good' : plural(n, 'thing') + ' to check'}</Text>
      {n > 0 && <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>Review</Text>}
    </Pressable>
  );
}

function IssuesSheet({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <Sheet title="To check" subtitle="Tap one to open its inning" onClose={onClose}>
      {w.issues.map((i) => (
        <Pressable key={i.key} accessibilityRole="button" onPress={() => { onClose(); w.setInning(i.inning); }}
          style={[styles.row, { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
          <TriangleAlert size={18} color={i.severity === 'red' ? c.danger : c.warn} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{i.title}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>{i.detail}</Text>
          </View>
        </Pressable>
      ))}
    </Sheet>
  );
}

const SPOT_W = 104;
const styles = StyleSheet.create({
  innings: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  inning: { width: 48, height: 50, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 2 },
  inningText: { fontSize: 17, fontWeight: '700' },
  mark: { height: 14, justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  body: { padding: 12, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center', paddingBottom: 88 },
  field: { width: '100%', aspectRatio: 0.92, overflow: 'hidden' },
  spot: { position: 'absolute', width: SPOT_W, marginLeft: -SPOT_W / 2, marginTop: -30, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 3 },
  badge: { minWidth: 34, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 4, alignItems: 'center' },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  name: { maxWidth: SPOT_W - 6, borderRadius: 7, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  group: { borderRadius: 12, padding: 14, gap: 10 },
  groupTitle: { fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 22, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 20, paddingVertical: 8 },
  tier: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  now: { minWidth: 48, borderRadius: 5, paddingVertical: 4, paddingHorizontal: 4, alignItems: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingBottom: 8 },
  tile: { width: '31%', flexGrow: 1, minHeight: 56, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  issues: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderRadius: 12, paddingHorizontal: 14 },
});
