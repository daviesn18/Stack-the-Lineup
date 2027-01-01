// Android: the History tab. Totals by player, the archived games, and the team's
// position coverage and bench innings; and one archived game in full.

import { ChevronRight, CircleCheck, Copy, Info, TriangleAlert } from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { buildRecap, issueSentence, pitchingSentence, recapSummary } from '@/core/gameRecap';
import { completeBattingOrder, shortName } from '@/core/lineupOps';
import { displayName, isInfield, POSITION_NAMES, type FieldPosition, type GameLog, type Player } from '@/core/model';
import { signal } from '@/data/analytics';
import { copyGameLog, copyMessage, lineupFromGameLog, lineupHasContent, templateNameForLog } from '@/core/templates';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { useReadyToArchive } from '@/workbench/archiveReminder';
import { plural } from '@/workbench/gameStatus';
import type { GateContext, GateState, ProFeature } from '@/workbench/proGate';
import { neverPlayed, peopleIn, seasonTotals, type PlayerTotals } from '@/workbench/season';
import { useWorkbench, type HistView } from '@/workbench/state';
import { badgeColor, C } from '@/workbench/theme';

import { ReadyToArchive } from './ArchiveReminder';
import { ArchiveForm, NotesForm, PitchCountsForm } from './GameForms';
import { Line, Pill, Section, SeePro, Segmented, useCanSave } from './parts';
import { Screen } from './Screen';
import { SaveTemplateForm, SaveTemplateRow } from './Templates';

const VIEWS: [HistView, string][] = [['players', 'Players'], ['games', 'Games'], ['team', 'Team']];
const logTitle = (g: GameLog) => (g.opponent ? `vs ${g.opponent}` : 'Game');
const shortDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
type Totals = ReturnType<typeof seasonTotals>;

export function SeasonScreen({ gateOf }: { gateOf(f: ProFeature): GateState }) {
  const [archiving, setArchiving] = useState(false);
  // Shown without Pro too: archiving is free.
  const ready = useReadyToArchive() && <ReadyToArchive onArchive={() => setArchiving(true)} />;
  return (
    <>
      <History gateOf={gateOf} ready={ready} />
      {archiving && <ArchiveForm gateOf={gateOf} onClose={() => setArchiving(false)} />}
    </>
  );
}

