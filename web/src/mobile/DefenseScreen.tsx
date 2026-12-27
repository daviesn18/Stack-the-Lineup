// Android: set the defense, one inning at a time or in the summary table of the
// whole game (SummaryGrid). Tap a spot to choose who plays
// it, or a player on the bench to choose where they go. Choosing a player who's
// already on the field swaps the two, as on iOS and the web. Uses the same
// lineup state as the web (workbench/state), without its drag and drop.

import { Check, CircleX, List, Lock, ShieldCheck, Table2, TriangleAlert, Zap } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { openPositions } from '@/core/fairPlay';
import { clearInning, clearPositions, finalize, reopen } from '@/core/lineupOps';
import { isInfield, POSITION_NAMES, type FieldPosition, type Player } from '@/core/model';
import { isOwner, ownerDisplayName } from '@/data/sharing';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { plural } from '@/workbench/gameStatus';
import type { GateContext, GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';
import { badgeColor, C, TIER_STYLE } from '@/workbench/theme';

import { AutoFillSheet } from './AutoFillSheet';
import { ArchiveForm, ArchiveTool } from './GameForms';
import { Dismissible, proOnly } from './parts';
import { Screen, Tool } from './Screen';
import { Sheet } from './Sheet';
import { inningState, pickerRows, type PickerRow } from './spots';
import { pitchInfo } from './pitchers';
import { PitcherSheet, usePitchRules, usePlace } from './Pitching';
import { PickName, QuickSetSheet, SummaryIssues, useSummary, type Cell } from './SummaryGrid';
import { SaveTemplateForm, SaveTemplateRow } from './Templates';

type Open = { kind: 'spot'; pos: FieldPosition } | { kind: 'player'; id: string } | { kind: 'cell'; cell: Cell } | { kind: 'pitcher'; id: string } | { kind: 'add'; to: 'Bench' | 'ABS' } | { kind: 'issues' } | { kind: 'template' } | { kind: 'fill' } | { kind: 'archive' } | null;

export function DefenseScreen({ editable, gateOf }: { editable: boolean; gateOf(f: ProFeature, ctx?: GateContext): GateState }) {
  const w = useWorkbench();
  const c = usePalette();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const bench = w.active.filter((p) => { const x = w.posOf(p.id, w.inning); return x === undefined || x === 'Bench'; });
  const away = w.active.filter((p) => w.posOf(p.id, w.inning) === 'ABS');

  const started = w.lineup.innings.some((inn) => Object.keys(inn.assignments).length > 0);
  const n = w.issues.length;
  const fill = gateOf('autofill');
  const grid = w.defView === 'grid';
  const summary = useSummary({ editable, gateOf, onCell: (cell) => setOpen({ kind: 'cell', cell }), onPitcher: (id) => setOpen({ kind: 'pitcher', id }), onFill: () => setOpen({ kind: 'fill' }) });

  const clearAll = () => w.edit((l) => clearPositions(l), 'All positions cleared', 10_000);
  const clear = () => {
    const here = w.inning;
    const others = w.lineup.innings.some((inn, i) => i !== here && Object.keys(inn.assignments).length > 0);
    // The summary shows the whole game, so there's no one inning to offer.
    if (grid || !Object.keys(w.lineup.innings[here]?.assignments ?? {}).length) {
      Alert.alert('Clear all positions?', 'Every inning will be emptied.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: clearAll },
      ]);
      return;
    }
    const one = { text: `Inning ${here + 1} only`, onPress: () => w.edit((l) => clearInning(l, here), `Inning ${here + 1} cleared`, 10_000) };
    Alert.alert('Clear positions?', others ? `Clear inning ${here + 1}, or the whole game.` : `Inning ${here + 1} will be emptied.`, [
      { text: 'Cancel', style: 'cancel' },
      ...(others ? [{ text: 'All innings', onPress: clearAll }] : []),
      one,
    ]);
  };

  return (
    <>
    <Screen key={w.defView} title={grid ? 'Position Summary' : `Inning ${w.inning + 1} Positions`} strip={<StatusStrip editable={editable} />} pinned={grid ? summary.head : <InningStrip />}
      beside={!grid && editable && fill !== 'pending' && w.players.length > 0 && (
        <Pressable accessibilityRole="button" accessibilityLabel="Auto-Fill" onPress={() => (fill === 'open' ? setOpen({ kind: 'fill' }) : proOnly('Auto-Fill'))}
          style={({ pressed }) => [styles.bolt, { opacity: pressed ? 0.5 : 1 }]}>
          <Zap size={27} color={fill === 'open' ? c.accent : C.gray3} fill={fill === 'open' ? c.accent : C.gray3} />
        </Pressable>
      )}
      tools={<>
        <Tool label={grid ? 'By inning' : 'Position summary'} onPress={() => w.setDefView(grid ? 'field' : 'grid')}>
          {grid ? <List size={25} color={c.accent} /> : <Table2 size={24} color={c.accent} />}
        </Tool>
        {started && (
        <Tool label={n ? `Fair play: ${plural(n, 'thing')} to check` : 'Fair play looks good'} onPress={() => (n ? setOpen({ kind: 'issues' }) : w.showToast('Fair play looks good'))}>
          {n ? <TriangleAlert size={25} color="#fff" fill={C.orange} /> : <ShieldCheck size={27} color="#fff" fill={C.green} />}
        </Tool>
        )}
        {editable && <ArchiveTool onOpen={() => setOpen({ kind: 'archive' })} />}
      </>}>
      {w.players.length === 0 && <Notice>This team has no players yet. Add them on the Players tab.</Notice>}
      {w.fillNotes?.incompleteMessage && <Dismissible kind="warn" text={w.fillNotes.incompleteMessage.replaceAll('Roster tab', 'Players tab')} onPress={w.clearFillNotes} />}
      {w.fillNotes?.noticeMessage && <Dismissible text={w.fillNotes.noticeMessage} onPress={w.clearFillNotes} />}
      {grid ? <>{summary.body}<SummaryIssues started={started} /></> : <>
      <Field editable={editable} onPick={(pos) => setOpen({ kind: 'spot', pos })} />
      <Group title="Bench" tag="BN" empty="Nobody on the bench" players={bench} editable={editable} onPick={(id) => setOpen({ kind: 'player', id })}
        add="+ Bench" onAdd={() => setOpen({ kind: 'add', to: 'Bench' })} />
      <Group title="Late arrival / early departure" tag="ABS" empty="Everyone's here this inning" players={away} editable={editable} onPick={(id) => setOpen({ kind: 'player', id })}
        add="+ Absent" onAdd={() => setOpen({ kind: 'add', to: 'ABS' })} />
      </>}
      {editable && started && (
        <Pressable accessibilityRole="button" onPress={clear} style={({ pressed }) => [styles.clear, { borderColor: c.danger, backgroundColor: c.dangerSoft, opacity: pressed ? 0.6 : 1 }]}>
          <CircleX size={18} color={c.danger} />
          <Text style={{ color: c.danger, fontSize: 16, fontWeight: '600' }}>Clear positions</Text>
        </Pressable>
      )}
      {editable && w.players.length > 0 && <SaveTemplateRow gateOf={gateOf} onOpen={() => setOpen({ kind: 'template' })} />}
      {open?.kind === 'spot' && <SpotSheet pos={open.pos} showPreferences={gateOf('player_preferences') === 'open'} onClose={close} />}
      {open?.kind === 'add' && <AddSheet to={open.to} onClose={close} />}
      {open?.kind === 'player' && w.byId.has(open.id) && <PlayerSheet player={w.byId.get(open.id)!} onClose={close} />}
      {open?.kind === 'cell' && <QuickSetSheet cell={open.cell} showPreferences={gateOf('player_preferences') === 'open'} onClose={close} />}
      {open?.kind === 'pitcher' && w.byId.has(open.id) && <PitcherSheet player={w.byId.get(open.id)!} onClose={close} />}
      {open?.kind === 'issues' && <IssuesSheet onClose={close} />}
    </Screen>
    {open?.kind === 'fill' && <AutoFillSheet wholeGame={grid} onClose={close} />}
    {open?.kind === 'archive' && <ArchiveForm gateOf={gateOf} onClose={close} />}
    {open?.kind === 'template' && <SaveTemplateForm source={w.lineup} onClose={close} />}
    </>
  );
}

