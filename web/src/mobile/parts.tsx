// Pieces the Android team screens share: sections and rows, a
// segmented choice, and the full-screen form.

import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PositionPreferenceTier } from '@/core/model';
import { PRO_ON_WEBSITE } from '@/data/billing';
import { playAvailable } from '@/data/playBilling';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { PAYWALL_GROUPS, type ProFeature } from '@/workbench/proGate';
import { C, TIER_STYLE } from '@/workbench/theme';

import { setPaywall } from './paywallStore';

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

/** A paragraph on a form. */
export function Body({ children }: { children: ReactNode }) {
  const c = usePalette();
  return <Text style={{ color: c.ink, fontSize: 16, lineHeight: 23, paddingHorizontal: 4 }}>{children}</Text>;
}

/** A titled white card. */
export function Section({ title, note, action, onAction, children }: { title?: string; note?: ReactNode; action?: string; onAction?(): void; children: ReactNode }) {
  const c = usePalette();
  return (
    <View style={{ gap: 9 }}>
      {(title || action) && (
        <View style={styles.sectionHead}>
          <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 }}>{title}</Text>
          {note}
          <View style={{ flex: 1 }} />
          {action && (
            <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={`${action} ${title ?? ''}`.trim()} hitSlop={14}>
              <Text style={{ color: c.accent, fontSize: 15, fontWeight: '500' }}>{action}</Text>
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

/** The iPhone's switch. Only the picture: the row or button around it is what's pressed and read out. */
export function Toggle({ on }: { on: boolean }) {
  const c = usePalette();
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[styles.toggle, { backgroundColor: on ? C.green : c.line, alignItems: on ? 'flex-end' : 'flex-start' }]}>
      <View style={styles.knob} />
    </View>
  );
}

/** A row that is itself the switch: tapping the words works too. */
export function ToggleLine({ title, detail, on, disabled, onChange }: { title: string; detail?: string; on: boolean; disabled?: boolean; onChange(v: boolean): void }) {
  const c = usePalette();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on, disabled: !!disabled }} accessibilityLabel={title} accessibilityHint={detail}
      disabled={disabled} onPress={() => onChange(!on)} style={[styles.line, disabled && { opacity: 0.45 }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontSize: 16 }}>{title}</Text>
        {!!detail && <Text style={{ color: c.muted, fontSize: 14 }}>{detail}</Text>}
      </View>
      <Toggle on={on} />
    </Pressable>
  );
}

export function Pill({ text, color }: { text: string; color: 'green' | 'gray' | 'red' | 'teal' | 'orange' }) {
  const c = usePalette();
  const dot = { green: '#34C759', gray: '#8E8E93', red: '#FF3B30', teal: '#30B0C7', orange: '#FF9500' }[color];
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
export function Segmented<T extends string | undefined>({ label, value, options, disabled, onChange, look }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; disabled?: boolean; onChange(v: T): void; look?(v: T): { bg: string; fg: string } | undefined;
}) {
  const c = usePalette();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segments, { backgroundColor: c.line }, disabled && { opacity: 0.45 }]}>
      {options.map(([v, text]) => {
        const on = v === value;
        const tint = on ? look?.(v) : undefined;
        return (
          <Pressable key={text} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !!disabled }} accessibilityLabel={`${label}: ${text}`} disabled={disabled} onPress={() => onChange(v)}
            style={[styles.segment, on && { backgroundColor: tint?.bg ?? c.surface }]}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: tint?.fg ?? (on ? c.ink : c.muted), fontSize: options.length > 4 && options.some(([, t]) => t.length > 3) ? 11.5 : 14, fontWeight: on ? '700' : '500' }}>{text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A full-screen form. Leaving with changes asks first. Without `save` it's just a page to close. */
export function Form({ title, save, saveDisabled, dirty, onSave, onClose, children }: {
  title: string; save?: string; saveDisabled?: boolean; dirty: boolean; onSave?(): void; onClose(): void; children: ReactNode;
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
            <Text style={{ color: c.accent, fontSize: 16 }}>{save ? 'Cancel' : 'Close'}</Text>
          </Pressable>
          <Text numberOfLines={1} accessibilityRole="header" style={[styles.formTitle, { color: c.ink }]}>{title}</Text>
          {save ? <Pressable accessibilityRole="button" disabled={saveDisabled} accessibilityState={{ disabled: !!saveDisabled }} onPress={onSave} style={[styles.formButton, { alignItems: 'flex-end' }]}>
            <Text style={{ color: saveDisabled ? c.muted : c.accent, fontSize: 16, fontWeight: '700' }}>{save}</Text>
          </Pressable> : <View style={styles.formButton} />}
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

/** Opens the paywall for a Pro feature. A build that doesn't sell Pro says where to get it. */
export function proOnly(feature: ProFeature): void {
  if (playAvailable) { setPaywall(feature); return; }
  const title = PAYWALL_GROUPS.flatMap((g) => g.features).find((f) => f.id === feature)?.title;
  Alert.alert(title ? `${title} is part of Pro` : 'Stack the Lineup Pro', PRO_ON_WEBSITE);
}

/** A way into the paywall from a place that says something is part of Pro. */
export function SeePro({ feature }: { feature: ProFeature }) {
  const c = usePalette();
  if (!playAvailable) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => proOnly(feature)} hitSlop={10} style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
      <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>See what&apos;s in Pro</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 },
  card: { borderRadius: 22, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 18, paddingVertical: 9 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  segments: { flexDirection: 'row', borderRadius: 20, padding: 3 },
  segment: { flex: 1, minHeight: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  formHead: { flexDirection: 'row', alignItems: 'center', paddingBottom: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  formButton: { minWidth: 84, minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  formTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700' },
  formBody: { padding: 16, gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  toggle: { width: 58, height: 30, borderRadius: 15, padding: 2, justifyContent: 'center' },
  knob: { width: 35, height: 26, borderRadius: 13, backgroundColor: '#fff' },
});
