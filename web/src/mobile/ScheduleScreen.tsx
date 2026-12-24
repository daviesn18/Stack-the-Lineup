// Android: the Games tab. The open game and how ready it is, the schedule, and
// the last few archived games.

import { ChevronRight, CircleCheck, Circle, TriangleAlert } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { scheduledTitle, upcomingGames } from '@/core/schedule';
import { useTeam } from '@/data/teamStore';
import { usePalette } from '@/ui/kit';
import { gameStatus, gameTitle, gameWhen, plural } from '@/workbench/gameStatus';
import { STALE_MS } from '@/workbench/season';
import { useWorkbench } from '@/workbench/state';
import { C } from '@/workbench/theme';

import { CalendarForm, GameDetailsForm } from './GameForms';
import { Line, Pill, Section, styles as shared, useCanSave } from './parts';

const time = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function whenText(d: Date) {
  const days = Math.round((dayStart(d) - dayStart(new Date())) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 1 ? `In ${days} days` : `${plural(-days, 'day')} ago`;
}

export function ScheduleScreen({ editable }: { editable: boolean }) {
  const w = useWorkbench();
  const c = usePalette();
  const { data, openScheduledGame } = useTeam();
  const canSave = useCanSave();
  const st = gameStatus(w);
  const [form, setForm] = useState<'details' | 'calendar' | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const syncing = useAutoSync(editable);
  const linked = !!data?.calendar.url;
  const games = upcomingGames(data?.scheduledGames ?? []).filter((g) => g.id !== data?.currentGameId);
  const shown = showAll ? games : games.slice(0, 5);

  const open = (id: string) => {
    if (opening || !canSave()) return;
    setOpening(id);
    void openScheduledGame(id).finally(() => setOpening(null));
  };
  const steps = [
    { label: 'Batting order', meta: `${st.here} of ${st.total} coming`, state: st.total ? 'done' : 'todo', step: 2 as const },
    {
      label: 'Defense', step: 3 as const, state: !st.started ? 'todo' : st.fpOk ? 'done' : 'warn',
      meta: !st.started ? 'No positions yet' : st.fpOk ? `All ${w.lineup.innings.length} innings pass fair play` : plural(st.issueCount, 'fair-play issue'),
    },
  ];

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={shared.body}>
        <Section title={`Open game · ${whenText(w.lineup.gameDate)}`} action={editable ? 'Edit' : undefined} onAction={() => setForm('details')}>
          <View style={styles.game}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 22, fontWeight: '700' }}>{gameTitle(w.lineup)}</Text>
              <Text style={{ color: c.muted, fontSize: 15 }}>{gameWhen(w.lineup.gameDate)}</Text>
            </View>
            <Pill color={st.finalized ? 'green' : 'gray'} text={st.finalized ? 'Finalized' : 'Draft'} />
          </View>
          {steps.map((s) => (
            <Line key={s.label} onPress={() => w.goStep(s.step)} label={`${s.label}, ${s.meta}`}>
              {s.state === 'done' ? <CircleCheck size={22} color={C.green} /> : s.state === 'warn' ? <TriangleAlert size={22} color={c.warn} /> : <Circle size={22} color={C.gray3} />}
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{s.label}</Text>
                <Text style={{ color: s.state === 'warn' ? c.warn : c.muted, fontSize: 14 }}>{s.meta}</Text>
              </View>
              <ChevronRight size={20} color={c.muted} />
            </Line>
          ))}
        </Section>

        <Section title="Schedule" action={!editable ? undefined : syncing ? 'Syncing…' : linked ? 'Sync' : 'Import'} onAction={() => setForm('calendar')}>
          {shown.map((g, i) => {
            const saved = data?.savedGames[g.id];
            const title = scheduledTitle(g);
            const meta = `${g.date.toLocaleDateString('en-US', { weekday: 'short' })} · ${time(g.date)}${g.location ? ` · ${g.location}` : ''}`;
            return (
              <Line key={g.id} first={i === 0} onPress={editable ? () => open(g.id) : undefined} disabled={!!opening} label={`${title}, ${gameWhen(g.date)}`}>
                <DateBlock date={g.date} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{title}</Text>
                  <Text numberOfLines={1} style={{ color: c.muted, fontSize: 14 }}>{meta}</Text>
                </View>
                {opening === g.id ? <ActivityIndicator color={c.accent} />
                  : saved?.hasContent && <Pill color={saved.status === 'finalized' ? 'green' : 'gray'} text={saved.status === 'finalized' ? 'Finalized' : 'Draft'} />}
              </Line>
            );
          })}
          {games.length === 0 && (
            <Line first>
              <Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>
                {linked || !editable ? 'No other games coming up.' : 'Import your GameChanger calendar to pick games from your schedule. Each game keeps its own lineup.'}
              </Text>
            </Line>
          )}
          {games.length > shown.length && (
            <Line onPress={() => setShowAll(true)}><Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>Show {plural(games.length - shown.length, 'more game')}</Text></Line>
          )}
        </Section>

        {w.gameLogs.length > 0 && (
          <Section title="Archived" action="Season" onAction={() => w.go('stats')}>
            {w.gameLogs.slice(0, 3).map((g, i) => (
              <Line key={g.id} first={i === 0} onPress={() => { w.go('stats'); w.openGameLog(g.id); }} label={`${gameTitleOf(g.opponent)}, ${gameWhen(g.gameDate)}`}>
                <DateBlock date={g.gameDate} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{gameTitleOf(g.opponent)}</Text>
                  <Text style={{ color: c.muted, fontSize: 14 }}>{plural(g.inningsPlayed, 'inning')}</Text>
                </View>
                <ChevronRight size={20} color={c.muted} />
              </Line>
            ))}
          </Section>
        )}
      </ScrollView>
      {opening && <Pressable accessibilityLabel="Opening the game" style={StyleSheet.absoluteFill} />}
      {form === 'details' && <GameDetailsForm onClose={() => setForm(null)} />}
      {form === 'calendar' && <CalendarForm onClose={() => setForm(null)} />}
    </View>
  );
}

const gameTitleOf = (opponent: string) => (opponent ? `vs ${opponent}` : 'Game');

/** Pulls a stale linked calendar again, quietly, once per visit to the team. */
function useAutoSync(editable: boolean): boolean {
  const { data, syncCalendar, sync } = useTeam();
  const [busy, setBusy] = useState(false);
  const done = useRef(false);
  const linked = !!data?.calendar.url;
  const syncedAt = data?.calendar.syncedAt?.getTime() ?? 0;
  useEffect(() => {
    if (done.current || !linked || !editable || sync.behind) return;
    done.current = true;
    if (Date.now() - syncedAt < STALE_MS) return;
    const run = async () => { setBusy(true); await syncCalendar(); setBusy(false); };
    void run();
  }, [linked, editable, sync.behind, syncedAt, syncCalendar]);
  return busy;
}

function DateBlock({ date }: { date: Date }) {
  const c = usePalette();
  return (
    <View style={{ width: 40, alignItems: 'center' }}>
      <Text maxFontSizeMultiplier={1.2} style={{ color: c.muted, fontSize: 11, fontWeight: '700' }}>{date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{ color: c.ink, fontSize: 19, fontWeight: '700' }}>{date.getDate()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  game: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
});