/** Draft or finalized, and the one step between them. Any change makes a finalized lineup a draft again. */
function StatusStrip({ editable }: { editable: boolean }) {
  const w = useWorkbench();
  const c = usePalette();
  const done = w.lineup.status === 'finalized';
  const by = w.lineup.lastFinalizedBy;
  const link = (text: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={text.replace(' →', '')} onPress={onPress} hitSlop={14}><Text style={{ color: c.accent, fontSize: 14, fontWeight: '600' }}>{text}</Text></Pressable>
  );
  return (
    <View style={[styles.status, done && { backgroundColor: C.outfieldTint }]}>
      {done ? <Check size={15} color={C.green} strokeWidth={3.5} /> : <View style={[styles.dot, { backgroundColor: C.gray1 }]} />}
      <Text numberOfLines={1} style={{ flex: 1, color: done ? C.green : c.muted, fontSize: 14, fontWeight: '600' }}>{done ? `Finalized${by ? ` by ${by}` : ''}` : 'Draft'}</Text>
      {!editable ? <><Lock size={13} color={c.muted} /><Text style={{ color: c.muted, fontSize: 14, fontWeight: '600' }}>View only</Text></>
        : done ? link('Reopen', () => w.edit(reopen, 'Lineup reopened'))
        : isOwner(w.access) ? link('Finalize lineup →', () => w.edit((l) => finalize(l, w.team.coachName), 'Lineup finalized'))
        : <Text numberOfLines={1} style={{ flexShrink: 1, color: c.muted, fontSize: 13 }}>Waiting for {ownerDisplayName(w.access)} to finalize</Text>}
    </View>
  );
}

