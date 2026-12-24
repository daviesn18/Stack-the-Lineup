// Pieces the Android team screens share: the header, sections and rows, a
// segmented choice, and the full-screen form.

import { ChevronLeft } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PositionPreferenceTier } from '@/core/model';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { TIER_STYLE } from '@/workbench/theme';

export function Header({ title, subtitle, onBack, backLabel, right }: {
  title: string; subtitle?: string; onBack(): void; backLabel: string; right?: ReactNode;
}) {
  const c = usePalette();
  const inset = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: inset.top + 4, backgroundColor: c.surface, borderBottomColor: c.line }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={backLabel} style={styles.back} onPress={onBack}>
        <ChevronLeft size={26} color={c.accent} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} accessibilityRole="header" style={[styles.title, { color: c.ink }]}>{title}</Text>
        {!!subtitle && <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 }}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

export function HeaderButton({ label, icon, onPress, kind = 'primary' }: { label: string; icon?: ReactNode; onPress(): void; kind?: 'primary' | 'plain' }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.headerButton, { backgroundColor: kind === 'primary' ? c.accent : 'transparent', opacity: pressed ? 0.7 : 1 }]}>
      {icon}
      <Text style={{ color: kind === 'primary' ? '#fff' : c.accent, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Dismissible({ kind, text, onPress }: { kind?: 'warn' | 'error'; text: string; onPress(): void }) {
  const c = usePalette();
  return (
    <View style={{ gap: 4 }}>
      <Notice kind={kind}>{text}</Notice>
      <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-end' }}>
        <Text style={{ color: c.accent, fontSize: 14, fontWeight: '600' }}>Dismiss</Text>
      </Pressable>
    </View>
  );
}

/** A titled white card. */
export function Section({ title, action, onAction, children }: { title?: string; action?: string; onAction?(): void; children: ReactNode }) {
  const c = usePalette();
  return (
    <View style={{ gap: 6 }}>
      {(title || action) && (
        <View style={styles.sectionHead}>
          <Text accessibilityRole="header" style={{ flex: 1, color: c.muted, fontSize: 13, fontWeight: '600' }}>{title}</Text>
          {action && (
            <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={`${action} ${title ?? ''}`.trim()} hitSlop={14}>
              <Text style={{ color: c.accent, fontSize: 14, fontWeight: '600' }}>{action}</Text>
            </Pressable>
          )}
        </View>
      )}
      <View style={[styles.card, { backgroundColor: c.surface }]}>{children}</View>
    </View>
  );
}

export function Line({ first, onPress, label, disabled, children }: {
  first?: boolean; onPress?(): void; label?: string; disabled?: boolean; children: ReactNode;
}) {
  const c = usePalette();
  const style = [styles.line, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }];
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [...style, pressed && { backgroundColor: c.accentSoft }]}>{children}</Pressable>
  );
}

/** A row that is itself the switch: tapping the words works too. */
export function ToggleLine({ title, detail, on, onChange }: { title: string; detail?: string; on: boolean; onChange(v: boolean): void }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={title} accessibilityHint={detail}
      onPress={() => onChange(!on)} style={styles.line}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontSize: 16 }}>{title}</Text>
        {!!detail && <Text style={{ color: c.muted, fontSize: 14 }}>{detail}</Text>}
      </View>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants"><Switch value={on} /></View>
    </Pressable>
  );
}

export function Pill({ text, color }: { text: string; color: 'green' | 'gray' | 'red' | 'teal' }) {
  const c = usePalette();
  const dot = { green: '#34C759', gray: '#8E8E93', red: '#FF3B30', teal: '#30B0C7' }[color];
  return (
    <View style={[styles.pill, { borderColor: c.line }]}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} />
      <Text style={{ color: c.ink, fontSize: 12, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}

export function TierPill({ tier, children }: { tier: PositionPreferenceTier; children: string }) {
  return (
    <View style={{ backgroundColor: TIER_STYLE[tier].bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Text style={{ color: TIER_STYLE[tier].fg, fontSize: 12, fontWeight: '600' }}>{children}</Text>
    </View>
  );
}

/** One of a few choices. `look` colors the chosen one. */
export function Segmented<T extends string | undefined>({ label, value, options, onChange, look }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange(v: T): void; look?(v: T): { bg: string; fg: string } | undefined;
}) {
  const c = usePalette();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segments, { backgroundColor: c.line }]}>
      {options.map(([v, text]) => {
        const on = v === value;
        const tint = on ? look?.(v) : undefined;
        return (
          <Pressable key={text} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${label}: ${text}`} onPress={() => onChange(v)}
            style={[styles.segment, on && { backgroundColor: tint?.bg ?? c.surface }]}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: tint?.fg ?? (on ? c.ink : c.muted), fontSize: options.length > 4 ? 11.5 : 14, fontWeight: on ? '700' : '500' }}>{text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A full-screen form. Leaving with changes asks first. */
export function Form({ title, save, saveDisabled, dirty, onSave, onClose, children }: {
  title: string; save: string; saveDisabled?: boolean; dirty: boolean; onSave(): void; onClose(): void; children: ReactNode;
}) {
  const c = usePalette();
  const inset = useSafeAreaInsets();
  const leave = () => {
    if (!dirty) { onClose(); return; }
    Alert.alert('Discard changes?', "What you've entered hasn't been saved.", [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };
  return (
    <Modal animationType="slide" onRequestClose={leave} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
        <View style={[styles.formHead, { paddingTop: inset.top + 4, backgroundColor: c.surface, borderBottomColor: c.line }]}>
          <Pressable accessibilityRole="button" onPress={leave} style={styles.formButton}>
            <Text style={{ color: c.accent, fontSize: 16 }}>Cancel</Text>
          </Pressable>
          <Text numberOfLines={1} accessibilityRole="header" style={[styles.formTitle, { color: c.ink }]}>{title}</Text>
          <Pressable accessibilityRole="button" disabled={saveDisabled} accessibilityState={{ disabled: !!saveDisabled }} onPress={onSave} style={[styles.formButton, { alignItems: 'flex-end' }]}>
            <Text style={{ color: saveDisabled ? c.muted : c.accent, fontSize: 16, fontWeight: '700' }}>{save}</Text>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.formBody, { paddingBottom: inset.bottom + 32 }]}>{children}</ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Whether a change that isn't to the lineup can be made now; says so when not.
 * Ask before closing a form, so nothing typed is lost to a missing connection.
 */
export function useCanSave(): () => boolean {
  const { sync } = useTeam();
  return () => {
    if (!sync.behind) return true;
    Alert.alert("You're offline", 'Lineup changes are kept on this phone, but this one needs a connection. Try again once you have a signal.');
    return false;
  };
}

/** For a button that waits on something: true while it runs. */
export function useBusy(): [boolean, (work: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [busy, (work) => { setBusy(true); void work().finally(() => setBusy(false)); }];
}

export const proOnly = (what: string) =>
  Alert.alert(`${what} is part of Pro`, "Pro isn't sold in the Android app yet. If you already have it, make sure you're signed in to the same account.");

export const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700' },
  headerButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 22 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  card: { borderRadius: 12, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  segments: { flexDirection: 'row', borderRadius: 9, padding: 2 },
  segment: { flex: 1, minHeight: 40, borderRadius: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  formHead: { flexDirection: 'row', alignItems: 'center', paddingBottom: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  formButton: { minWidth: 84, minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  formTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700' },
  formBody: { padding: 16, gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  body: { padding: 12, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center', paddingBottom: 88 },
});
