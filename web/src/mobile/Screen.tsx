// Android: the frame every team tab sits in, matching the iPhone app: round
// buttons along the top, a large title that scrolls away into a small one, and
// the floating tab bar. What the tabs share (back, notices, whether changes
// are saved) comes from TeamScreens through ScreenContext.

import { ChevronLeft, History } from 'lucide-react-native';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

export const ScreenContext = createContext<{ back: { label: string; go(): void }; status: string | null; notices: ReactNode }>({
  back: { label: 'All teams', go: () => {} }, status: null, notices: null,
});

const TAB_H = 64;
/** The buttons that can sit above the tab bar. */
export const FOOTER_H = 60;
/** What the floating tab bar covers, above the phone's own bottom edge. */
export const TAB_SPACE = TAB_H + 14;

export function Screen({ title, beside, tools, strip, pinned, footer, still, children }: {
  title: string;
  /** Next to the large title. */
  beside?: ReactNode;
  /** The round buttons at the top right. */
  tools?: ReactNode;
  /** A full-width line under the top buttons. */
  strip?: ReactNode;
  /** Stays put under the title while the rest scrolls. */
  pinned?: ReactNode;
  /** Sits above the tab bar. */
  footer?: ReactNode;
  /** Stops scrolling, while a row is being dragged. */
  still?: boolean;
  children: ReactNode;
}) {
  const c = usePalette();
  const inset = useSafeAreaInsets();
  const { back, status, notices } = useContext(ScreenContext);
  const [small, setSmall] = useState(false);
  const below = inset.bottom + TAB_H + 24;
  const heading = (
    <View style={styles.heading}>
      <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={[styles.large, { color: c.ink }]}>{title}</Text>
      {beside}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={[styles.bar, { paddingTop: inset.top + 4 }]}>
        <View style={[styles.round, { backgroundColor: c.surface }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={back.label} onPress={back.go} style={styles.tool}><ChevronLeft size={25} color={c.accent} /></Pressable>
        </View>
        <View style={styles.middle}>
          {small && !pinned && <Text numberOfLines={1} importantForAccessibility="no" style={{ color: c.ink, fontSize: 17, fontWeight: '600' }}>{title}</Text>}
          {!!status && <Text numberOfLines={1} accessibilityLiveRegion="polite" style={{ color: c.muted, fontSize: 12 }}>{status}</Text>}
        </View>
        {tools ? <View style={[styles.round, { backgroundColor: c.surface }]}>{tools}</View> : <View style={{ width: 48 }} />}
      </View>
      {strip}
      {pinned && <View style={[styles.pinned, { borderBottomColor: c.line }]}>{heading}{pinned}</View>}
      <ScrollView keyboardShouldPersistTaps="handled" scrollEnabled={!still} scrollEventThrottle={32}
        onScroll={(e) => setSmall(e.nativeEvent.contentOffset.y > 44)}
        contentContainerStyle={[styles.body, { paddingBottom: below + (footer ? FOOTER_H : 0) }]}>
        {!pinned && heading}
        {notices}
        {children}
      </ScrollView>
      {footer && (
        <View style={[styles.footer, { paddingBottom: below - 12, backgroundColor: c.ground }]}>{footer}</View>
      )}
    </View>
  );
}

/** One of the round buttons at the top. */
export function Tool({ label, onPress, children }: { label: string; onPress(): void; children: ReactNode }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.tool, { opacity: pressed ? 0.5 : 1 }]}>{children}</Pressable>;
}

export type Tab = 'players' | 'lineup' | 'positions' | 'history';
const TABS: [Tab, string][] = [['players', 'Players'], ['lineup', 'Lineup'], ['positions', 'Positions'], ['history', 'History']];

export function TabBar({ tab, onTab }: { tab: Tab; onTab(t: Tab): void }) {
  const c = usePalette();
  const inset = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[styles.tabs, { bottom: inset.bottom + 6, backgroundColor: c.surface }]}>
      {TABS.map(([id, label]) => {
        const on = tab === id;
        const color = on ? c.accent : c.ink;
        return (
          <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => onTab(id)}
            style={[styles.tab, on && { backgroundColor: c.line }]}>
            <TabIcon tab={id} color={color} />
            <Text maxFontSizeMultiplier={1.1} style={{ color, fontSize: 11, fontWeight: '600' }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function TabIcon({ tab, color }: { tab: Tab; color: string }) {
  if (tab === 'history') return <History size={25} color={color} />;
  if (tab === 'players') {
    return (
      <Svg width={42} height={25} viewBox="0 0 42 25" fill={color}>
        <Circle cx={8} cy={8} r={4} /><Path d="M0 21c0-5 3-8 8-8 2 0 3.5.5 4.700 1.500C10.500 16 9.500 18.500 9.500 21z" />
        <Circle cx={34} cy={8} r={4} /><Path d="M42 21c0-5-3-8-8-8-2 0-3.500.500-4.700 1.500C31.500 16 32.500 18.500 32.500 21z" />
        <Circle cx={21} cy={6.500} r={5} /><Path d="M11 22c0-6 4-9 10-9s10 3 10 9z" />
      </Svg>
    );
  }
  if (tab === 'positions') {
    return <Svg width={34} height={25} viewBox="0 0 34 25" fill={color}><Path d="M17 3l7.500 5.500L17 14 9.500 8.500zM8.500 11l7.500 5.500L8.500 22 1 16.500zM25.500 11l7.500 5.500-7.500 5.500-7.500-5.500z" /></Svg>;
  }
  return (
    <Svg width={28} height={25} viewBox="0 0 28 25" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M11 5h15M11 12.500h15M11 20h15" /><Path strokeWidth={1.600} d="M2.500 3.500L4 2.500v5M2.500 11c.300-1.300 3-1.300 3 .200 0 1-1.500 1.800-3 3.300h3.200M2.500 17.500h3l-1.600 2c2.500 0 2.200 3.200 0 3.200-.700 0-1.200-.200-1.600-.700" />
    </Svg>
  );
}

const shadow = { shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } };
const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 },
  round: { flexDirection: 'row', borderRadius: 24, elevation: 3, ...shadow },
  tool: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: 4 },
  large: { flexShrink: 1, fontSize: 33, fontWeight: '700', letterSpacing: -0.9 },
  pinned: { paddingHorizontal: 16, paddingBottom: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  body: { paddingHorizontal: 16, paddingTop: 4, gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 8 },
  tabs: { position: 'absolute', left: 20, right: 20, height: TAB_H, borderRadius: TAB_H / 2, padding: 4, flexDirection: 'row', elevation: 8, ...shadow },
  tab: { flex: 1, borderRadius: TAB_H / 2, alignItems: 'center', justifyContent: 'center', gap: 2 },
});