function InningStrip() {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <View style={{ marginHorizontal: -16 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.innings} accessibilityRole="tablist">
        {w.lineup.innings.map((_, i) => {
          const on = i === w.inning;
          const left = openPositions(w.lineup, i, w.players, w.team.fairPlayConfig).length;
          const state = inningState(left, w.positions.length, w.active.length);
          const status = state === 'done' ? 'filled' : state === 'partial' ? `${left} open` : 'empty';
          return (
            <Pressable key={i} accessibilityRole="tab" accessibilityLabel={`Inning ${i + 1}, ${status}`} accessibilityState={{ selected: on }}
              onPress={() => w.setInning(i)} style={[styles.inning, { backgroundColor: on ? c.accent : c.line }]}>
              <Text style={[styles.inningText, { color: on ? '#fff' : c.ink }]}>Inn {i + 1}</Text>
              <View style={styles.mark}>
                {state === 'done'
                  ? <Check size={14} color={on ? '#fff' : C.green} strokeWidth={3.5} />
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
  CF: [50, 13], LF: [18, 26], RF: [82, 26], LCF: [35, 15], RCF: [65, 15],
  SS: [34, 44], '2B': [66, 44], '3B': [19, 61], '1B': [81, 61], P: [50, 62], C: [50, 88],
};

function Field({ editable, onPick }: { editable: boolean; onPick(pos: FieldPosition): void }) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <View style={styles.field}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Path d="M50 92 L3 32 Q50 -8 97 32 Z" fill="rgba(52,199,89,0.12)" stroke={c.line} strokeWidth={0.4} />
        <Path d="M50 90 L75 61 L50 40 L25 61 Z" fill="rgba(0,122,255,0.13)" stroke={c.line} strokeWidth={0.4} />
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
            <View style={[styles.name, { backgroundColor: c.surface, elevation: 2 }]}>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 14, fontWeight: '600', color: p ? c.ink : c.muted }}>
                {p ? w.nameOf(p) : 'Open'}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Group({ title, tag, empty, players, editable, onPick, add, onAdd }: {
  title: string; tag: string; empty: string; players: Player[]; editable: boolean; onPick(id: string): void; add: string; onAdd(): void;
}) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <View style={{ gap: 9 }}>
      <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 15, fontWeight: '600', textTransform: 'uppercase', paddingHorizontal: 4 }}>{title}</Text>
      <View style={styles.chips}>
        {players.map((p) => {
          const again = w.issues.some((i) => i.pid === p.id && i.cells?.includes(w.inning));
          return (
            <Pressable key={p.id} disabled={!editable} onPress={() => onPick(p.id)} accessibilityRole="button"
              accessibilityLabel={`${p.firstName} ${p.lastName}${again ? ', sits back to back' : ''}`}
              style={({ pressed }) => [styles.chip, { backgroundColor: c.surface, borderColor: again ? c.danger : 'transparent', opacity: pressed ? 0.6 : 1 }]}>
              <View style={[styles.tag, { backgroundColor: C.gray1 }]}><Text maxFontSizeMultiplier={1.2} style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{tag}</Text></View>
              <Text style={{ color: again ? c.danger : c.ink, fontSize: 16 }}>{w.nameOf(p)}</Text>
            </Pressable>
          );
        })}
        {editable && w.active.length > 0 && (
          <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel={tag === 'BN' ? 'Add to the bench' : 'Mark someone absent this inning'}
            style={({ pressed }) => [styles.add, { borderColor: C.gray3, opacity: pressed ? 0.6 : 1 }]}>
            <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>{add}</Text>
          </Pressable>
        )}
        {players.length === 0 && !(editable && w.active.length > 0) && <Text style={{ color: c.muted, fontSize: 15, paddingHorizontal: 4 }}>{empty}</Text>}
      </View>
    </View>
  );
}

