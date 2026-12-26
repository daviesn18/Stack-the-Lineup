// Android: the Lineup tab, laid out as on the iPhone. The open game, then who's
// coming and the batting order in one list: the switch marks a player absent,
// and Edit shows handles to drag. The order is saved once, when the row is
// dropped. Tapping a player picks their spot.

import { CalendarDays, CalendarPlus, ChevronRight, CircleCheck, GripVertical, LayoutGrid, TriangleAlert } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { moveBatter, restoreAbsent, toggleAbsent } from '@/core/lineupOps';
import type { Player } from '@/core/model';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { gameStatus, plural } from '@/workbench/gameStatus';
import type { GateContext, GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';
import { C } from '@/workbench/theme';

import { ArchiveNudge } from './ArchiveReminder';
import { ArchiveForm, ArchiveTool, GameDetailsForm, NewGameForm } from './GameForms';
import { Pill, Section, Toggle } from './parts';
import { PrintButtons } from './Printouts';
import { dropIndex, shiftOf } from './reorder';
import { ScheduleForm } from './ScheduleForm';
import { Screen, Tool } from './Screen';
import { TemplatesForm } from './Templates';
import { Sheet } from './Sheet';

const ROW = 56;

type GameForm = 'details' | 'schedule' | 'templates' | 'new' | 'archive';
type GateOf = (f: ProFeature, ctx?: GateContext) => GateState;

export function LineupScreen({ editable, syncing, gateOf }: { editable: boolean; syncing: boolean; gateOf: GateOf }) {
  const w = useWorkbench();
  const c = usePalette();
  const [drag, setDrag] = useState<{ from: number; startY: number; dy: number } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<GameForm | null>(null);
  const close = () => setForm(null);
  const batters = w.active;
  const st = gameStatus(w);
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
    <>
    <Screen title="Lineup Builder" tools={editable && <>
      <Tool label="New game" onPress={() => setForm('new')}><CalendarPlus size={24} color={c.accent} /></Tool>
      <ArchiveTool onOpen={() => setForm('archive')} />
    </>} still={!!drag} footer={w.players.length > 0 && <PrintButtons gateOf={gateOf} />}>
      <ArchiveNudge onArchive={() => setForm('archive')} />
      <GameCard editable={editable} onOpen={setForm} />
      {w.players.length === 0 && <Notice>This team has no players yet. Add them on the Players tab.</Notice>}
      {w.players.length > 0 && (
        <Section title="Batting Order" action={!editable || batters.length < 2 ? undefined : editing ? 'Done' : 'Edit'} onAction={() => setEditing(!editing)}
          note={!st.started ? undefined : st.fpOk
            ? <Flag color={C.green} text="Fair play OK" icon={<CircleCheck size={16} color="#fff" fill={C.green} />} />
            : <Flag color={c.warn} text={plural(st.issueCount, 'issue')} icon={<TriangleAlert size={15} color={c.warn} />} onPress={() => w.goStep(3)} />}>
          {batters.map((p, i) => {
            const held = drag?.from === i;
            return (
              <View key={p.id} style={[styles.row, {
                backgroundColor: held ? c.ground : c.surface,
                transform: [{ translateY: drag ? (held ? drag.dy : shiftOf(i, drag.from, to) * ROW) : 0 }],
                zIndex: held ? 1 : 0, elevation: held ? 4 : 0,
              }]}>
                {i > 0 && !drag && <View style={[styles.rule, { backgroundColor: c.line }]} />}
                <Pressable disabled={!editable} onPress={() => setOpenId(p.id)} accessibilityRole="button"
                  accessibilityLabel={`${i + 1}, ${p.firstName} ${p.lastName}`} style={styles.main}>
                  <Text maxFontSizeMultiplier={1.3} style={[styles.spot, { color: c.ink }]}>{i + 1}.</Text>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[styles.name, { color: c.ink }]}>{p.firstName} {p.lastName}</Text>
                  {!!p.number && <Text maxFontSizeMultiplier={1.3} style={{ color: c.muted, fontSize: 14 }}>#{p.number}</Text>}
                </Pressable>
                {editable && (editing ? (
                  <View style={styles.handle} accessible={false} importantForAccessibility="no" testID={`handle-${i}`}
                    onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
                    onResponderGrant={(e) => setDrag({ from: i, startY: e.nativeEvent.pageY, dy: 0 })}
                    onResponderMove={(e) => { const y = e.nativeEvent.pageY; setDrag((d) => d && { ...d, dy: y - d.startY }); }}
                    onResponderRelease={drop} onResponderTerminate={() => setDrag(null)}>
                    <GripVertical size={22} color={c.muted} />
                  </View>
                ) : (
                  <Pressable accessibilityRole="switch" accessibilityState={{ checked: true }} accessibilityLabel={`${p.firstName} is coming`} style={styles.toggle}
                    onPress={() => w.edit((l) => toggleAbsent(l, p.id), `${w.nameOf(p)} marked absent`)}><Toggle on /></Pressable>
                ))}
              </View>
            );
          })}
          {absent.map((p, i) => (
            <View key={p.id} style={styles.row}>
              {(i > 0 || batters.length > 0) && <View style={[styles.rule, { backgroundColor: c.line }]} />}
              <View style={styles.main}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.spot, { color: c.muted }]}>–</Text>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[styles.name, { color: c.muted }]}>{p.firstName} {p.lastName}</Text>
                <Text maxFontSizeMultiplier={1.3} style={{ color: c.muted, fontSize: 14 }}>Absent</Text>
              </View>
              {editable && !editing && (
                <Pressable accessibilityRole="switch" accessibilityState={{ checked: false }} accessibilityLabel={`${p.firstName} is coming`} style={styles.toggle}
                  onPress={() => w.edit((l) => restoreAbsent(l, p.id), `${w.nameOf(p)} is coming and bats last`)}><Toggle on={false} /></Pressable>
              )}
            </View>
          ))}
        </Section>
      )}
      {opened && <BatterSheet player={opened} count={batters.length} at={batters.findIndex((b) => b.id === opened.id)}
        onMove={(at) => { setOpenId(null); move(opened.id, at); }} onClose={() => setOpenId(null)}
        onAbsent={() => { setOpenId(null); w.edit((l) => toggleAbsent(l, opened.id), `${w.nameOf(opened)} marked absent`); }} />}
    </Screen>
    {/* Outside the scroll view: with the keyboard up, it would swallow the first tap on Save. */}
    {form === 'details' && <GameDetailsForm onClose={close} />}
    {form === 'schedule' && <ScheduleForm editable={editable} syncing={syncing} onClose={close} />}
    {form === 'templates' && <TemplatesForm onClose={close} />}
    {form === 'archive' && <ArchiveForm gateOf={gateOf} onClose={close} />}
    {form === 'new' && <NewGameForm gateOf={gateOf} onClose={close} onStarted={close} />}
    </>
  );
}

