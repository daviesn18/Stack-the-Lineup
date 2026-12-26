// The web app from the game-prep handoff, for laptop browsers: a sidebar,
// Home, a game page prepared in four steps, Roster and Season stats. Plain DOM
// so hover, drag and drop, right-click and the keyboard work as on a desktop
// app. Android will get its own screens.

import { useEffect, useRef, useState } from 'react';

import { canEdit } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';

import { AccountDialog } from './AccountDialog';
import { GameScreen } from './GameScreen';
import { HistoryScreen } from './HistoryScreen';
import { HomeScreen } from './HomeScreen';
import { NewGameDialog } from './NewGameDialog';
import { Intro } from './IntroDialog';
import { Icon } from './Icon';
import { Overlays } from './Overlays';
import { ProProvider } from './pro';
import { PlayerPanel, RosterScreen } from './RosterScreen';
import { LeaveDialog, SettingsScreen } from './SettingsScreen';
import { Sidebar } from './Shell';
import { useWorkbench, WorkbenchProvider } from './state';
import { C, CSS } from './theme';

export function Workbench({ demo }: { demo?: boolean }) {
  return (
    <WorkbenchProvider>
      <ProProvider demo={demo}>
        <style>{CSS}</style>
        <Frame demo={demo} />
      </ProProvider>
    </WorkbenchProvider>
  );
}

function Frame({ demo }: { demo?: boolean }) {
  const w = useWorkbench();
  const { saveError, dismissSaveError, saving, notice, dismissNotice } = useTeam();
  const [accountOpen, setAccountOpen] = useState(false);
  useKeyboard();
  useRefreshOnReturn();
  return (
    // Below 1024px wide (not designed yet) the frame keeps its width and the page scrolls sideways.
    <div className="stl" style={{ position: 'fixed', inset: 0, overflow: 'auto', background: C.grouped }}>
      <div style={{ minWidth: 1024, height: '100%', minHeight: 600, display: 'flex' }}>
        <Sidebar demo={demo} onAccount={() => setAccountOpen(true)} />
        <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {!canEdit(w.access) && (
            <div role="status" style={{ background: C.gray6, color: C.label, fontSize: 14, padding: '8px 20px', display: 'flex', gap: 8, alignItems: 'center', borderBottom: C.hair }}>
              <Icon name="eye" size={15} color={C.label2} />
              <span>You have view-only access</span>
            </div>
          )}
          {saveError && (
            <div role="alert" style={{ background: 'rgba(255,59,48,0.09)', color: C.red, fontSize: 14, padding: '8px 20px', display: 'flex', gap: 12, borderBottom: C.hair }}>
              <span style={{ flex: 1 }}>{saveError}</span>
              <button className="h-link" onClick={dismissSaveError} style={{ color: C.blue }}>Dismiss</button>
            </div>
          )}
          {notice && (
            <div role="status" style={{ background: 'rgba(0,122,255,0.08)', color: C.label, fontSize: 14, padding: '8px 20px', display: 'flex', gap: 12, borderBottom: C.hair }}>
              <span style={{ flex: 1 }}>{notice}</span>
              <button className="h-link" onClick={dismissNotice} style={{ color: C.blue }}>Dismiss</button>
            </div>
          )}
          <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
            {w.screen === 'home' && <HomeScreen />}
            {w.screen === 'game' && <GameScreen />}
            {w.screen === 'roster' && <RosterScreen />}
            {w.screen === 'stats' && <HistoryScreen />}
            {w.screen === 'settings' && <SettingsScreen />}
          </div>
        </main>
      </div>
      <Overlays />
      {w.playerModal && <PlayerPanel key={w.playerModal.id} />}
      {w.newGameOpen && <NewGameDialog />}
      {w.pendingLeave && <LeaveDialog />}
      {accountOpen && <AccountDialog onClose={() => setAccountOpen(false)} />}
      <Intro forced={w.intro} onClosed={() => w.setIntro(null)} />
      {saving && <span aria-live="polite" style={{ position: 'fixed', right: 14, bottom: 10, fontSize: 12, color: C.label3 }}>Saving…</span>}
    </div>
  );
}

/**
 * Shows changes made on other devices when the coach comes back to this tab.
 * Settings, the player panel and New game work on their own copy of the data,
 * so a refresh waits until they close; so do a menu, a question and a drag.
 */
function useRefreshOnReturn() {
  const w = useWorkbench();
  const { refresh } = useTeam();
  const due = useRef(false);
  const busy = w.screen === 'settings' || !!w.playerModal || w.newGameOpen || !!w.picker || !!w.menu || !!w.pendingOverride || !!w.dragging;
  useEffect(() => {
    const run = () => {
      if (!due.current || busy || document.visibilityState !== 'visible') return;
      due.current = false;
      void refresh();
    };
    const back = () => { due.current = true; run(); };
    run();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [busy, refresh]);
}

/** Esc closes overlays; ⌘Z/Ctrl+Z undoes while the undo toast is up; on the Field view, 1-9 and the arrows switch innings; B benches and A marks absent this inning from the menu. */
function useKeyboard() {
  const w = useWorkbench();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === 'Escape') { w.closeOverlays(); return; }
      if (!typing && w.toast?.before && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); w.undo(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || w.playerModal || w.newGameOpen || w.pendingLeave) return;
      if (w.menu && e.key.toLowerCase() === 'b') { e.preventDefault(); w.place(w.menu.pid, w.menu.inning, 'Bench', 'key'); return; }
      if (w.menu && e.key.toLowerCase() === 'a') { e.preventDefault(); w.place(w.menu.pid, w.menu.inning, 'ABS', 'key'); return; }
      if (w.screen === 'game' && w.step === 3 && w.defView === 'field' && !w.picker && !w.menu) {
        if (/^[1-9]$/.test(e.key) && Number(e.key) <= w.lineup.innings.length) w.setInning(Number(e.key) - 1);
        else if (e.key === 'ArrowRight') { e.preventDefault(); w.setInning(w.inning + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); w.setInning(w.inning - 1); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}
