// Android: the games coming up, opened from the Lineup tab. Picking one opens
// its own lineup. Also where a GameChanger calendar is linked.

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { scheduledTitle, upcomingGames } from '@/core/schedule';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { gameWhen } from '@/workbench/gameStatus';
import { STALE_MS } from '@/workbench/season';

import { CalendarForm } from './GameForms';
import { Form, Line, Pill, Section, useCanSave } from './parts';

const time = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export function ScheduleForm({ editable, syncing, onClose }: { editable: boolean; syncing: boolean; onClose(): void }) {
  const c = usePalette();
  const { data, openScheduledGame } = useTeam();
  const canSave = useCanSave();
  const [calendar, setCalendar] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const linked = !!data?.calendar.url;
  const games = upcomingGames(data?.scheduledGames ?? []).filter((g) => g.id !== data?.currentGameId);

  const open = (id: string) => {
    if (opening || !canSave()) return;
    setOpening(id);
    void openScheduledGame(id).finally(() => { setOpening(null); onClose(); });
  };

  return (
    <Form title="Schedule" dirty={false} onClose={onClose}>
      {done && <Notice>{done}</Notice>}
      <Section title="Coming up" action={!editable ? undefined : syncing ? 'Syncing…' : linked ? 'Sync' : 'Import'} onAction={() => { setDone(null); setCalendar(true); }}>
        {games.map((g, i) => {
          const saved = data?.savedGames[g.id];
          const title = scheduledTitle(g);
          const meta = `${g.date.toLocaleDateString('en-US', { weekday: 'short' })} · ${time(g.date)}${g.location ? ` · ${g.location}` : ''}`;
          return (
            <Line key={g.id} first={i === 0} onPress={editable ? () => open(g.id) : undefined} disabled={!!opening} label={`${title}, ${gameWhen(g.date)}`}>
              <DateBlock date={g.date} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontSize: 17 }}>{title}</Text>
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
              {linked || !editable ? 'No other games coming up.' : 'Import your GameChanger calendar or an .ics file to pick games from your schedule. Each game keeps its own lineup.'}
            </Text>
          </Line>
        )}
      </Section>
      {calendar && <CalendarForm onDone={setDone} onClose={() => setCalendar(false)} />}
    </Form>
  );
}

/** Pulls a stale linked calendar again, quietly, once per visit to the team. */
export function useAutoSync(editable: boolean): boolean {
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
