// Android: the Season tab. Totals by player, the archived games, and position
// coverage; and one archived game in full.

import { ChevronRight, CircleCheck, Info, TriangleAlert } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { buildRecap, issueSentence, pitchingSentence, recapSummary } from '@/core/gameRecap';
import { shortName } from '@/core/lineupOps';
import type { FieldPosition, GameLog } from '@/core/model';
import { signal } from '@/data/analytics';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { plural } from '@/workbench/gameStatus';
import type { GateState, ProFeature } from '@/workbench/proGate';
import { peopleIn, seasonTotals } from '@/workbench/season';
import { useWorkbench, type HistView } from '@/workbench/state';
import { badgeColor, C } from '@/workbench/theme';

import { NotesForm, PitchCountsForm } from './GameForms';
import { Line, Section, Segmented, styles as shared, useCanSave } from './parts';

const VIEWS: [HistView, string][] = [['games', 'Games'], ['players', 'Players'], ['team', 'Positions']];
const logTitle = (g: GameLog) => (g.opponent ? `vs ${g.opponent}` : 'Game');
const shortDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
type Totals = ReturnType<typeof seasonTotals>;

export function SeasonScreen({ gateOf }: { gateOf(f: ProFeature): GateState }) {
  const w = useWorkbench();
  const totals = useMemo(() => seasonTotals(w.players, w.gameLogs), [w.players, w.gameLogs]);
  const gate = gateOf('game_history');
  const n = w.gameLogs.length;
  if (gate === 'pending') return null;
  if (gate === 'locked') {
    return (
      <View style={shared.body}>
        <Notice>{`Season history is part of Pro. ${n ? `You have ${plural(n, 'archived game')}, and ${n === 1 ? "it's" : "they're"} kept.` : 'Archiving a game is free, and every game you archive is kept.'}`}</Notice>
      </View>
    );
  }
  if (n === 0) return <View style={shared.body}><Notice>No archived games yet. After a game, start a new one from the Games tab and choose to archive the last.</Notice></View>;
  return (
    <ScrollView contentContainerStyle={shared.body}>
      <Segmented label="Season" value={w.histView} options={VIEWS} onChange={w.setHistView} />
      {w.histView === 'games' && <Games />}
      {w.histView === 'players' && <Players totals={totals} />}
      {w.histView === 'team' && <Coverage totals={totals} />}
    </ScrollView>
  );
}

function Games() {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <Section title="Season stats only count archived games">
      {w.gameLogs.map((g, i) => {
        const pitchers = Object.values(g.pitchCounts).filter((x) => x > 0).length;
        return (
          <Line key={g.id} first={i === 0} onPress={() => w.openGameLog(g.id)} label={`${logTitle(g)}, ${shortDate(g.gameDate)}`}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{logTitle(g)}</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>
                {[shortDate(g.gameDate), plural(g.inningsPlayed, 'inning'), pitchers > 0 && plural(pitchers, 'pitcher')].filter(Boolean).join(' · ')}
              </Text>
              {!!g.notes && <Text numberOfLines={1} style={{ color: c.muted, fontSize: 14 }}>{g.notes}</Text>}
            </View>
            <ChevronRight size={20} color={c.muted} />
          </Line>
        );
      })}
    </Section>
  );
}

function Players({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const c = usePalette();
  const head = [styles.number, { color: c.muted, fontSize: 12, fontWeight: '600' as const }];
  return (
    <Section title="Innings this season">
      <Line first>
        <Text style={{ flex: 1, color: c.muted, fontSize: 12, fontWeight: '600' }}>Player</Text>
        <Text maxFontSizeMultiplier={1.2} style={head}>Infield</Text><Text maxFontSizeMultiplier={1.2} style={head}>Outfield</Text><Text maxFontSizeMultiplier={1.2} style={head}>Bench</Text>
      </Line>
      {w.players.map((p) => {
        const t = totals.get(p.id)!;
        return (
          <Line key={p.id}>
            <Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontSize: 16 }}>{shortName(p)}</Text>
            <Text style={[styles.number, { color: C.blue }]}>{t.infield}</Text>
            <Text style={[styles.number, { color: C.green }]}>{t.outfield}</Text>
            <Text style={[styles.number, { color: c.muted }]}>{t.bench}</Text>
          </Line>
        );
      })}
    </Section>
  );
}