function Flag({ color, text, icon, onPress }: { color: string; text: string; icon: ReactNode; onPress?(): void }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : 'text'} hitSlop={12} style={styles.flag}>
      {icon}
      <Text style={{ color, fontSize: 14, fontWeight: '600' }}>{text}</Text>
    </Pressable>
  );
}

/** The open game: tap for its details, or go to the schedule or the saved templates. */
function GameCard({ editable, onOpen }: { editable: boolean; onOpen(f: GameForm): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { gameDate, opponent, status } = w.lineup;
  const day = gameDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const time = gameDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const final = status === 'finalized';
  return (
    <Section>
      <Pressable disabled={!editable} onPress={() => onOpen('details')} accessibilityRole="button" accessibilityLabel={`Game details: ${opponent || 'no opponent'}, ${day}, ${time}`}
        style={({ pressed }) => [styles.game, pressed && { backgroundColor: c.accentSoft }]}>
        <CalendarDays size={25} color={c.accent} />
        <View style={{ flex: 1, gap: 5, alignItems: 'flex-start' }}>
          <Text numberOfLines={1} style={{ color: c.muted, fontSize: 17 }}><Text style={{ color: c.ink, fontWeight: '600' }}>{day}</Text> · {opponent || 'Add opponent'}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pill color={final ? 'green' : 'gray'} text={final ? 'Finalized' : 'Draft'} />
            <Text style={{ color: c.muted, fontSize: 14 }}>{time}</Text>
          </View>
        </View>
        {editable && <ChevronRight size={20} color={C.gray3} />}
      </Pressable>
      <View style={[styles.actions, { borderTopColor: c.line }]}>
        <Action label="Schedule" icon={<CalendarDays size={18} color={c.accent} />} onPress={() => onOpen('schedule')} />
        {editable && <View style={{ width: 1, height: 24, backgroundColor: c.line }} />}
        {editable && <Action label="Template" icon={<LayoutGrid size={18} color={c.accent} />} onPress={() => onOpen('templates')} />}
      </View>
    </Section>
  );
}

function Action({ label, icon, onPress }: { label: string; icon: ReactNode; onPress(): void }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.action, { opacity: pressed ? 0.5 : 1 }]}>
      {icon}
      <Text style={{ color: c.accent, fontSize: 16, fontWeight: '500' }}>{label}</Text>
    </Pressable>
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
  rule: { position: 'absolute', top: 0, left: 18, right: 18, height: StyleSheet.hairlineWidth },
  main: { flex: 1, height: ROW, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 18 },
  spot: { width: 34, fontSize: 17, fontWeight: '700' },
  name: { flex: 1, fontSize: 17 },
  toggle: { height: ROW, justifyContent: 'center', paddingLeft: 12, paddingRight: 16 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  game: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', marginLeft: 18, borderTopWidth: StyleSheet.hairlineWidth },
  action: { flex: 1, height: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  handle: { width: 56, height: ROW, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 },
  tile: { width: 52, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  absent: { minHeight: 56, paddingHorizontal: 20, justifyContent: 'center', marginTop: 8 },
});