function SpotSheet({ pos, showPreferences, onClose }: { pos: FieldPosition; showPreferences: boolean; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const place = usePlace();
  const holder = w.holder(w.inning, pos);
  const rows = pickerRows({ lineup: w.lineup, active: w.active, inning: w.inning, pos, showPreferences });
  return (
    <Sheet title={`${POSITION_NAMES[pos]} · Inning ${w.inning + 1}`} subtitle={holder ? `Now: ${holder.firstName} ${holder.lastName}` : 'Open'} onClose={onClose}>
      {holder && (
        <Pressable accessibilityRole="button" style={styles.row} onPress={() => { onClose(); w.place(holder.id, w.inning, 'Bench', 'picker'); }}>
          <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>Move {holder.firstName} to the bench</Text>
        </Pressable>
      )}
      {rows.filter((r) => r.player.id !== holder?.id).map((r) => (
        <PickRow key={r.player.id} row={r} pos={pos} onPress={() => { onClose(); place(r.player.id, [w.inning], pos, 'picker'); }} />
      ))}
    </Sheet>
  );
}

/** Someone who could go in a spot, and where they are now. */
function PickRow({ row: { player: p, now, tier }, pos, onPress }: { row: PickerRow; pos: FieldPosition; onPress(): void }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.row, { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth, backgroundColor: pressed ? c.accentSoft : 'transparent' }]}>
      <PickName player={p} pos={pos} />
      {tier && <View style={[styles.tier, { backgroundColor: TIER_STYLE[tier].bg }]}><Text style={{ color: TIER_STYLE[tier].fg, fontSize: 12, fontWeight: '600' }}>{tier}</Text></View>}
      <View style={[styles.now, { backgroundColor: now && now !== 'Bench' ? badgeColor(now) : C.gray5 }]}>
        <Text style={{ color: now && now !== 'Bench' ? '#fff' : '#3C3C43', fontSize: 12, fontWeight: '700' }}>{now ?? '—'}</Text>
      </View>
    </Pressable>
  );
}

