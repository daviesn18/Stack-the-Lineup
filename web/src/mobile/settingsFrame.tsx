// Android: the frame Settings pages sit in, and what they share. Pages stack
// inside one full-screen window, as on the iPhone: back goes up a page, Done
// closes Settings. Leaving something half filled in asks first, because that's
// the only thing that isn't saved already.

import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react-native';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePalette } from '@/ui/kit';
import { Text, TextInput } from '@/ui/text';
import type { GateState, ProFeature } from '@/workbench/proGate';

import { Dismissible, Line, Section, styles as shared } from './parts';

export type TeamPageName = 'team' | 'info' | 'format' | 'fair' | 'pitch' | 'coaches' | 'backup' | 'delete';
export type SettingsRoute =
  | { page: 'list' | 'account' | 'deleteAccount' | 'add' | 'newTeam' | 'tips' }
  | { page: TeamPageName; teamId: string };

export interface SettingsNav {
  push(route: SettingsRoute): void;
  back(): void;
  done(): void;
  canGoBack: boolean;
  /** How far down this page was when the coach went past it. */
  scrollY: number;
  onScrolled(y: number): void;
  /** What can't be saved yet on this page. */
  setProblems(problems: string[]): void;
  problems: string[];
  /** Keeps Settings open while something that can't be undone is running. */
  setHeld(held: boolean): void;
  /** A save that failed on a team the coach isn't working on. */
  saveError: string | null;
  dismissSaveError(): void;
  /** The coach deleted or left this team. */
  onGone(teamId: string): void;
  gateOf(f: ProFeature): GateState;
  demo?: boolean;
}

const Nav = createContext<SettingsNav | null>(null);
export const SettingsNavProvider = Nav.Provider;
export function useSettingsNav(): SettingsNav {
  const nav = useContext(Nav);
  if (!nav) throw new Error('useSettingsNav outside Settings');
  return nav;
}

export function Pane({ title, status, children }: { title: string; /** A word under the title, such as “Saving…”. */ status?: string | null; children: ReactNode }) {
  const c = usePalette();
  const inset = useSafeAreaInsets();
  const nav = useSettingsNav();
  const [start] = useState({ x: 0, y: nav.scrollY });
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={[shared.formHead, { paddingTop: inset.top + 4, backgroundColor: c.surface, borderBottomColor: c.line }]}>
        <View style={styles.side}>
          {nav.canGoBack && (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={nav.back} style={styles.back}><ChevronLeft size={26} color={c.accent} /></Pressable>
          )}
        </View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text numberOfLines={1} accessibilityRole="header" style={{ color: c.ink, fontSize: 17, fontWeight: '700' }}>{title}</Text>
          {!!status && <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.2} style={{ color: c.muted, fontSize: 12 }}>{status}</Text>}
        </View>
        <Pressable accessibilityRole="button" onPress={nav.done} style={[shared.formButton, styles.side, { alignItems: 'flex-end' }]}>
          <Text style={{ color: c.accent, fontSize: 16, fontWeight: '700' }}>Done</Text>
        </Pressable>
      </View>
      {nav.problems.length > 0 && (
        <View accessibilityLiveRegion="polite" style={[styles.problem, { backgroundColor: c.surface, borderBottomColor: c.line }]}>
          <Text style={{ color: c.warn, fontSize: 14, lineHeight: 19 }}>Not saved yet. {nav.problems[0]}</Text>
        </View>
      )}
      <ScrollView keyboardShouldPersistTaps="handled" contentOffset={start} scrollEventThrottle={64}
        onScroll={(e) => nav.onScrolled(e.nativeEvent.contentOffset.y)}
        contentContainerStyle={[shared.formBody, { paddingBottom: inset.bottom + 32 }]}>
        {nav.saveError && <Dismissible kind="error" text={nav.saveError} onPress={nav.dismissSaveError} />}
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// MARK: - Rows

/** A card with a line of explanation under it, as on the iPhone's forms. */
export function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  const c = usePalette();
  return (
    <View style={{ gap: 8 }}>
      <Section title={title}>{children}</Section>
      {!!note && <Text style={{ color: c.muted, fontSize: 14, lineHeight: 19, paddingHorizontal: 18 }}>{note}</Text>}
    </View>
  );
}

/** One line to tap. `value` sits at the right; a chevron shows when it opens a page. */
export function NavRow({ first, icon: Icon, title, detail, value, color, chevron = true, disabled, onPress }: {
  first?: boolean; icon?: LucideIcon; title: string; detail?: string; value?: string; color?: string; chevron?: boolean; disabled?: boolean; onPress(): void;
}) {
  const c = usePalette();
  return (
    <Line first={first} onPress={onPress} disabled={disabled} label={[title, value, detail].filter(Boolean).join(', ')}>
      {Icon && <Icon size={21} color={color ?? c.accent} />}
      <View style={{ flex: value ? undefined : 1, flexShrink: 1 }}>
        <Text style={{ color: color ?? c.ink, fontSize: 16 }}>{title}</Text>
        {!!detail && <Text style={{ color: c.muted, fontSize: 14 }}>{detail}</Text>}
      </View>
      {!!value && <Text numberOfLines={1} style={{ flex: 1, minWidth: 60, textAlign: 'right', color: c.muted, fontSize: 15 }}>{value}</Text>}
      {chevron && <ChevronRight size={20} color={c.muted} />}
    </Line>
  );
}

export function TextLine({ first, label, value, placeholder, disabled, onChange }: {
  first?: boolean; label: string; value: string; placeholder: string; disabled?: boolean; onChange(v: string): void;
}) {
  const c = usePalette();
  return (
    <Line first={first}>
      <Text style={{ color: c.ink, fontSize: 16 }}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} placeholder={placeholder} placeholderTextColor={c.muted}
        autoCapitalize="words" autoCorrect={false} style={{ flex: 1, minHeight: 48, textAlign: 'right', color: disabled ? c.muted : c.ink, fontSize: 16 }} />
    </Line>
  );
}

const styles = StyleSheet.create({
  side: { width: 84, minHeight: 48, justifyContent: 'center' },
  back: { width: 56, height: 48, paddingLeft: 10, justifyContent: 'center' },
  problem: { paddingHorizontal: 18, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
