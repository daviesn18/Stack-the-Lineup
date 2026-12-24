// Android: who's coming and the batting order, in one list. Drag the handle to
// reorder; tap a player to pick their spot or mark them absent. The order is
// saved once, when the row is dropped.

import { GripVertical } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { moveBatter, restoreAbsent, toggleAbsent } from '@/core/lineupOps';
import type { Player } from '@/core/model';
import { usePalette } from '@/ui/kit';
import { useWorkbench } from '@/workbench/state';

import { dropIndex, shiftOf } from './reorder';
import { Line, Section, styles as shared } from './parts';
import { Sheet } from './Sheet';

const ROW = 56;

export function BattingOrder({ editable }: { editable: boolean }) {
  const w = useWorkbench();
  const c = usePalette();
  const [drag, setDrag] = useState<{ from: number; startY: number; dy: number } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const batters = w.active;
  const absent = w.players.filter((p) => w.lineup.absentPlayerIDs.includes(p.id));
  const to = drag ? dropIndex(drag.from, drag.dy, ROW, batters.length) : 0;

  /** Until an order is saved, the roster order stands in for it. */
  const move = (id: string, at: number) => {
    const p = w.byId.get(id)!;
    w.edit((l) => moveBatter({ ...l, battingOrder: batters.map((b) => b.id) }, id, at), `${w.nameOf(p)} bats ${at + 1}${suffix(at + 1)}`);
  };
  const drop = () => {
    if (drag && to !== drag.from) move(batters[drag.from].id, to);
    setDrag(null);
  };
  const opened = openId ? w.byId.get(openId) : undefined;

  return (
    <ScrollView scrollEnabled={!drag} contentContainerStyle={shared.body}>
      {batters.length > 0 && (
        <Section title={editable ? `${batters.length} of ${w.players.length} coming · Drag to reorder, tap for more` : `${batters.length} of ${w.players.length} coming`}>
          {batters.map((p, i) => {
            const held = drag?.from === i;
            return (
              <View key={p.id} style={[styles.row, {
                backgroundColor: held ? c.ground : c.surface, borderTopColor: c.line, borderTopWidth: i ? StyleSheet.hairlineWidth : 0,
                transform: [{ translateY: drag ? (held ? drag.dy : shiftOf(i, drag.from, to) * ROW) : 0 }],
                zIndex: held ? 1 : 0, elevation: held ? 4 : 0,
              }]}>
                <Pressable disabled={!editable} onPress={() => setOpenId(p.id)} accessibilityRole="button"
                  accessibilityLabel={`${i + 1}, ${p.firstName} ${p.lastName}`} style={styles.main}>
                  <Text maxFontSizeMultiplier={1.3} style={[styles.spot, { color: c.accent }]}>{i + 1}</Text>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[styles.name, { color: c.ink }]}>{p.firstName} {p.lastName}</Text>
                  {!!p.number && <Text maxFontSizeMultiplier={1.3} style={{ color: c.muted, fontSize: 14 }}>#{p.number}</Text>}
                </Pressable>
                {editable && (
                  <View style={styles.handle} accessible={false} importantForAccessibility="no" testID={`handle-${i}`}
                    onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
                    onResponderGrant={(e) => setDrag({ from: i, startY: e.nativeEvent.pageY, dy: 0 })}
                    onResponderMove={(e) => { const y = e.nativeEvent.pageY; setDrag((d) => d && { ...d, dy: y - d.startY }); }}
                    onResponderRelease={drop} onResponderTerminate={() => setDrag(null)}>
                    <GripVertical size={22} color={c.muted} />
                  </View>
                )}
              </View>
            );
          })}
        </Section>
      )}
      {absent.length > 0 && (
        <Section title="Not coming">
          {absent.map((p, i) => (
            <Line key={p.id} first={i === 0}>
              <Text numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: 16 }}>{p.firstName} {p.lastName}</Text>
              {editable && (
                <Pressable accessibilityRole="button" accessibilityLabel={`${p.firstName} is coming`} hitSlop={12}
                  onPress={() => w.edit((l) => restoreAbsent(l, p.id), `${w.nameOf(p)} is coming and bats last`)}>
                  <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>Coming</Text>
                </Pressable>
              )}
            </Line>
          ))}
        </Section>
      )}
      {opened && <BatterSheet player={opened} count={batters.length} at={batters.findIndex((b) => b.id === opened.id)}
        onMove={(at) => { setOpenId(null); move(opened.id, at); }} onClose={() => setOpenId(null)}
        onAbsent={() => { setOpenId(null); w.edit((l) => toggleAbsent(l, opened.id), `${w.nameOf(opened)} marked absent`); }} />}
    </ScrollView>
  );
}

function BatterSheet({ player: p, count, at, onMove, onAbsent, onClose }: {
  player: Player; count: number; at: number; onMove(at: number): void; onAbsent(): void; onClose(): void;
}) {
  const c = usePalette();
  return (
    <Sheet title={`${p.firstName} ${p.lastName}`.trim()} subtitle={`Bats ${at + 1}${suffix(at + 1)}. Choose another spot:`} onClose={onClose}>
      <View style={styles.tiles}>
        {Array.from({ length: count }, (_, i) => (
          <Pressable key={i} accessibilityRole="button" accessibilityLabel={`Bat ${i + 1}${suffix(i + 1)}`} accessibilityState={{ selected: i === at }}
            onPress={() => (i === at ? onClose() : onMove(i))} style={[styles.tile, { backgroundColor: i === at ? c.accent : c.accentSoft }]}>
            <Text style={{ color: i === at ? '#fff' : c.accent, fontSize: 17, fontWeight: '700' }}>{i + 1}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={onAbsent} style={styles.absent}>
        <Text style={{ color: c.danger, fontSize: 16, fontWeight: '600' }}>Not coming to this game</Text>
      </Pressable>
    </Sheet>
  );
}

const suffix = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

const styles = StyleSheet.create({
  row: { height: ROW, flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, height: ROW, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14 },
  spot: { width: 28, fontSize: 17, fontWeight: '700' },
  name: { flex: 1, fontSize: 16, fontWeight: '500' },
  handle: { width: 56, height: ROW, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 },
  tile: { width: 52, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  absent: { minHeight: 56, paddingHorizontal: 20, justifyContent: 'center', marginTop: 8 },
});