/** Which positions each player has had this season. */
function Coverage({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const c = usePalette();
  return (
    <Section title="Positions played this season">
      {w.players.map((p, i) => {
        const had = totals.get(p.id)!.played;
        const yet = w.positions.filter((pos) => !had.has(pos) && p.positionPreferences[pos] !== 'Never');
        return (
          <Line key={p.id} first={i === 0}>
            <View style={{ flex: 1, gap: 6, paddingVertical: 4 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '500' }}>{shortName(p)}</Text>
              <View style={styles.badges}>
                {w.positions.filter((pos) => had.has(pos)).map((pos) => <Badge key={pos} pos={pos} />)}
                {had.size === 0 && <Text style={{ color: c.muted, fontSize: 14 }}>No innings yet</Text>}
              </View>
              {had.size > 0 && yet.length > 0 && <Text style={{ color: c.muted, fontSize: 13 }}>Yet to play {yet.join(', ')}</Text>}
            </View>
          </Line>
        );
      })}
    </Section>
  );
}

function Badge({ pos }: { pos: FieldPosition }) {
  return <View style={[styles.badge, { backgroundColor: badgeColor(pos) }]}><Text maxFontSizeMultiplier={1.2} style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{pos}</Text></View>;
}

export function GameLogScreen({ log, editable, gateOf }: { log: GameLog; editable: boolean; gateOf(f: ProFeature): GateState }) {
  const w = useWorkbench();
  const c = usePalette();
  const { deleteGameLog } = useTeam();
  const canSave = useCanSave();
  const [form, setForm] = useState<'pitches' | 'notes' | null>(null);
  const people = peopleIn(log, w.byId);
  const recap = buildRecap(log, w.team.fairPlayConfig);
  const pitches = Object.entries(log.pitchCounts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const text = { flex: 1, color: c.ink, fontSize: 16 } as const;
  const side = { color: c.muted, fontSize: 15 } as const;
  const facts: [string, string][] = [
    ['Date', log.gameDate.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })],
    ['Innings played', `${log.inningsPlayed} of ${log.innings.length}`],
    ['Archived', `${log.archivedAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${log.archivedBy ? ` by ${log.archivedBy}` : ''}`],
  ];

  const share = () => void Share.share({ message: recapSummary(recap) }).then((r) => {
    if (r.action === Share.sharedAction) signal('recap.copied', { issueCount: recap.fairPlayIssues.length });
  }).catch(() => w.showToast("Couldn't share the recap"));
  const remove = () => Alert.alert('Delete this game?', `${logTitle(log)} on ${shortDate(log.gameDate)} will no longer count toward season stats or pitcher rest. This can't be undone.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => {
      if (!canSave()) return;
      deleteGameLog(log.id);
      w.openGameLog(null);
      w.showToast(`Deleted ${logTitle(log)}, ${shortDate(log.gameDate)}`);
    } },
  ]);

  return (
    <View style={{ flex: 1 }}>
    <ScrollView contentContainerStyle={shared.body}>
      <Section>
        {facts.map(([label, value], i) => <Line key={label} first={i === 0}><Text style={text}>{label}</Text><Text style={side}>{value}</Text></Line>)}
      </Section>

      <Section title="Recap" action="Share" onAction={share}>
        <Line first><Text style={text}>{plural(log.inningsPlayed, 'inning')} played. {pitchingSentence(recap) ?? 'No pitchers recorded.'}</Text></Line>
        {recap.fieldingMinimumSkipped && <Line><Info size={18} color={c.muted} /><Text style={text}>Too short to judge against your fielding-innings minimum.</Text></Line>}
        {recap.fairPlayIssues.length === 0
          ? <Line><CircleCheck size={18} color={C.green} /><Text style={text}>{recap.fieldingMinimumSkipped ? 'Nothing else was flagged.' : 'Everyone met your fair play rules.'}</Text></Line>
          : recap.fairPlayIssues.map((i) => <Line key={i.predicate}><TriangleAlert size={18} color={c.warn} /><Text style={text}>{issueSentence(i)}</Text></Line>)}
      </Section>

      <Section title="Pitch counts" action={editable && gateOf('pitch_tracking') === 'open' ? (pitches.length ? 'Edit' : 'Add') : undefined} onAction={() => setForm('pitches')}>
        {pitches.length === 0 && <Line first><Text style={{ ...text, color: c.muted }}>None recorded, so this game doesn&apos;t count toward pitcher rest.</Text></Line>}
        {pitches.map(([id, n], i) => <Line key={id} first={i === 0}><Text style={text}>{people.find(id).name}</Text><Text style={side}>{n === 1 ? '1 pitch' : `${n} pitches`}</Text></Line>)}
      </Section>

      <Section title="Batting order and positions">
        <PositionGrid log={log} people={people.grid} batters={people.batting.length} />
      </Section>

      <Section title="Notes" action={editable ? (log.notes ? 'Edit' : 'Add') : undefined} onAction={() => setForm('notes')}>
        <Line first><Text style={{ ...text, color: log.notes ? c.ink : c.muted, lineHeight: 23 }}>{log.notes || 'No notes recorded.'}</Text></Line>
      </Section>

      {editable && (
        <Pressable accessibilityRole="button" onPress={remove} style={styles.remove}>
          <Text style={{ color: c.danger, fontSize: 16, fontWeight: '600' }}>Delete game</Text>
        </Pressable>
      )}
    </ScrollView>
    {/* Outside the scroll view: with the keyboard up, it would swallow the first tap on Save. */}
    {form === 'pitches' && <PitchCountsForm log={log} onClose={() => setForm(null)} />}
    {form === 'notes' && <NotesForm log={log} onClose={() => setForm(null)} />}
    </View>
  );
}

/** Names stay put while the innings scroll sideways. Innings that weren't played are dimmed. */
function PositionGrid({ log, people, batters }: { log: GameLog; people: { id: string; name: string }[]; batters: number }) {
  const c = usePalette();
  const row = (i: number) => [styles.gridRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }, i === -1 && { borderTopWidth: 0 }];
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: 140, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: c.line }}>
        <View style={row(-1)} />
        {people.map((p, i) => (
          <View key={p.id} style={[...row(i), { paddingLeft: 12, gap: 6 }]}>
            <Text maxFontSizeMultiplier={1.2} style={{ width: 20, color: c.muted, fontSize: 13, fontWeight: '600' }}>{i < batters ? i + 1 : ''}</Text>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, color: c.ink, fontSize: 14 }}>{p.name}</Text>
          </View>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View style={row(-1)}>
            {log.innings.map((_, i) => <Text key={i} maxFontSizeMultiplier={1.2} style={[styles.cellText, styles.cell, { color: c.muted, opacity: i < log.inningsPlayed ? 1 : 0.4 }]}>{i + 1}</Text>)}
          </View>
          {people.map((p, r) => (
            <View key={p.id} style={row(r)}>
              {log.innings.map((inn, i) => {
                const pos = i < log.inningsPlayed ? inn.assignments[p.id] : undefined;
                const field = !!pos && pos !== 'Bench' && pos !== 'ABS';
                return (
                  <View key={i} style={styles.cell} accessible accessibilityLabel={`${p.name}, inning ${i + 1}: ${pos ?? (i < log.inningsPlayed ? 'unassigned' : 'not played')}`}>
                    {field ? <Badge pos={pos} /> : <Text maxFontSizeMultiplier={1.2} style={[styles.cellText, { color: c.muted }]}>{pos === 'Bench' ? 'BN' : pos ?? '—'}</Text>}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  number: { width: 58, textAlign: 'right', fontSize: 16, fontWeight: '600' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  badge: { minWidth: 34, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 3, alignItems: 'center' },
  gridRow: { height: 38, flexDirection: 'row', alignItems: 'center' },
  cell: { width: 46, alignItems: 'center', textAlign: 'center' },
  cellText: { fontSize: 13, fontWeight: '600' },
  remove: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
