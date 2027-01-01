// Android: the Pitching view of Position Summary, and what the position
// pickers say about who can pitch. Matches the iPhone's pitching table and its
// warning before a player who must rest is assigned.

import { CircleCheck, Circle } from 'lucide-react-native';
import { Alert, View } from 'react-native';

import type { FieldPosition, Player } from '@/core/model';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { useWorkbench, type AssignVia } from '@/workbench/state';

import { Line, Section } from './parts';
import { blockedPitchers, inningList, pitcherRows, pitchInfo, pitchWarning, type PitchInfo, type PitchRules } from './pitchers';
import { Sheet } from './Sheet';

export function usePitchRules(): PitchRules {
  const w = useWorkbench();
  return { gameLogs: w.gameLogs, config: w.team.pitchingConfig, gameDate: w.lineup.gameDate };
}

/** Places a player, asking first if that puts someone at pitcher who must rest or can't be checked. */
export function usePlace(): (pid: string, innings: number[], pos: FieldPosition | null, via: AssignVia) => void {
  const w = useWorkbench();
  const rules = usePitchRules();
  return (pid, innings, pos, via) => {
    const go = () => w.placeMany(pid, innings, pos, via);
    const blocked = blockedPitchers(w.lineup, { pid, innings, pos }, w.active, rules);
    if (!blocked.length) { go(); return; }
    const asks = blocked.map((p) => {
      const { title, text } = pitchWarning(p, rules);
      return { title, text: p.id === pid ? text : `This swap puts ${p.firstName} at pitcher. ${text}` };
    });
    Alert.alert(asks[0].title, asks.map((a) => a.text).join('\n\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Assign anyway', style: 'destructive', onPress: go },
    ]);
  };
}

export function PitchText({ info, size = 13 }: { info: PitchInfo; size?: number }) {
  const c = usePalette();
  return <Text style={{ color: info.tone === 'stop' ? c.danger : info.tone === 'low' ? c.warn : c.muted, fontSize: size, fontWeight: info.tone === 'ok' ? '400' : '600' }}>{info.text}</Text>;
}

export function PitchingList({ editable, onPick }: { editable: boolean; onPick(pid: string): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const rules = usePitchRules();
  const { config } = rules;
  const rows = pitcherRows(w.lineup, w.active, rules);
  const span = config.rollingWindowType === 'Calendar Week' ? 'this week' : `in ${config.rollingWindowDays} days`;
  return (
    <>
      {!config.rulesEnabled && <Notice>Pitching rules are off. Turn on Pitch counts in Settings to see rest days and pitches left.</Notice>}
      <Section title="Pitchers">
        {rows.length === 0 && <Line first><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>Everyone here is marked Never at pitcher.</Text></Line>}
        {rows.map(({ player: p, info, thrown, innings }, i) => {
          const name = `${p.firstName} ${p.lastName}`.trim();
          const assigned = innings.length ? `Pitching: ${inningList(innings)}` : editable ? 'Tap to choose innings' : 'Not pitching';
          return (
            <Line key={p.id} first={i === 0} onPress={editable ? () => onPick(p.id) : undefined}
              label={[name, assigned, info?.text, info && `${thrown} thrown ${span}`].filter(Boolean).join(', ')}>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{name}</Text>
                <Text style={{ color: innings.length ? c.ink : c.muted, fontSize: 14 }}>{assigned}</Text>
              </View>
              {info && (
                <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
                  <PitchText info={info} size={15} />
                  <Text style={{ color: c.muted, fontSize: 13 }}>{thrown} thrown {span}</Text>
                </View>
              )}
            </Line>
          );
        })}
      </Section>
      {config.rulesEnabled && rows.length > 0 && (
        <Text style={{ color: c.muted, fontSize: 14, paddingHorizontal: 18, marginTop: -8 }}>
          For {rules.gameDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, from the pitch counts on your archived games.
        </Text>
      )}
    </>
  );
}

/** Tap innings to put one player on the mound, or take them off. */
export function PitcherSheet({ player: p, onClose }: { player: Player; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const put = usePlace();
  const info = pitchInfo(p, usePitchRules());
  return (
    <Sheet title={`${p.firstName} ${p.lastName}`.trim()} subtitle="Choose innings to pitch" done="Done" onClose={onClose}>
      {info && <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}><PitchText info={info} size={15} /></View>}
      {w.lineup.innings.map((_, i) => {
        const on = w.posOf(p.id, i) === 'P';
        const other = on ? undefined : w.holder(i, 'P');
        return (
          <Line key={i} label={`Inning ${i + 1}, ${on ? 'pitching' : other ? `now ${other.firstName} ${other.lastName}` : 'open'}`} onPress={() => put(p.id, [i], on ? null : 'P', 'menu')}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16 }}>Inning {i + 1}</Text>
              {!on && <Text style={{ color: c.muted, fontSize: 14 }}>{other ? `Now: ${other.firstName} ${other.lastName}` : 'Open'}</Text>}
            </View>
            {on ? <CircleCheck size={24} color="#fff" fill={c.accent} /> : <Circle size={24} color={c.muted} />}
          </Line>
        );
      })}
    </Sheet>
  );
}