/** Sends someone to the bench, or marks them absent, for this inning. */
function AddSheet({ to, onClose }: { to: 'Bench' | 'ABS'; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const place = usePlace();
  // Anyone without a spot is already listed on the bench.
  const rows = pickerRows({ lineup: w.lineup, active: w.active, inning: w.inning, pos: to, showPreferences: false })
    .filter((r) => to === 'ABS' || r.now !== undefined);
  return (
    <Sheet title={`${to === 'Bench' ? 'Bench' : 'Absent'} · Inning ${w.inning + 1}`} subtitle={to === 'Bench' ? 'Choose who sits' : 'Choose who misses this inning'} onClose={onClose}>
      {rows.map((r) => <PickRow key={r.player.id} row={r} pos={to} onPress={() => { onClose(); place(r.player.id, [w.inning], to, 'picker'); }} />)}
      {rows.length === 0 && (
        <Text style={{ color: c.muted, fontSize: 16, paddingHorizontal: 20, paddingVertical: 14 }}>{to === 'Bench' ? "Everyone's already on the bench." : "Everyone's already absent."}</Text>
      )}
    </Sheet>
  );
}

function PlayerSheet({ player: p, onClose }: { player: Player; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const place = usePlace();
  const pitch = pitchInfo(p, usePitchRules());
  const absent = w.posOf(p.id, w.inning) === 'ABS';
  const put = (pos: FieldPosition) => { onClose(); place(p.id, [w.inning], pos, 'menu'); };
  return (
    <Sheet title={`${p.firstName} ${p.lastName}`.trim()} subtitle={`Inning ${w.inning + 1}: choose a position`} onClose={onClose}>
      <View style={styles.tiles}>
        {w.positions.map((pos) => {
          const holder = w.holder(w.inning, pos);
          const rest = pos === 'P' && pitch?.blocked ? pitch.text : null;
          return (
            <Pressable key={pos} accessibilityRole="button" onPress={() => put(pos)}
              accessibilityLabel={`${POSITION_NAMES[pos]}, ${holder ? `now ${holder.firstName}` : 'open'}${rest ? `, ${rest}` : ''}`}
              style={({ pressed }) => [styles.tile, { backgroundColor: isInfield(pos) ? C.infieldTint : C.outfieldTint, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '700' }}>{pos}</Text>
              <Text numberOfLines={1} style={{ color: holder ? c.muted : c.warn, fontSize: 12 }}>{holder ? w.nameOf(holder) : 'Open'}</Text>
              {rest && <Text style={{ color: c.danger, fontSize: 12, fontWeight: '600', textAlign: 'center' }}>{rest}</Text>}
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

function IssuesSheet({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <Sheet title="To check" subtitle="Tap one to open its inning" onClose={onClose}>
      {w.issues.map((i) => (
        <Pressable key={i.key} accessibilityRole="button" onPress={() => { onClose(); w.showInning(i.inning); }}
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

const SPOT_W = 96;
const styles = StyleSheet.create({
  innings: { paddingHorizontal: 16, gap: 8 },
  inning: { minWidth: 66, height: 52, borderRadius: 13, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', gap: 1 },
  inningText: { fontSize: 16, fontWeight: '600' },
  mark: { height: 15, justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 20 },
  bolt: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  field: { width: '100%', aspectRatio: 1.08 },
  spot: { position: 'absolute', width: SPOT_W, marginLeft: -SPOT_W / 2, marginTop: -28, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 3 },
  badge: { minWidth: 36, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4, alignItems: 'center' },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  name: { maxWidth: SPOT_W - 6, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 22, paddingLeft: 10, paddingRight: 16 },
  add: { minHeight: 44, justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 22, paddingHorizontal: 16 },
  tag: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3 },
  clear: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 20, paddingVertical: 8 },
  tier: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  now: { minWidth: 48, borderRadius: 5, paddingVertical: 4, paddingHorizontal: 4, alignItems: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingBottom: 8 },
  tile: { width: '31%', flexGrow: 1, minHeight: 56, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
