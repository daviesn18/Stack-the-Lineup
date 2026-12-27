// Android: a team's screens, with tabs along the bottom. Holds what every tab
// shares: saving status, notices, the undo message, and the questions that
// can come up at any time (a clash with another coach, or with the template).

import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { askForPush } from '@/data/push';
import { canEdit, isOwner, isShared } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { useWorkbench } from '@/workbench/state';
import { C } from '@/workbench/theme';

import { plainError } from './connection';
import { DefenseScreen } from './DefenseScreen';
import { LineupScreen } from './LineupScreen';
import { Dismissible } from './parts';
import { useMobileGate } from './pro';
import { RosterScreen } from './RosterScreen';
import { useAutoSync } from './ScheduleForm';
import { FOOTER_H, ScreenContext, TAB_SPACE, TabBar, type Tab } from './Screen';
import { GameLogScreen, SeasonScreen } from './SeasonScreen';

export function TeamScreens({ demo }: { demo?: boolean }) {
  const w = useWorkbench();
  const c = usePalette();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const { saveError, dismissSaveError, saving, notice, dismissNotice, sync, settleConflict } = useTeam();
  const gateOf = useMobileGate(demo);
  const editable = canEdit(w.access);
  // The web's screens, as the iPhone's tabs. A team opens on its lineup.
  const tab: Tab = w.screen === 'roster' ? 'players' : w.screen === 'stats' ? 'history' : w.screen === 'game' && w.step === 3 ? 'positions' : 'lineup';
  const log = tab === 'history' && gateOf('game_history') === 'open' ? w.gameLogs.find((g) => g.id === w.gameLogId) : undefined;
  // Back: out of an archived game or the summary table, then to the lineup, then to the team list.
  const { go, goStep, openGameLog, setDefView } = w;
  const inGrid = tab === 'positions' && w.defView === 'grid';
  const inLog = !!log;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (inLog) openGameLog(null);
      else if (inGrid) setDefView('field');
      else if (tab !== 'lineup') goStep(2);
      else return false;
      return true;
    });
    return () => sub.remove();
  }, [inLog, inGrid, tab, goStep, openGameLog, setDefView]);
  const shared = !demo && (!isOwner(w.access) || isShared(w.access));
  useEffect(() => { if (shared) void askForPush(); }, [shared]);
  const syncing = useAutoSync(editable);
  useOverridePrompt();
  useConflictPrompt(sync.conflicts, settleConflict);

  const status = sync.offline ? (sync.unsaved ? 'Offline · saved on this phone' : 'Offline') : saving ? 'Saving…' : null;
  const back = log ? { label: 'History', go: () => openGameLog(null) }
    : { label: 'All teams', go: () => (router.canGoBack() ? router.back() : router.replace('/')) };
  const notices = (!editable || saveError || notice) ? (
    <View style={{ gap: 10 }}>
      {!editable && <Notice>You have view-only access</Notice>}
      {saveError && <Dismissible kind="error" text={saveErrorText(saveError)} onPress={dismissSaveError} />}
      {notice && <Dismissible text={notice} onPress={dismissNotice} />}
    </View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <ScreenContext.Provider value={{ back, status, notices }}>
        {tab === 'players' && <RosterScreen editable={editable} gateOf={gateOf} />}
        {tab === 'lineup' && <LineupScreen editable={editable} syncing={syncing} gateOf={gateOf} />}
        {tab === 'positions' && <DefenseScreen editable={editable} gateOf={gateOf} />}
        {tab === 'history' && (log ? <GameLogScreen key={log.id} log={log} editable={editable} gateOf={gateOf} /> : <SeasonScreen gateOf={gateOf} />)}
      </ScreenContext.Provider>
      <TabBar tab={tab} onTab={(t) => (t === 'players' ? go('roster') : t === 'history' ? go('stats') : goStep(t === 'positions' ? 3 : 2))} />
      {/* Never “Saved” beside the notice that it wasn't. */}
      {w.toast && (w.toast.before || !saveError) && (
        <View accessibilityLiveRegion="polite" style={[styles.toast, { bottom: inset.bottom + TAB_SPACE + (tab === 'lineup' && w.players.length > 0 ? FOOTER_H : 0) }]}>
          <Text style={styles.toastText}>{w.toast.text}</Text>
          {w.toast.before && (
            <Pressable onPress={w.undo} accessibilityRole="button" hitSlop={12}><Text style={styles.undo}>Undo</Text></Pressable>
          )}
        </View>
      )}
    </View>
  );
}

/** The store's message, but a lost connection in plain words. */
function saveErrorText(message: string) {
  return plainError(message) === message ? message : "Your last change wasn't saved because the connection dropped. Make it again once you're back online.";
}

/** Another coach changed the same things while this phone was offline: only a coach can say which to keep. */
function useConflictPrompt(conflicts: string[] | null, settle: (keep: 'mine' | 'theirs') => void) {
  const what = conflicts?.join(', ');
  useEffect(() => {
    if (!what) return;
    Alert.alert('This lineup changed while you were offline', `Someone else also changed ${what}. Keep the changes you made on this phone, or use theirs?`, [
      { text: 'Use theirs', onPress: () => settle('theirs') },
      { text: 'Keep mine', onPress: () => settle('mine') },
    ], { cancelable: false });
    // Once per conflict: settle is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [what]);
}

/** Asks before a change that goes against the team's default template. */
function useOverridePrompt() {
  const { pendingOverride, resolveOverride } = useWorkbench();
  const message = pendingOverride?.message;
  useEffect(() => {
    if (!message) return;
    Alert.alert('Change the template?', message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolveOverride(false) },
      { text: 'Continue', onPress: () => resolveOverride(true) },
    ], { cancelable: true, onDismiss: () => resolveOverride(false) });
    // Once per prompt: resolveOverride is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, borderRadius: 26, paddingHorizontal: 22, paddingVertical: 10, backgroundColor: '#2C2C2E', elevation: 10 },
  toastText: { flex: 1, color: '#fff', fontSize: 15 },
  undo: { color: C.yellow, fontSize: 15, fontWeight: '700' },
});