function History({ gateOf, ready }: { gateOf(f: ProFeature): GateState; ready: ReactNode }) {
  const w = useWorkbench();
  const totals = useMemo(() => seasonTotals(w.players, w.gameLogs), [w.players, w.gameLogs]);
  const gate = gateOf('game_history');
  const n = w.gameLogs.length;
  if (gate === 'pending') return null;
  if (gate === 'locked') {
    return (
      <Screen title="History">
        {ready}
        <Notice>{`Season history is part of Pro. ${n ? `You have ${plural(n, 'archived game')}, and ${n === 1 ? "it's" : "they're"} kept.` : 'Archiving a game is free, and every game you archive is kept.'}`}</Notice>
        <SeePro feature="game_history" />
      </Screen>
    );
  }
  if (n === 0) return <Screen title="History">{ready}<Notice>No archived games yet. After a game, tap the archive button on the Lineup or Positions tab.</Notice></Screen>;
  const empty = w.players.length === 0;
  return (
    <Screen title="History" pinned={<Segmented label="History" value={w.histView} options={VIEWS} onChange={w.setHistView} />}>
      {ready}
      {w.histView === 'games' && <Games />}
      {w.histView !== 'games' && empty && <Notice>No players on the roster. Your archived games are under Games.</Notice>}
      {w.histView === 'players' && !empty && <Players totals={totals} />}
      {w.histView === 'team' && !empty && <Coverage totals={totals} />}
    </Screen>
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

/** A card for each player, as on the iPhone: totals, innings at each position, and spots they haven't had. */
function Players({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const list = w.players.filter((p) => totals.get(p.id)!.games > 0).sort((a, b) => displayName(a).localeCompare(displayName(b)));
  if (!list.length) return <Notice>Nobody on the roster has played in an archived game yet.</Notice>;
  return <>{list.map((p) => <PlayerCard key={p.id} p={p} t={totals.get(p.id)!} />)}</>;
}

function PlayerCard({ p, t }: { p: Player; t: PlayerTotals }) {
  const { positions } = useWorkbench();
  const c = usePalette();
  const most = Math.max(1, ...positions.map((pos) => t.at[pos] ?? 0));
  const gaps = neverPlayed(p, t, positions);
  const stats = [[t.innings, 'innings', c.ink], [t.bench, 'bench', c.danger], [t.infield, 'infield', C.blue], [t.outfield, 'outfield', C.green]] as const;
  const at = positions.filter((pos) => t.at[pos]).map((pos) => `${POSITION_NAMES[pos]} ${t.at[pos]}`).join(', ');
  return (
    <Section>
      <View accessible accessibilityLabel={`${displayName(p)}, ${plural(t.games, 'game')}. ${stats.map(([n, what]) => `${n} ${what}`).join(', ')}. ${at}${gaps.length ? `. Never played ${gaps.map((g) => POSITION_NAMES[g]).join(', ')}` : ''}`} style={styles.playerCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={[styles.avatar, { backgroundColor: c.accentSoft }]}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontSize: 14, fontWeight: '700' }}>{`${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase() || '?'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: c.ink, fontSize: 17, fontWeight: '600' }}>{displayName(p)}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>{plural(t.games, 'game')} played</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {stats.map(([n, what, color]) => (
            <View key={what} style={[styles.stat, { backgroundColor: c.ground }]}>
              <Text maxFontSizeMultiplier={1.3} style={{ color, fontSize: 18, fontWeight: '700' }}>{n}</Text>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: c.muted, fontSize: 12 }}>{what}</Text>
            </View>
          ))}
        </View>
        <View style={{ gap: 5 }}>
          <Text style={{ color: c.muted, fontSize: 14 }}>Innings at position</Text>
          {positions.map((pos) => {
            const n = t.at[pos] ?? 0;
            const never = p.positionPreferences[pos] === 'Never' && !n;
            return (
              <View key={pos} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text maxFontSizeMultiplier={1.2} style={{ width: 36, color: never ? C.gray3 : c.muted, fontSize: 13 }}>{pos}</Text>
                <View style={[styles.track, { backgroundColor: c.line, opacity: never ? 0.45 : 1 }]}>
                  <View style={{ width: `${(100 * n) / most}%`, height: 8, borderRadius: 4, backgroundColor: isInfield(pos) ? C.blue : C.green }} />
                </View>
                <Text maxFontSizeMultiplier={1.2} style={{ width: 26, textAlign: 'right', color: never ? C.gray3 : c.muted, fontSize: 13 }}>{never ? '—' : n}</Text>
              </View>
            );
          })}
        </View>
        {gaps.length > 0 && (
          <View style={[styles.gaps, { borderTopColor: c.line }]}>
            <Text style={{ color: c.muted, fontSize: 14 }}>Never played</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{gaps.map((g) => <Pill key={g} text={g} color="orange" />)}</View>
          </View>
        )}
      </View>
    </Section>
  );
}

/** Which positions each player has had this season, and how often each sat. */
function Coverage({ totals }: { totals: Totals }) {
  const w = useWorkbench();
  const c = usePalette();
  const bench = w.players.map((p) => ({ p, n: totals.get(p.id)!.bench })).sort((a, b) => b.n - a.n);
  const most = Math.max(1, ...bench.map((b) => b.n));
  return (
    <>
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 17, fontWeight: '600', paddingHorizontal: 4 }}>Position coverage</Text>
        <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 4 }}>
          {([['played', 'Played'], ['yet', 'Yet to play'], ['never', 'N/A']] as const).map(([kind, text]) => (
            <View key={kind} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Dot kind={kind} /><Text style={{ color: c.muted, fontSize: 13 }}>{text}</Text></View>
          ))}
        </View>
        <View>
          <View style={styles.coverRow}>
            <View style={{ width: 92 }} />
            {w.positions.map((pos) => <Text key={pos} numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ flex: 1, textAlign: 'center', color: c.muted, fontSize: 12, fontWeight: '600' }}>{pos}</Text>)}
          </View>
          {w.players.map((p) => {
            const had = totals.get(p.id)!.played;
            const kinds = w.positions.map((pos) => (had.has(pos) ? 'played' : p.positionPreferences[pos] === 'Never' ? 'never' : 'yet') as DotKind);
            const list = (k: DotKind) => w.positions.filter((_, i) => kinds[i] === k).join(', ') || 'none';
            return (
              <View key={p.id} accessible accessibilityLabel={`${shortName(p)}. Played ${list('played')}. Yet to play ${list('yet')}.`} style={styles.coverRow}>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ width: 92, color: c.muted, fontSize: 14, paddingLeft: 4 }}>{shortName(p)}</Text>
                {kinds.map((k, i) => <View key={i} style={{ flex: 1, alignItems: 'center' }}><Dot kind={k} /></View>)}
              </View>
            );
          })}
        </View>
      </View>
      <Section title="Bench innings this season">
        {bench.map(({ p, n }, i) => (
          <Line key={p.id} first={i === 0} label={`${shortName(p)}, ${plural(n, 'inning')}`}>
            <Text numberOfLines={1} style={{ width: 86, color: c.muted, fontSize: 15 }}>{shortName(p)}</Text>
            <View style={[styles.track, { backgroundColor: c.line }]}><View style={{ width: `${(100 * n) / most}%`, height: 8, borderRadius: 4, backgroundColor: '#FA6B6B' }} /></View>
            <Text style={{ width: 26, textAlign: 'right', color: c.muted, fontSize: 15 }}>{n}</Text>
          </Line>
        ))}
      </Section>
    </>
  );
}

type DotKind = 'played' | 'yet' | 'never';
function Dot({ kind }: { kind: DotKind }) {
  return <View style={[styles.dot, kind === 'played' ? { backgroundColor: C.blue, borderColor: C.blue } : kind === 'yet' ? { backgroundColor: 'rgba(255,149,0,0.22)', borderColor: C.orange } : { backgroundColor: C.gray3, borderColor: C.gray3 }]} />;
}

function Badge({ pos }: { pos: FieldPosition }) {
  return <View style={[styles.badge, { backgroundColor: badgeColor(pos) }]}><Text maxFontSizeMultiplier={1.2} style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{pos}</Text></View>;
}

export function GameLogScreen({ log, editable, gateOf }: { log: GameLog; editable: boolean; gateOf(f: ProFeature, ctx?: GateContext): GateState }) {
  const w = useWorkbench();
  const c = usePalette();
  const { deleteGameLog } = useTeam();
  const canSave = useCanSave();
  const [form, setForm] = useState<'pitches' | 'notes' | 'template' | null>(null);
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
  const copy = () => {
    const go = () => {
      // Leaves for the lineup first, so the toast and its Undo show where the change is.
      w.openGameLog(null);
      w.goStep(2);
      w.edit((l) => completeBattingOrder(copyGameLog(l, log, w.players, w.team.gameInningCount, w.positions), w.players), `Copied the ${log.opponent || shortDate(log.gameDate)} lineup`, 10_000);
      signal('history.lineup.applied', { inningsPlayed: log.inningsPlayed });
    };
    if (!lineupHasContent(w.lineup)) { go(); return; }
    Alert.alert('Copy to current game?', copyMessage(w.lineup, log, w.players), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Copy', onPress: go },
    ]);
  };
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
    <Screen title={logTitle(log)}>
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
        <Section title="Reuse this game">
          <Line first onPress={copy}>
            <Copy size={20} color={c.accent} />
            <Text style={{ flex: 1, color: c.accent, fontSize: 16, fontWeight: '600' }}>Copy to current game</Text>
          </Line>
        </Section>
      )}
      {editable && <SaveTemplateRow gateOf={gateOf} onOpen={() => setForm('template')} />}
      {editable && (
        <Pressable accessibilityRole="button" onPress={remove} style={styles.remove}>
          <Text style={{ color: c.danger, fontSize: 16, fontWeight: '600' }}>Delete game</Text>
        </Pressable>
      )}
    </Screen>
    {/* Outside the scroll view: with the keyboard up, it would swallow the first tap on Save. */}
    {form === 'pitches' && <PitchCountsForm log={log} onClose={() => setForm(null)} />}
    {form === 'notes' && <NotesForm log={log} onClose={() => setForm(null)} />}
    {form === 'template' && (
      <SaveTemplateForm lockAll source={lineupFromGameLog(log, w.players, w.team.gameInningCount)} initialName={templateNameForLog(log)} onClose={() => setForm(null)} />
    )}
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
  playerCard: { padding: 16, gap: 14 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  stat: { flex: 1, alignItems: 'center', borderRadius: 10, paddingVertical: 7, paddingHorizontal: 2 },
  gaps: { gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  coverRow: { flexDirection: 'row', alignItems: 'center', minHeight: 28 },
  dot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  badge: { minWidth: 34, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 3, alignItems: 'center' },
  gridRow: { height: 38, flexDirection: 'row', alignItems: 'center' },
  cell: { width: 46, alignItems: 'center', textAlign: 'center' },
  cellText: { fontSize: 13, fontWeight: '600' },
  remove: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
