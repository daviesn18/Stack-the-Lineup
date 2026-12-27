// Android: the printouts for the dugout. The two buttons over the Lineup tab,
// and the sheet that asks whether to print or share one.

import { BookUser, FileText, Lock, Printer, Share2 } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet } from 'react-native';

import { signal } from '@/data/analytics';
import { battingOrderPdf, coachesGuidePdf, pdfFilename } from '@/print/lineupPdf';
import { printPdf, sharePdf } from '@/print/openPdf';
import { usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { gameStatus } from '@/workbench/gameStatus';
import type { GateContext, GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';

import { Line, proOnly } from './parts';
import { Sheet } from './Sheet';

type Kind = 'battingOrder' | 'coachesGuide';

export function PrintButtons({ gateOf }: { gateOf(f: ProFeature, ctx?: GateContext): GateState }) {
  const w = useWorkbench();
  const [kind, setKind] = useState<Kind | null>(null);
  const guide = gateOf('pdf_export', { receivedReadOnly: w.access.role === 'viewer' });
  const openGuide = () => { if (guide === 'open') setKind('coachesGuide'); else if (guide === 'locked') proOnly('The Coaches Guide'); };
  return (
    <>
      <Big label="Batting Order" icon={<FileText size={19} color="#fff" />} onPress={() => setKind('battingOrder')} />
      <Big label="Coaches Guide" icon={guide === 'locked' ? <Lock size={18} color="#fff" /> : <BookUser size={19} color="#fff" />} onPress={openGuide} />
      {kind && <PrintSheet kind={kind} onClose={() => setKind(null)} />}
    </>
  );
}

function Big({ label, icon, onPress }: { label: string; icon: ReactNode; onPress(): void }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.big, { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 }]}>
      {icon}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: '#fff', fontSize: 16, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

function PrintSheet({ kind, onClose }: { kind: Kind; onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const { open } = gameStatus(w);
  const [making, setMaking] = useState<'print' | 'share' | null>(null);

  const send = async (how: 'print' | 'share') => {
    if (making) return;
    setMaking(how);
    try {
      const input = {
        lineup: w.lineup, players: w.players, gameLogs: w.gameLogs, teamName: w.team.name,
        teamColorHex: w.team.colorHex, pitchingConfig: w.team.pitchingConfig, fairPlayConfig: w.team.fairPlayConfig,
      };
      const bytes = await (kind === 'battingOrder' ? battingOrderPdf(input) : coachesGuidePdf(input));
      const name = pdfFilename(kind, w.team.name, w.lineup.opponent, w.lineup.gameDate);
      signal('pdf.exported', { type: kind });
      await (how === 'print' ? printPdf : sharePdf)(bytes, name);
      onClose();
    } catch (e) {
      Alert.alert("Couldn't make the printout", (e as Error).message);
      setMaking(null);
    }
  };

  return (
    <Sheet title={kind === 'battingOrder' ? 'Batting Order' : 'Coaches Guide'} subtitle={kind === 'battingOrder' ? 'The lineup card.' : 'Every inning on one page.'} onClose={onClose}>
      {([['print', 'Print', Printer], ['share', 'Share', Share2]] as const).map(([how, label, Icon], i) => (
        <Line key={how} first={i === 0} disabled={!!making} onPress={() => void send(how)}>
          {making === how ? <ActivityIndicator color={c.accent} /> : <Icon size={22} color={c.accent} />}
          <Text style={{ color: c.ink, fontSize: 17 }}>{label}</Text>
        </Line>
      ))}
      {kind === 'coachesGuide' && open > 0 && (
        <Text style={{ color: c.warn, fontSize: 14, paddingHorizontal: 20, paddingVertical: 8 }}>
          {open} field {open === 1 ? 'spot is' : 'spots are'} still open and {open === 1 ? 'prints' : 'print'} blank.
        </Text>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  big: { flex: 1, height: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10 },
});
