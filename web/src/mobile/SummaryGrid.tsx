// Android: Position Summary, the whole game in one table, as on the iPhone
// (PositionSummaryView, QuickSetSheet). By player or by position, and who can
// pitch (Pitching.tsx); tapping a
// cell sets it for one inning or several. The names and the inning numbers stay
// put while the cells scroll. Choosing a spot someone holds swaps the two, as
// everywhere else on Android and the web.

import { Check, ShieldCheck, TriangleAlert, Zap } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';

import { isInfield, isNonFielding, isOutfield, POSITION_NAMES, type FieldPosition, type Player } from '@/core/model';
import { usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import type { GateContext, GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';
import { badgeColor, C, TIER_STYLE } from '@/workbench/theme';

import { Line, proOnly, Section, Segmented } from './parts';
import { pitchInfo } from './pitchers';
import { PitchingList, PitchText, usePitchRules, usePlace } from './Pitching';
import { Sheet } from './Sheet';
import { benchRowCount, columnWidth, pickerRows } from './spots';

type Mode = 'player' | 'position' | 'pitching';
/** A tapped cell: where should this player go, or who should play this spot. */
export type Cell = { inning: number } & ({ pid: string } | { pos: FieldPosition });

const PAD = 16;
const GAP = 4;
const ROW = 50;
const MAX_W = 560;
const BIG = 1.2;

/** The table in two parts: what stays under the title, and what scrolls. */
export function useSummary({ editable, gateOf, onCell, onPitcher, onFill }: {
  editable: boolean; gateOf(f: ProFeature, ctx?: GateContext): GateState; onCell(cell: Cell): void; onPitcher(pid: string): void; onFill(): void;
}): { head: ReactNode; body: ReactNode } {
  const w = useWorkbench();
  const c = usePalette();
  const { width, fontScale } = useWindowDimensions();
  const [mode, setMode] = useState<Mode>('player');
  const [x] = useState(() => new Animated.Value(0));
  const innings = w.lineup.innings.map((_, i) => i);
  const big = Math.min(fontScale, BIG);
  const longest = Math.max(0, ...w.active.flatMap((p) => [p.firstName.length, p.lastName.length]));
  const labelW = mode === 'player' ? Math.round(Math.min(130, Math.max(60, longest * 7.6 * big + 6))) : Math.round(50 * big);
  const colW = columnWidth({ width: Math.min(width, MAX_W) - PAD * 2 - labelW, count: innings.length, gap: GAP, min: Math.round((mode === 'player' ? 38 : 72) * big) });
  const fill = gateOf('autofill');
  const rules = usePitchRules();
  const showPreferences = gateOf('player_preferences') === 'open';

  const head = (
    <View style={styles.head}>
      <Segmented label="View" value={mode} options={[['player', 'By player'], ['position', 'By position'], ['pitching', 'Pitching']] as const} onChange={(m) => { x.setValue(0); setMode(m); }} />
      {mode !== 'pitching' && editable && fill !== 'pending' && w.active.length > 0 && (
        <Pressable accessibilityRole="button" onPress={() => (fill === 'open' ? onFill() : proOnly('Auto-Fill'))}
          style={({ pressed }) => [styles.fill, { backgroundColor: fill === 'open' ? c.accent : C.gray1, opacity: pressed ? 0.7 : 1 }]}>
          <Zap size={16} color="#fff" fill="#fff" />
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Auto-Fill open positions</Text>
        </Pressable>
      )}
      {mode !== 'pitching' && w.active.length > 0 && (
        <View style={styles.table} importantForAccessibility="no-hide-descendants">
          <Text maxFontSizeMultiplier={BIG} style={{ width: labelW, color: c.muted, fontSize: 12, fontWeight: '600' }}>{mode === 'player' ? 'Player' : 'Spot'}</Text>
          <View style={{ flex: 1, overflow: 'hidden' }}>
            <Animated.View style={{ flexDirection: 'row', gap: GAP, transform: [{ translateX: Animated.multiply(x, -1) }] }}>
              {innings.map((i) => <Text key={i} maxFontSizeMultiplier={BIG} style={{ width: colW, textAlign: 'center', color: c.muted, fontSize: 13, fontWeight: '600' }}>{i + 1}</Text>)}
            </Animated.View>
          </View>
        </View>
      )}
    </View>
  );

  /** One cell. `pos` colors it, `text` is what it says. */
  const cell = (key: number, pos: FieldPosition | undefined, p: Player | undefined, inning: number, text: string | undefined, spot: string, target: Cell) => {
    const again = pos === 'Bench' && !!p && w.issues.some((i) => i.pid === p.id && i.cells?.includes(inning));
    const pitch = pos === 'P' && p ? pitchInfo(p, rules) : null;
    const resting = !!pitch?.blocked;
    const tier = showPreferences && p && pos && !isNonFielding(pos) ? p.positionPreferences[pos] : undefined;
    const dot = tier === 'Never' || resting ? C.red : tier === 'Emergency' ? C.orange : null;
    const said = [again && 'sits back to back', resting && pitch?.text, (tier === 'Never' || tier === 'Emergency') && `marked ${tier}`].filter(Boolean).join(', ');
    return <GridCell key={key} width={colW} pos={text ? pos : undefined} text={text} outlined={again} alarm={resting} dot={dot} disabled={!editable}
      label={`${spot}, inning ${inning + 1}: ${!text ? 'open' : 'pid' in target && pos ? POSITION_NAMES[pos] : `${p?.firstName} ${p?.lastName}`}${said ? `, ${said}` : ''}`}
      onPress={() => onCell(target)} />;
  };

  const rows: { key: string; label: ReactNode; cells: ReactNode }[] = mode === 'player'
    ? w.active.map((p) => ({
      key: p.id,
      label: <>
        <Text numberOfLines={1} maxFontSizeMultiplier={BIG} style={{ color: c.ink, fontSize: 14, fontWeight: '700' }}>{p.firstName}</Text>
        {!!p.lastName && <Text numberOfLines={1} maxFontSizeMultiplier={BIG} style={{ color: c.muted, fontSize: 12 }}>{p.lastName}</Text>}
      </>,
      cells: innings.map((i) => {
        const pos = w.posOf(p.id, i);
        return cell(i, pos, p, i, pos === 'Bench' ? 'BN' : pos, `${p.firstName} ${p.lastName}`, { pid: p.id, inning: i });
      }),
    }))
    : [
      ...w.positions.map((pos) => ({
        key: pos,
        label: <Text numberOfLines={1} maxFontSizeMultiplier={BIG} style={{ color: c.ink, fontSize: 14, fontWeight: '700' }}>{pos}</Text>,
        cells: innings.map((i) => {
          const p = w.holder(i, pos);
          return cell(i, pos, p, i, p && w.nameOf(p), POSITION_NAMES[pos], { pos, inning: i });
        }),
      })),
      ...Array.from({ length: benchRowCount(w.lineup, w.active, w.positions.length) }, (_, n) => ({
        key: `bench${n}`,
        label: <Text numberOfLines={1} maxFontSizeMultiplier={BIG} style={{ color: c.muted, fontSize: 14, fontWeight: '700' }}>BN {n + 1}</Text>,
        cells: innings.map((i) => {
          const p = w.active.filter((q) => w.posOf(q.id, i) === 'Bench')[n];
          // Someone already sitting: where should they go? An empty seat: who sits?
          return cell(i, 'Bench', p, i, p && w.nameOf(p), 'Bench', p ? { pid: p.id, inning: i } : { pos: 'Bench', inning: i });
        }),
      })),
    ];

  const line = { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line };
  const body = w.active.length === 0 ? null : mode === 'pitching' ? <PitchingList editable={editable} onPick={onPitcher} /> : (
    <View style={[styles.table, { alignItems: 'flex-start' }]}>
      <View style={{ width: labelW }}>
        {rows.map((r) => <View key={r.key} importantForAccessibility="no-hide-descendants" style={[styles.label, line]}>{r.label}</View>)}
      </View>
      <Animated.ScrollView key={mode} horizontal showsHorizontalScrollIndicator={false} overScrollMode="never" style={{ flex: 1 }} scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}>
        <View>{rows.map((r) => <View key={r.key} style={[styles.row, line]}>{r.cells}</View>)}</View>
      </Animated.ScrollView>
    </View>
  );
  return { head, body };
}

function GridCell({ width, pos, text, outlined, alarm, dot, disabled, label, onPress }: {
  width: number; pos: FieldPosition | undefined; text: string | undefined; outlined: boolean; alarm: boolean; dot: string | null; disabled: boolean; label: string; onPress(): void;
}) {
  const c = usePalette();
  const look = useLook();
  const { bg, fg } = pos ? look(pos) : { bg: c.surface, fg: c.muted };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ width, height: ROW, justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
      <View style={[styles.cell, { backgroundColor: alarm ? c.dangerSoft : bg }, outlined && { borderWidth: 1.5, borderColor: c.danger }]}>
        <Text numberOfLines={1} maxFontSizeMultiplier={BIG} style={{ color: alarm ? c.danger : fg, fontSize: text && text.length > 3 ? 13 : 14, fontWeight: '600' }}>{text ?? (disabled ? '' : '+')}</Text>
        {dot && <View style={[styles.dot, { backgroundColor: dot }]} />}
      </View>
    </Pressable>
  );
}

