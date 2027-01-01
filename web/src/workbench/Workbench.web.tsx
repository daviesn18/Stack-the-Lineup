// The web app from the game-prep handoff, for laptop browsers: a sidebar,
// Home, a game page prepared in four steps, Roster and Season stats. Plain DOM
// so hover, drag and drop, right-click and the keyboard work as on a desktop
// app. Android will get its own screens.

import { useEffect, useState } from 'react';

import { canEdit } from '@/data/sharing';
import { useTeam, type TeamData } from '@/data/teamStore';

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
import { JumpPalette, Sidebar } from './Shell';
import { useWorkbench, WorkbenchProvider } from './state';
import { C, CSS } from './theme';
import { useRefreshOnReturn } from './useRefreshOnReturn';

export function Workbench({ demo, demoTeams }: { demo?: boolean; demoTeams?: TeamData[] }) {
  return (
    <WorkbenchProvider>
      <ProProvider demo={demo}>
        <style>{CSS}</style>
        <Frame demo={demo} demoTeams={demoTeams} />
      </ProProvider>
    </WorkbenchProvider>
  );
}

function Frame({ demo, demoTeams }: { demo?: boolean; demoTeams?: TeamData[] }) {
  const w = useWorkbench();
  const { saveError, dismissSaveError, saving, notice, dismissNotice } = useTeam();
  const [jump, setJump] = useState(false);
  const inSettings = w.screen === 'settings';
  useKeyboard();
  useJumpKey(() => setJump(true));
  // Settings refreshes the team it shows by itself. The player panel and New
  // game work on their own copy of the data, so a refresh waits until they
  // close; so do a menu, a question and a drag.
  useRefreshOnReturn(inSettings || !!w.playerModal || !!w.newGameOpen || !!w.picker || !!w.menu || !!w.pendingOverride || !!w.dragging);
  return (
    // Below 1024px wide (not designed yet) the frame keeps its width and the page scrolls sideways. Settings fits any width.
    <div className="stl" style={{ position: 'fixed', inset: 0, overflow: 'auto', background: C.grouped }}>
      <div style={{ minWidth: inSettings ? 0 : 1024, height: '100%', minHeight: inSettings ? 0 : 600, display: 'flex' }}>
        {!inSettings && <Sidebar demo={demo} onJump={() => setJump(true)} />}
        <main style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {!inSettings && !canEdit(w.access) && (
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
            {inSettings && <SettingsScreen demo={demo} demoTeams={demoTeams} />}
          </div>
        </main>
      </div>
      <Overlays />
      {w.playerModal && <PlayerPanel key={w.playerModal.id} />}
      {w.newGameOpen && <NewGameDialog />}
      {jump && <JumpPalette onClose={() => setJump(false)} />}
      {w.pendingLeave && <LeaveDialog problems={w.pendingLeave} onAnswer={w.resolveLeave} />}
      <Intro forced={w.intro} onClosed={() => w.setIntro(null)} />
      {saving && <span aria-live="polite" style={{ position: 'fixed', right: 14, bottom: 10, fontSize: 12, color: C.label3 }}>Saving…</span>}
    </div>
  );
}

function useJumpKey(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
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
