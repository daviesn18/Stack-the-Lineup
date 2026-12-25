// Android: Auto-Fill's choices, as in the iPhone's popover: this inning, or
// innings 1 through any inning, with optional typed instructions.

import { Zap } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import type { FillScope } from '@/core/autofillCoordinator';
import { openPositions } from '@/core/fairPlay';
import { Button, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { useWorkbench } from '@/workbench/state';

import { Sheet } from './Sheet';
import { defaultLastInning } from './spots';

export function AutoFillSheet({ wholeGame, onClose }: { /** Opened from the summary, which has no single inning. */ wholeGame: boolean; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const [last, setLast] = useState(() => defaultLastInning(w.lineup, (i) => openPositions(w.lineup, i, w.players, w.team.fairPlayConfig).length > 0));
  const run = (scope: FillScope) => {
    onClose();
    w.fillScope(scope);
    // One use only, as on the iPhone, so old instructions can't steer a later fill.
    w.setPrompt('');
  };
  return (
    <Sheet title="Auto-Fill positions" subtitle="Fills open spots. Players already on the field stay put." onClose={onClose}>
      <View style={styles.body}>
        <View style={{ gap: 6 }}>
          <Text style={[styles.label, { color: c.muted }]}>Instructions (optional)</Text>
          <TextInput multiline value={w.prompt} onChangeText={w.setPrompt} accessibilityLabel="Instructions"
            placeholder={'Jake pitches innings 1 to 2'} placeholderTextColor={c.muted}
            style={[styles.input, { color: c.ink, backgroundColor: c.ground, borderColor: c.line }]} />
          <Text style={{ color: c.muted, fontSize: 13 }}>Put each instruction on its own line.</Text>
        </View>
        {!wholeGame && (
          <Pressable accessibilityRole="button" onPress={() => run({ kind: 'inning', inning: w.inning })}
            style={({ pressed }) => [styles.one, { backgroundColor: c.accentSoft, opacity: pressed ? 0.6 : 1 }]}>
            <Zap size={17} color={c.accent} fill={c.accent} />
            <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>Fill inning {w.inning + 1} only</Text>
          </Pressable>
        )}
        <View style={{ gap: 10 }}>
          <Text style={[styles.label, { color: c.muted }]}>Fill from inning 1 through</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {w.lineup.innings.map((_, i) => (
              <Pressable key={i} accessibilityRole="radio" accessibilityState={{ checked: i === last }} accessibilityLabel={`Through inning ${i + 1}`} onPress={() => setLast(i)}
                style={[styles.chip, { backgroundColor: i === last ? c.accent : i < last ? c.accentSoft : c.line }]}>
                <Text maxFontSizeMultiplier={1.3} style={{ color: i === last ? '#fff' : i < last ? c.accent : c.ink, fontSize: 16, fontWeight: '700' }}>{i + 1}</Text>
              </Pressable>
            ))}
          </View>
          <Button title={last === 0 ? 'Fill inning 1' : `Fill innings 1 to ${last + 1}`} onPress={() => run({ kind: 'through', inning: last })} />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingBottom: 8, gap: 20 },
  label: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 52, maxHeight: 140, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, textAlignVertical: 'top' },
  one: { minHeight: 50, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
