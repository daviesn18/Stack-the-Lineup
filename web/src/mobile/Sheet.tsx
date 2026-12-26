// A panel that slides up from the bottom. Tapping outside or Android's back
// button closes it.

import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

export function Sheet({ title, subtitle, done = 'Cancel', onClose, children }: { title: string; subtitle?: string; /** The button's word, when leaving keeps what was done. */ done?: string; onClose(): void; children: ReactNode }) {
  const c = usePalette();
  const inset = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.panel, { backgroundColor: c.surface, paddingBottom: inset.bottom + 8 }]}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={[styles.title, { color: c.ink }]}>{title}</Text>
              {subtitle && <Text style={{ color: c.muted, fontSize: 14 }}>{subtitle}</Text>}
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" hitSlop={12} style={styles.done}>
              <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>{done}</Text>
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: { maxHeight: '80%', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  title: { fontSize: 20, fontWeight: '700' },
  done: { minHeight: 44, justifyContent: 'center' },
});