/** The iPhone's muted colors for a position, lighter text on a dark screen so it stays readable. */
function useLook() {
  const dark = useColorScheme() === 'dark';
  return (pos: FieldPosition) => (isInfield(pos) ? { bg: dark ? 'rgba(0,122,255,0.22)' : 'rgba(0,122,255,0.09)', fg: dark ? '#9DBCE4' : '#44648C' }
    : isOutfield(pos) ? { bg: dark ? 'rgba(52,199,89,0.2)' : 'rgba(52,199,89,0.12)', fg: dark ? '#97CDA3' : '#477353' }
    : { bg: dark ? 'rgba(142,142,147,0.24)' : 'rgba(142,142,147,0.13)', fg: dark ? '#AEAEB2' : '#6C6C70' });
}

/** What's against the team's rules, under the table. */
export function SummaryIssues({ started }: { started: boolean }) {
  const w = useWorkbench();
  const c = usePalette();
  if (!started) return null;
  if (w.issues.length === 0) {
    return (
      <Section>
        <Line first><ShieldCheck size={20} color={C.green} /><Text style={{ flex: 1, color: c.ink, fontSize: 15 }}>Everyone meets your fair play rules</Text></Line>
      </Section>
    );
  }
  return (
    <Section title="Fair play">
      {w.issues.map((i, n) => (
        <Line key={i.key} first={n === 0} label={`${i.title}, ${i.detail}. Opens inning ${i.inning + 1}`} onPress={() => w.showInning(i.inning)}>
          <TriangleAlert size={18} color={i.severity === 'red' ? c.danger : c.warn} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{i.title}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>{i.detail}</Text>
          </View>
        </Line>
      ))}
    </Section>
  );
}

