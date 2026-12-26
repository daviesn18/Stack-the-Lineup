// Android: lineup templates (iOS TemplatePickerView and TemplateLockEditorView).
// Tapping a saved template rebuilds the open game from it. Saving one takes the
// batting order as it stands and the positions the coach locks. The first
// template is free; more are Pro.

import { ChevronRight, EllipsisVertical, LayoutGrid, Lock, LockOpen, Star, StarOff, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { activeFieldPositions } from '@/core/fairPlay';
import { shortName } from '@/core/lineupOps';
import type { Lineup, LineupTemplate } from '@/core/model';
import {
  cellKey, defaultTemplateHelp, filledCells, holderAt, lineupHasContent, locksFromCells, lockSummary, overwriteMessage, sortTemplates, type Cell,
} from '@/core/templates';
import { canChangeSettings, ownerDisplayName } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';
import { Field, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { plural } from '@/workbench/gameStatus';
import type { GateContext, GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';
import { C } from '@/workbench/theme';

import { Form, Line, proOnly, Section, ToggleLine, useCanSave } from './parts';
import { Sheet } from './Sheet';

const newId = () => crypto.randomUUID().toUpperCase();

/** The saved templates. Tap one to use it for the open game. */
export function TemplatesForm({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { deleteTemplate, setDefaultTemplate } = useTeam();
  const canSave = useCanSave();
  const [moreId, setMoreId] = useState<string | null>(null);
  const list = sortTemplates(w.templates, w.defaultTemplateId);
  const more = list.find((t) => t.id === moreId);
  const owner = canChangeSettings(w.access);
  const defaultName = list.find((t) => t.id === w.defaultTemplateId)?.name;

  const apply = (t: LineupTemplate) => { w.applyTemplate(t); onClose(); };
  // Ask only when there's something to lose, as on iPhone.
  const tap = (t: LineupTemplate) => {
    if (!lineupHasContent(w.lineup)) { apply(t); return; }
    Alert.alert('Replace current game?', overwriteMessage(w.lineup, t.name), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Apply template', style: 'destructive', onPress: () => apply(t) },
    ]);
  };
  const remove = (t: LineupTemplate) => {
    setMoreId(null);
    Alert.alert(`Delete “${t.name}”?`, t.id === w.defaultTemplateId
      ? 'It is your default template, so new games will start with no positions filled. Games already set up keep their positions.'
      : 'Games already set up from it keep their positions.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { if (canSave()) deleteTemplate(t.id); } },
    ]);
  };
  const makeDefault = (id: string | null) => { setMoreId(null); if (canSave()) setDefaultTemplate(id); };

  return (
    <>
      <Form title="Apply template" dirty={false} onClose={onClose}>
        {!list.length ? (
          <View style={styles.empty}>
            <LayoutGrid size={46} color={C.gray3} />
            <Text style={{ color: c.ink, fontSize: 18, fontWeight: '600' }}>Save your first rotation</Text>
            <Text style={{ color: c.muted, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>
              Build a lineup, then tap Save as template on the Positions tab to reuse it. Lock in the assignments you want repeated, and leave the rest open for next time.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 9 }}>
            <Section>
              {list.map((t, i) => {
                const summary = lockSummary(t, w.players, shortName);
                const isDefault = t.id === w.defaultTemplateId;
                const locks = t.positionLocks.length;
                return (
                  <View key={t.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
                    <Pressable accessibilityRole="button" onPress={() => tap(t)}
                      accessibilityLabel={`Apply ${t.name}${isDefault ? ', default for new games' : ''}, ${locks ? plural(locks, 'lock') : 'batting order only'}`}
                      style={({ pressed }) => [styles.pick, pressed && { backgroundColor: c.accentSoft }]}>
                      <View style={styles.nameRow}>
                        <Text style={{ flexShrink: 1, color: c.ink, fontSize: 17, fontWeight: '600' }}>{t.name}</Text>
                        {isDefault && <Tag color={C.orange} text="Default" star />}
                        {locks > 0 && <Tag color={c.accent} text={plural(locks, 'lock')} />}
                      </View>
                      <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>{summary.length ? summary.join('\n') : 'Batting order only. Every position stays open.'}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`More for ${t.name}`} onPress={() => setMoreId(t.id)} style={({ pressed }) => [styles.more, { opacity: pressed ? 0.5 : 1 }]}>
                      <EllipsisVertical size={21} color={c.muted} />
                    </Pressable>
                  </View>
                );
              })}
            </Section>
            <Text style={[styles.foot, { color: c.muted }]}>
              {defaultName ? `“${defaultName}” fills in automatically when you start a new game.`
                : owner ? 'Make a template your default to fill it in automatically for every new game.'
                : `${ownerDisplayName(w.access)} can choose a default template for every new game.`}
            </Text>
          </View>
        )}
      </Form>
      {more && (
        <Sheet title={more.name} onClose={() => setMoreId(null)}>
          {owner && (more.id === w.defaultTemplateId ? (
            <Line first onPress={() => makeDefault(null)}><StarOff size={22} color={c.accent} /><Text style={{ color: c.ink, fontSize: 17 }}>Stop using for new games</Text></Line>
          ) : (
            <Line first onPress={() => makeDefault(more.id)}><Star size={22} color={c.accent} /><Text style={{ color: c.ink, fontSize: 17 }}>Use for every new game</Text></Line>
          ))}
          <Line first={!owner} onPress={() => remove(more)}><Trash2 size={22} color={c.danger} /><Text style={{ color: c.danger, fontSize: 17 }}>Delete template</Text></Line>
        </Sheet>
      )}
    </>
  );
}

function Tag({ color, text, star }: { color: string; text: string; star?: boolean }) {
  return (
    <View style={[styles.tag, { backgroundColor: `${color}1F` }]}>
      {star && <Star size={11} color={color} fill={color} />}
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

/** The way into saving one, with its lock. `onOpen` shows SaveTemplateForm, which belongs outside any scroll view. */
export function SaveTemplateRow({ gateOf, onOpen }: { gateOf(f: ProFeature, ctx?: GateContext): GateState; onOpen(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const gate = gateOf('lineup_template', { templateCount: w.templates.length });
  return (
    <Section>
      <Line first disabled={gate === 'pending'} onPress={() => (gate === 'open' ? onOpen() : proOnly('Saving more than one template'))}>
        <LayoutGrid size={20} color={c.accent} />
        <Text style={{ flex: 1, color: c.accent, fontSize: 16, fontWeight: '600' }}>Save as template</Text>
        {gate === 'locked' ? <Lock size={17} color={c.muted} /> : <ChevronRight size={20} color={C.gray3} />}
      </Line>
    </Section>
  );
}

/**
 * Names a template and picks what it locks. `source` is the open lineup, or an
 * archived game mapped onto today's roster; an archived game starts with every
 * cell locked, since the coach is usually reusing the whole rotation.
 */
export function SaveTemplateForm({ source: given, initialName = '', lockAll = false, onClose }: {
  source: Lineup; initialName?: string; lockAll?: boolean; onClose(): void;
}) {
  const w = useWorkbench();
  const c = usePalette();
  const { saveTemplate } = useTeam();
  const canSave = useCanSave();
  // As it was on opening: another coach's change mustn't swap players under the locks.
  const [source] = useState(given);
  const positions = useMemo(() => activeFieldPositions(w.team.fairPlayConfig), [w.team.fairPlayConfig]);
  const every = useMemo(() => filledCells(source, positions), [source, positions]);
  const [name, setName] = useState(initialName);
  const [locked, setLocked] = useState<Set<string>>(() => new Set(lockAll ? every.map(cellKey) : []));
  const [makeDefault, setMakeDefault] = useState(false);
  const [dirty, setDirty] = useState(false);
  const owner = canChangeSettings(w.access);
  const asDefault = makeDefault && locked.size > 0;
  const current = w.templates.find((t) => t.id === w.defaultTemplateId)?.name;

  const full = (cells: Cell[]) => cells.length > 0 && cells.every((x) => locked.has(cellKey(x)));
  const toggle = (cells: Cell[]) => {
    const next = new Set(locked);
    const off = full(cells);
    for (const x of cells) { if (off) next.delete(cellKey(x)); else next.add(cellKey(x)); }
    setDirty(true);
    setLocked(next);
  };

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed || !canSave()) return;
    saveTemplate({
      id: newId(), name: trimmed, battingOrder: [...source.battingOrder], createdAt: new Date(),
      positionLocks: locksFromCells(source, every.filter((x) => locked.has(cellKey(x))), newId),
    }, asDefault);
    onClose();
    w.showToast(`Saved “${trimmed}”`);
  };

  const head = (label: string, says: string, cells: Cell[], wide: number) => (
    <Pressable key={says} accessibilityRole="button" accessibilityLabel={`${full(cells) ? 'Unlock' : 'Lock'} ${says}`} disabled={!cells.length} onPress={() => toggle(cells)}
      style={({ pressed }) => [styles.head, { width: wide, opacity: pressed ? 0.5 : 1 }]}>
      <View style={[styles.headPill, !!cells.length && { backgroundColor: c.accentSoft }]}>
        <Text maxFontSizeMultiplier={1.1} style={{ color: cells.length ? c.accent : c.muted, fontSize: 13, fontWeight: '700' }}>{label}</Text>
      </View>
    </Pressable>
  );

  return (
    <Form title="Save as template" save="Save" saveDisabled={!name.trim()} dirty={dirty} onSave={save} onClose={onClose}>
      <Field label="Template name" value={name} onChangeText={(v) => { setDirty(true); setName(v); }} placeholder="Saturday rotation" autoCapitalize="sentences" autoFocus={!initialName} />

      <View style={{ gap: 9 }}>
        <Section>
          {owner ? (
            <ToggleLine title="Use for every new game" detail="Only one template can be your default" disabled={!locked.size} on={asDefault} onChange={(v) => { setDirty(true); setMakeDefault(v); }} />
          ) : (
            <Line first><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>Only {ownerDisplayName(w.access)} can choose the team&apos;s default template.</Text></Line>
          )}
        </Section>
        {owner && <Text style={[styles.foot, { color: c.muted }]}>{defaultTemplateHelp(locked.size, asDefault, current, name.trim())}</Text>}
      </View>

      <View style={{ gap: 9 }}>
        <Section title="Position locks" note={<Text style={{ color: c.muted, fontSize: 14 }}>{locked.size} locked</Text>}>
          {every.length === 0 ? (
            <Line first><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>Nobody has a position yet, so this saves only the batting order.</Text></Line>
          ) : (
            <View style={styles.grid}>
              <View>
                {head(full(every) ? 'None' : 'All', 'all cells', every, LABEL_W)}
                {positions.map((pos) => head(pos, `all ${pos}`, every.filter((x) => x.position === pos), LABEL_W))}
              </View>
              <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 12 }}>
                {source.innings.map((_, inning) => (
                  <View key={inning}>
                    {head(`Inn ${inning + 1}`, `inning ${inning + 1}`, every.filter((x) => x.inning === inning), CELL_W)}
                    {positions.map((pos) => {
                      const pid = holderAt(source, inning, pos);
                      const p = pid ? w.byId.get(pid) : undefined;
                      const on = locked.has(cellKey({ position: pos, inning }));
                      return (
                        <Pressable key={pos} disabled={!pid} onPress={() => toggle([{ position: pos, inning }])} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !pid }}
                          accessibilityLabel={`${pos}, inning ${inning + 1}: ${p ? w.nameOf(p) : 'open'}`} style={styles.slot}>
                          <View style={[styles.cell, on ? { backgroundColor: c.accent, borderColor: c.accent, borderStyle: 'solid' }
                            : { backgroundColor: c.ground, borderColor: pid ? C.gray3 : 'transparent' }]}>
                            <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ color: on ? '#fff' : c.muted, fontSize: 12, fontWeight: '600' }}>{p ? w.nameOf(p) : '–'}</Text>
                            {pid && (on ? <Lock size={10} color="#fff" strokeWidth={3} /> : <LockOpen size={10} color={c.muted} strokeWidth={2.5} />)}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </Section>
        {every.length > 0 && (
          <Text style={[styles.foot, { color: c.muted }]}>
            {lockAll
              ? 'Every filled spot starts locked. Tap one to leave it open, or tap None, a position or an inning to change a whole group.'
              : 'Tap a filled spot to lock it into the template, or tap All, a position or an inning to lock a whole group. Everything else stays open for you or Auto-Fill next time.'}
          </Text>
        )}
      </View>
    </Form>
  );
}

const LABEL_W = 64;
const CELL_W = 74;
const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingTop: 90 },
  row: { flexDirection: 'row', alignItems: 'stretch' },
  pick: { flex: 1, gap: 6, paddingLeft: 18, paddingVertical: 14, minHeight: 60, justifyContent: 'center' },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  more: { width: 52, alignItems: 'center', justifyContent: 'center' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  foot: { fontSize: 13, lineHeight: 18, paddingHorizontal: 18 },
  grid: { flexDirection: 'row', paddingLeft: 10, paddingVertical: 8 },
  head: { height: 48, justifyContent: 'center', alignItems: 'center' },
  headPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  slot: { width: CELL_W, height: 48, padding: 2 },
  cell: { flex: 1, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
});
