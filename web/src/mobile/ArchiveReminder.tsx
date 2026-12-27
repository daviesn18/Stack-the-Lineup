// Android: the reminder to archive a finished game. ArchiveNudge asks on the
// Lineup tab and can be put off for a day; ReadyToArchive stays in History
// until the game is archived.

import { Pressable, StyleSheet, View } from 'react-native';

import { usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { useArchiveNudge } from '@/workbench/archiveReminder';
import { gameWhen } from '@/workbench/gameStatus';
import { useWorkbench } from '@/workbench/state';

import { Line, Section } from './parts';

export function ArchiveNudge({ onArchive }: { onArchive(): void }) {
  const c = usePalette();
  const nudge = useArchiveNudge();
  if (!nudge) return null;
  return (
    <Section title="Game played?">
      <Line first>
        <View style={{ flex: 1, gap: 12 }}>
          <Text style={{ color: c.ink, fontSize: 16, lineHeight: 22 }}>{nudge.message}</Text>
          <View style={styles.buttons}>
            <Small title="Archive now" main onPress={() => { nudge.accept(); onArchive(); }} />
            <Small title="Not yet" onPress={nudge.dismiss} />
          </View>
        </View>
      </Line>
    </Section>
  );
}

export function ReadyToArchive({ onArchive }: { onArchive(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const l = w.lineup;
  return (
    <Section title="Ready to archive">
      <Line first>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{l.opponent ? `vs ${l.opponent}` : 'No opponent'}</Text>
          <Text style={{ color: c.muted, fontSize: 14 }}>{gameWhen(l.gameDate).split(' · ')[0]}</Text>
        </View>
        <Small title="Archive" main onPress={onArchive} />
      </Line>
    </Section>
  );
}

function Small({ title, main, onPress }: { title: string; main?: boolean; onPress(): void }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.button, main && { backgroundColor: c.accentSoft }, pressed && { opacity: 0.6 }]}>
      <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 48, borderRadius: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
});