/** Set a cell, for its inning or several at once. */
export function QuickSetSheet({ cell, showPreferences, onClose }: { cell: Cell; showPreferences: boolean; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const look = useLook();
  const place = usePlace();
  const rules = usePitchRules();
  const [picked, setPicked] = useState([cell.inning]);
  const innings = picked.filter((i) => i < w.lineup.innings.length).sort((a, b) => a - b);
  // The sheet describes the first inning chosen, as on the iPhone.
  const first = innings[0] ?? 0;
  const player = 'pid' in cell ? w.byId.get(cell.pid) : undefined;
  const pos = 'pos' in cell ? cell.pos : undefined;
  if (!player && !pos) return null;
  const toggle = (i: number) => setPicked(picked.includes(i) ? (picked.length > 1 ? picked.filter((n) => n !== i) : picked) : [...picked, i]);
  const put = (pid: string, to: FieldPosition | null) => { onClose(); place(pid, innings, to, player ? 'menu' : 'picker'); };
  const filled = player ? innings.some((i) => w.posOf(player.id, i)) : pos !== 'Bench' && innings.some((i) => w.holder(i, pos!));

  const tile = (to: FieldPosition) => {
    const current = w.posOf(player!.id, first) === to;
    const holder = isNonFielding(to) ? undefined : w.holder(first, to);
    const state = current ? 'Now' : isNonFielding(to) ? '' : holder ? w.nameOf(holder) : 'Open';
    const { bg, fg } = look(to);
    const pitch = to === 'P' ? pitchInfo(player!, rules) : null;
    return (
      <Pressable key={to} accessibilityRole="button" accessibilityState={{ selected: current }} accessibilityLabel={[POSITION_NAMES[to], state, pitch?.text].filter(Boolean).join(', ')} onPress={() => put(player!.id, to)}
        style={({ pressed }) => [styles.tile, { backgroundColor: bg, borderColor: current ? c.accent : 'transparent', opacity: pressed ? 0.6 : 1 }]}>
        <Text numberOfLines={1} style={{ color: fg, fontSize: 15, fontWeight: '600' }}>{to === 'ABS' ? 'Not here' : POSITION_NAMES[to]}</Text>
        {!!state && <Text numberOfLines={1} style={{ color: current ? c.accent : holder ? c.warn : c.muted, fontSize: 13 }}>{state}</Text>}
        {pitch && <PitchText info={pitch} />}
      </Pressable>
    );
  };
  const heading = (text: string) => <Text accessibilityRole="header" style={[styles.heading, { color: c.muted }]}>{text}</Text>;
  const group = (title: string, spots: FieldPosition[]) => spots.length > 0 && <View key={title}>{heading(title)}<View style={styles.tiles}>{spots.map(tile)}</View></View>;
  const rows = pos ? pickerRows({ lineup: w.lineup, active: w.active, inning: first, pos, showPreferences }) : [];
  const holder = pos && !isNonFielding(pos) ? w.holder(first, pos) : undefined;
  // Whoever has the spot comes first: keeping them there for more innings is the common choice.
  const ordered = [...rows.filter((r) => r.player.id === holder?.id), ...rows.filter((r) => r.player.id !== holder?.id)];

  return (
    <Sheet title={player ? `${player.firstName} ${player.lastName}`.trim() : POSITION_NAMES[pos!]} subtitle={player ? 'Choose a position' : pos === 'Bench' ? 'Choose who sits' : 'Choose a player'} onClose={onClose}>
      {heading('Apply to innings')}
      <View style={styles.chips}>
        {w.lineup.innings.map((_, i) => {
          const on = innings.includes(i);
          return (
            <Pressable key={i} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Inning ${i + 1}`} onPress={() => toggle(i)}
              style={[styles.chip, { backgroundColor: on ? c.accent : c.line }]}>
              <Text maxFontSizeMultiplier={BIG} style={{ color: on ? '#fff' : c.ink, fontSize: 16, fontWeight: '700' }}>{i + 1}</Text>
            </Pressable>
          );
        })}
      </View>
      {player && <>
        {group('Infield', w.positions.filter(isInfield))}
        {group('Outfield', w.positions.filter(isOutfield))}
        {group('Not playing', ['Bench', 'ABS'])}
      </>}
      {pos && <>
        {heading('Players')}
        {ordered.map(({ player: p, now, tier }) => (
          <Pressable key={p.id} accessibilityRole="button" onPress={() => put(p.id, pos)}
            style={({ pressed }) => [styles.person, { borderTopColor: c.line, backgroundColor: pressed ? c.accentSoft : 'transparent' }]}>
            <PickName player={p} pos={pos} />
            {p.id === holder?.id && <Check size={18} color={c.accent} strokeWidth={3} />}
            {tier && <View style={[styles.tier, { backgroundColor: TIER_STYLE[tier].bg }]}><Text style={{ color: TIER_STYLE[tier].fg, fontSize: 12, fontWeight: '600' }}>{tier}</Text></View>}
            <View style={[styles.now, { backgroundColor: now && now !== 'Bench' ? badgeColor(now) : C.gray5 }]}>
              <Text style={{ color: now && now !== 'Bench' ? '#fff' : '#3C3C43', fontSize: 12, fontWeight: '700' }}>{now ?? '—'}</Text>
            </View>
          </Pressable>
        ))}
      </>}
      {filled && (
        <Pressable accessibilityRole="button" onPress={() => { if (player) put(player.id, null); else { onClose(); w.clearSpot(pos!, innings); } }} style={styles.clear}>
          <Text style={{ color: c.danger, fontSize: 16, fontWeight: '600' }}>{innings.length > 1 ? `Clear these ${innings.length} innings` : 'Clear position'}</Text>
        </Pressable>
      )}
    </Sheet>
  );
}

/** A player in a picker, with whether they can pitch when that's the spot. */
export function PickName({ player: p, pos }: { player: Player; pos: FieldPosition }) {
  const c = usePalette();
  const rules = usePitchRules();
  const pitch = pos === 'P' ? pitchInfo(p, rules) : null;
  return (
    <View style={{ flex: 1 }}>
      <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16 }}>{p.firstName} {p.lastName}</Text>
      {pitch && <PitchText info={pitch} />}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { width: '100%', maxWidth: MAX_W - PAD * 2, alignSelf: 'center', gap: 10 },
  fill: { minHeight: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  table: { flexDirection: 'row', alignItems: 'center', gap: GAP },
  label: { height: ROW, justifyContent: 'center', paddingRight: 4 },
  row: { height: ROW, flexDirection: 'row', gap: GAP },
  cell: { height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  dot: { position: 'absolute', top: 4, right: 4, width: 6, height: 6, borderRadius: 3 },
  heading: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 },
  chip: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 },
  tile: { width: '45%', flexGrow: 1, minHeight: 54, borderRadius: 10, borderWidth: 1.5, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  tier: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  now: { minWidth: 48, borderRadius: 5, paddingVertical: 4, paddingHorizontal: 4, alignItems: 'center' },
  clear: { minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
});
