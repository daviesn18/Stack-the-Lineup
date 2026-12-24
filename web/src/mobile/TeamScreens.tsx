// Android: a team's screens, with tabs along the bottom. Holds what every tab
// shares: saving status, notices, the undo message, and the questions that
// can come up at any time (a clash with another coach, or with the template).

import { useRouter } from 'expo-router';
import { CalendarDays, ChartColumn, Download, ListOrdered, Lock, Plus, UserPlus, Users, Zap } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canEdit, ownerDisplayName } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';
import { Notice, usePalette } from '@/ui/kit';
import { gameTitle, gameWhen } from '@/workbench/gameStatus';
import { useWorkbench, type Screen } from '@/workbench/state';
import { C } from '@/workbench/theme';

import { BattingOrder } from './BattingOrder';
import { plainError } from './connection';
import { DefenseScreen } from './DefenseScreen';
import { NewGameForm } from './GameForms';
import { Dismissible, Header, HeaderButton, proOnly, Segmented } from './parts';
import { useMobileGate } from './pro';
import { RosterScreen, type RosterOpen } from './RosterScreen';
import { ScheduleScreen } from './ScheduleScreen';
import { GameLogScreen, SeasonScreen } from './SeasonScreen';

const TABS: { screen: Screen; label: string; Icon: typeof Users }[] = [
  { screen: 'home', label: 'Games', Icon: CalendarDays },
  { screen: 'game', label: 'Lineup', Icon: ListOrdered },
  { screen: 'roster', label: 'Roster', Icon: Users },
  { screen: 'stats', label: 'Season', Icon: ChartColumn },
];

export function TeamScreens({ demo }: { demo?: boolean }) {
  const w = useWorkbench();
  const c = usePalette();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const { saveError, dismissSaveError, saving, notice, dismissNotice, sync, settleConflict } = useTeam();
  const gateOf = useMobileGate(demo);
  const [rosterOpen, setRosterOpen] = useState<RosterOpen>(null);
  const editable = canEdit(w.access);
  const tab = w.screen === 'settings' ? 'home' : w.screen;   // team settings aren't on Android yet
  const [newGame, setNewGame] = useState(false);
  const log = tab === 'stats' && gateOf('game_history') === 'open' ? w.gameLogs.find((g) => g.id === w.gameLogId) : undefined;
  // Back: out of an archived game, then to Games, then to the team list.
  const { go, openGameLog } = w;
  const inLog = !!log;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (inLog) openGameLog(null);
      else if (tab !== 'home') go('home');
      else return false;
      return true;
    });
    return () => sub.remove();
  }, [inLog, tab, go, openGameLog]);
  const defense = w.step === 3;
  useOverridePrompt();
  useConflictPrompt(sync.conflicts, settleConflict);

  const status = sync.offline ? (sync.unsaved ? 'Offline · saved on this phone' : 'Offline') : saving ? 'Saving…' : null;
  const fill = gateOf('autofill');

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <Header title={log ? (log.opponent ? `vs ${log.opponent}` : 'Game') : w.team.name || 'Untitled team'}
        subtitle={status ?? (log ? gameWhen(log.gameDate) : `${gameTitle(w.lineup)} · ${gameWhen(w.lineup.gameDate)}`)}
        backLabel={log ? 'Season' : 'All teams'} onBack={() => (log ? openGameLog(null) : router.canGoBack() ? router.back() : router.replace('/'))}
        right={!editable ? undefined : tab === 'home' ? (
          <HeaderButton label="New game" icon={<Plus size={18} color="#fff" />} onPress={() => setNewGame(true)} />
        ) : tab === 'roster' ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Import players" onPress={() => setRosterOpen('import')} style={styles.icon}>
              <Download size={22} color={c.accent} />
            </Pressable>
            <HeaderButton label="Add" icon={<UserPlus size={17} color="#fff" />} onPress={() => setRosterOpen('new')} />
          </>
        ) : tab === 'game' && defense && fill !== 'pending' ? (
          <HeaderButton label="Auto-Fill" icon={fill === 'open' ? <Zap size={16} color="#fff" fill="#fff" /> : <Lock size={15} color="#fff" />}
            onPress={() => (fill === 'open' ? w.autoFill() : proOnly('Auto-Fill'))} />
        ) : undefined} />

      {tab === 'game' && (
        <View style={[styles.steps, { backgroundColor: c.surface }]}>
          <Segmented label="Lineup" value={defense ? 'defense' : 'order'} options={[['order', 'Batting order'], ['defense', 'Defense']]}
            onChange={(v) => w.goStep(v === 'defense' ? 3 : 2)} />
        </View>
      )}

      {(!editable || saveError || notice) && (
        <View style={styles.notices}>
          {!editable && <Notice>View only. {ownerDisplayName(w.access)} shared this team with you to see, not change.</Notice>}
          {saveError && <Dismissible kind="error" text={saveErrorText(saveError)} onPress={dismissSaveError} />}
          {notice && <Dismissible text={notice} onPress={dismissNotice} />}
        </View>
      )}

      <View style={{ flex: 1 }}>
        {tab === 'home' && <ScheduleScreen editable={editable} />}
        {tab === 'stats' && (log ? <GameLogScreen key={log.id} log={log} editable={editable} gateOf={gateOf} /> : <SeasonScreen gateOf={gateOf} />)}
        {tab === 'roster' && <RosterScreen editable={editable} gateOf={gateOf} open={rosterOpen} setOpen={setRosterOpen} />}
        {tab === 'game' && (w.players.length === 0
          ? <View style={{ padding: 12 }}><Notice>This team has no players yet. Add them on the Roster tab.</Notice></View>
          : defense ? <DefenseScreen editable={editable} gateOf={gateOf} /> : <BattingOrder editable={editable} />)}
        {w.toast && (
          <View accessibilityLiveRegion="polite" style={styles.toast}>
            <Text style={styles.toastText}>{w.toast.text}</Text>
            {w.toast.before && (
              <Pressable onPress={w.undo} accessibilityRole="button" hitSlop={12}><Text style={styles.undo}>Undo</Text></Pressable>
            )}
          </View>
        )}
      </View>

      {newGame && <NewGameForm gateOf={gateOf} onClose={() => setNewGame(false)} onStarted={() => { setNewGame(false); w.goStep(2); }} />}

      <View accessibilityRole="tablist" style={[styles.tabs, { paddingBottom: inset.bottom, backgroundColor: c.surface, borderTopColor: c.line }]}>
        {TABS.map(({ screen, label, Icon }) => {
          const on = tab === screen;
          return (
            <Pressable key={screen} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => w.go(screen)} style={styles.tab}>
              <Icon size={23} color={on ? c.accent : c.muted} />
              <Text maxFontSizeMultiplier={1.2} style={{ color: on ? c.accent : c.muted, fontSize: 12, fontWeight: on ? '700' : '500' }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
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
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  steps: { paddingHorizontal: 12, paddingVertical: 8 },
  notices: { paddingHorizontal: 12, paddingTop: 12, gap: 10, width: '100%', maxWidth: 560, alignSelf: 'center' },
  tabs: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
  toast: { position: 'absolute', bottom: 12, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#2C2C2E' },
  toastText: { flex: 1, color: '#fff', fontSize: 15 },
  undo: { color: C.yellow, fontSize: 15, fontWeight: '700' },
});
