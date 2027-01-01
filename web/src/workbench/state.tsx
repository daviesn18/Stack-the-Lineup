// Screen state for the web workbench (the design handoff's sidebar layout):
// which screen and view is showing, the open overlay (picker or right-click
// menu), drag and drop, the undo toast, and the lineup edits every screen
// shares. Team data and saving stay in teamStore; this only adds the UI layer.

import {
  createContext, useCallback, useContext, useMemo, useRef, useState, type DragEvent, type ReactNode,
} from 'react';

import { runAutoFill, scopeLabel, type AutoFillOutcome, type FillScope } from '@/core/autofillCoordinator';
import { activeFieldPositions, activePlayers, openPositions } from '@/core/fairPlay';
import { completeBattingOrder, displayPlayers, gridNames, moveBatter, place, unbench } from '@/core/lineupOps';
import { POSITION_NAMES, type FieldPosition, type Lineup, type LineupTemplate, type Player } from '@/core/model';
import { applyTemplate, overrideOf, type Override } from '@/core/templates';
import { signal, tally } from '@/data/analytics';
import { useTeam, type TeamData } from '@/data/teamStore';

import { fairPlayIssues, type FairPlayIssue } from './fairPlayIssues';

export type Screen = 'home' | 'game' | 'roster' | 'stats' | 'settings';
/** Game prep: 1 Attendance, 2 Batting order, 3 Defense, 4 Review. */
export type Step = 1 | 2 | 3 | 4;
export type DefView = 'field' | 'grid' | 'pitching';
export type SettingsSection = 'team' | 'fair' | 'pitch' | 'coaches' | 'backup';
/** A page in Settings: the account, adding a team, or one team's page. */
export type SettingsPlace = { page: 'account' } | { page: 'add' } | { page: 'team'; teamId: string; section: SettingsSection };
export type HistView = 'players' | 'games' | 'team';

export interface PickerState { inning: number; pos: FieldPosition; x: number; y: number }
export interface MenuState { pid: string; inning: number; x: number; y: number }
/** `revision`: the lineupRevision its `before` belongs to. */
export interface ToastState { id: number; text: string; before: Lineup | null; revision: number; /** Auto-Fill left spots open; its notes on Defense say why. */ explained?: boolean }
type DragSource = { pid: string; from: 'cell' | 'order' };
/** How a position was set, counted for analytics (see lineup.finalized). */
export type AssignVia = 'drag' | 'picker' | 'menu' | 'key';
/** Player editor: an existing player's id, or 'new'. */
export type PlayerModal = { id: string } | { id: 'new' } | null;

export interface Workbench extends TeamData {
  /** Active players in batting order. */
  active: Player[];
  byId: Map<string, Player>;
  /** The name the grid shows: first name, disambiguated when two players share it. */
  nameOf(p: Player): string;
  positions: FieldPosition[];
  issues: FairPlayIssue[];
  /** Who holds a field spot in an inning. */
  holder(inning: number, pos: FieldPosition): Player | undefined;
  posOf(pid: string, inning: number): FieldPosition | undefined;

  screen: Screen; go(screen: Screen): void;
  /** Settings opens at a page; a bare section means the open team's. */
  settingsPlace: SettingsPlace; openSettings(to: SettingsPlace | SettingsSection): void;
  /** Back from Settings to the screen it was opened over, as it was. */
  closeSettings(): void;
  step: Step; goStep(step: Step): void;
  defView: DefView; setDefView(v: DefView): void;
  histView: HistView; setHistView(v: HistView): void;
  /** The archived game open on Season stats › Games, or null for the list. */
  gameLogId: string | null; openGameLog(id: string | null): void;
  inning: number; setInning(i: number): void;
  /** Game › Defense › Field at `inning`. */
  showInning(inning: number): void;

  /** Optional Auto-Fill instructions (one per line). */
  prompt: string; setPrompt(p: string): void;
  /** Fills every open spot in every inning; toasts with Undo. */
  autoFill(): void;
  /** Auto-Fill for one inning, or innings 1 through N (the phone's choices). */
  fillScope(scope: FillScope): void;
  /** The last Auto-Fill's notes (couldn't fill, or instructions it skipped). */
  fillNotes: AutoFillOutcome | null; clearFillNotes(): void;

  picker: PickerState | null;
  openPicker(anchor: Element, inning: number, pos: FieldPosition): void;
  menu: MenuState | null;
  openMenu(e: { clientX: number; clientY: number; preventDefault(): void }, pid: string | undefined, inning: number): void;
  closeOverlays(): void;

  playerModal: PlayerModal;
  setPlayerModal(m: PlayerModal): void;
  /** The New game dialog (archive this game, set up the next). */
  /** 'archive' opens it with archiving this game already switched on. */
  newGameOpen: boolean | 'archive';
  /** Welcome or What's New reopened from the palette (they open themselves when due). */
  intro: 'welcome' | 'whatsNew' | null;
  setIntro(kind: 'welcome' | 'whatsNew' | null): void;
  setNewGameOpen(open: boolean | 'archive'): void;
  /** Settings reports what's half filled in and can't be saved yet, so leaving can ask first. */
  setSettingsProblems(problems: string[]): void;
  /** Runs `fn` now, or after the coach agrees to drop what Settings couldn't save. */
  leave(fn: () => void): void;
  /** What a waiting leave would drop, or null when none is waiting. */
  pendingLeave: string[] | null;
  resolveLeave(discard: boolean): void;

  /** Assign with swap (see lineupOps.place); closes overlays. */
  place(pid: string, inning: number, pos: FieldPosition | null, via: AssignVia): void;
  /** Quick Set: the same placement across several innings at once. */
  placeMany(pid: string, innings: number[], pos: FieldPosition | null, via: AssignVia): void;
  /** Takes whoever holds a field spot off it, in each of these innings. */
  clearSpot(pos: FieldPosition, innings: number[]): void;
  /** A grid edit that would change a cell the default template filled, waiting on "Continue?" (iOS). */
  pendingOverride: { message: string; run(): void } | null;
  resolveOverride(go: boolean): void;
  /** Rebuilds the open lineup from a saved template; toasts with Undo. */
  applyTemplate(template: LineupTemplate): void;
  /** Any lineup edit; with `toast`, shows it with Undo for `ms` (default 5s). */
  edit(fn: (l: Lineup) => Lineup, toast?: string, ms?: number): void;
  toast: ToastState | null;
  showToast(text: string, before?: Lineup | null, ms?: number): void;
  /** Restores the toast's lineup. Also on ⌘Z / Ctrl+Z while the toast is up. */
  undo(): void;

  // Drag and drop (HTML5).
  dropKey: string | null;
  dragging: DragSource | null;
  dragProps(pid: string | undefined, from: 'cell' | 'order'): Record<string, unknown>;
  dropProps(key: string, onDrop: (src: DragSource) => void, accept?: (src: DragSource) => boolean): Record<string, unknown>;
}

const Ctx = createContext<Workbench | null>(null);

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const { data, editLineup, lineupRevision } = useTeam();
  const { team, players, lineup, gameLogs } = data!;

  const [screen, setScreen] = useState<Screen>('home');
  const [settingsPlace, setSettingsPlace] = useState<SettingsPlace>({ page: 'team', teamId: team.id, section: 'team' });
  const [settingsOver, setSettingsOver] = useState<Screen>('home');
  const [step, setStep] = useState<Step>(1);
  const [defView, setDefView] = useState<DefView>('field');
  const [histView, setHistView] = useState<HistView>('team');
  const [gameLogId, setGameLogId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [fillNotes, setFillNotes] = useState<AutoFillOutcome | null>(null);
  const [inningRaw, setInningRaw] = useState(0);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [playerModal, setPlayerModal] = useState<PlayerModal>(null);
  const [newGameOpen, setNewGameOpen] = useState<boolean | 'archive'>(false);
  const [intro, setIntro] = useState<'welcome' | 'whatsNew' | null>(null);
  const [pendingOverride, setPendingOverride] = useState<{ message: string; run(): void } | null>(null);
  const { leave, setProblems, pendingLeave, resolveLeave } = useLeaveGuard();
  const [lastToast, setToast] = useState<ToastState | null>(null);
  // Undo would put back a lineup from before another device's change, so that change ends it.
  const toast = lastToast?.before && lastToast.revision !== lineupRevision ? { ...lastToast, before: null } : lastToast;
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState<DragSource | null>(null);
  const drag = useRef<DragSource | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inningCount = lineup.innings.length;
  // The game can get shorter on another device.
  const inning = Math.min(inningRaw, inningCount - 1);
  const setInning = useCallback((i: number) => setInningRaw(Math.max(0, Math.min(inningCount - 1, i))), [inningCount]);

  const derived = useMemo(() => {
    const byId = new Map(players.map((p) => [p.id, p]));
    const active = displayPlayers(lineup, players);
    const positions = activeFieldPositions(team.fairPlayConfig);
    const issues = fairPlayIssues({ lineup, players, config: team.fairPlayConfig, pitchingConfig: team.pitchingConfig, gameLogs });
    const holders = lineup.innings.map((inn) => {
      const m = new Map<FieldPosition, Player>();
      for (const [pid, pos] of Object.entries(inn.assignments)) {
        const p = byId.get(pid);
        if (p && !lineup.absentPlayerIDs.includes(pid)) m.set(pos, p);
      }
      return m;
    });
    return { byId, active, positions, issues, holders, names: gridNames(players) };
  }, [lineup, players, team, gameLogs]);

  const closeOverlays = useCallback(() => { setPicker(null); setMenu(null); }, []);

  const showToast = useCallback((text: string, before: Lineup | null = null, ms = 5000, explained = false) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, before, revision: lineupRevision, explained });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, [lineupRevision]);

  const edit = useCallback((fn: (l: Lineup) => Lineup, toastText?: string, ms?: number) => {
    const before = lineup;
    editLineup(fn);
    if (toastText) showToast(toastText, before, ms);
  }, [editLineup, lineup, showToast]);

  /** Runs a grid edit now, or after the coach agrees to override the default template. */
  const guarded = (moves: { pid: string; inning: number }[], pos: FieldPosition | null, run: () => void) => {
    const found = moves.map((m) => ({ ...m, over: overrideOf(lineup, data!.templates, m.pid, m.inning, pos) })).find((m) => m.over);
    if (!found) { run(); return; }
    closeOverlays(); setDropKey(null);
    setPendingOverride({ message: overrideMessage(found.over!, found.inning, found.pid, pos, derived.byId), run });
  };

  const openSettings = (to: SettingsPlace | SettingsSection) => {
    const next: SettingsPlace = typeof to === 'string' ? { page: 'team', teamId: team.id, section: to } : to;
    const open = () => {
      closeOverlays();
      if (screen !== 'settings') setSettingsOver(screen);
      setSettingsPlace(next);
      setScreen('settings');
    };
    // Between one team's pages the edits stay, so there's nothing to ask about.
    const same = next.page === 'team' && settingsPlace.page === 'team' && next.teamId === settingsPlace.teamId;
    if (same) open(); else leave(open);
  };

  const fillOpen = (scope: FillScope, done?: string) => {
    closeOverlays();
    // Innings with open spots put their bench back in play, so Auto-Fill can rebalance around an absence.
    const short = lineup.innings.map((_, i) => i).filter((i) => (scope.kind === 'inning' ? i === scope.inning : i <= scope.inning)
      && openPositions(lineup, i, players, team.fairPlayConfig).length > 0);
    const outcome = runAutoFill({
      scope, prompt,
      lineup: unbench(lineup, short), players, config: team.fairPlayConfig, pitchingConfig: team.pitchingConfig, gameLogs,
    });
    setFillNotes(outcome.incompleteMessage || outcome.noticeMessage ? outcome : null);
    if (outcome.promptUse) {
      // The web has no on-device model, so the source is always the deterministic parser.
      signal('autofill.nl_prompt_used', {
        source: 'deterministic', constraintCount: outcome.promptUse.constraintCount, patternRule: outcome.promptUse.benchPairing,
      });
    }
    signal('autofill.used', { mode: scope.kind === 'inning' ? 'inning' : 'range', filledCount: outcome.filledCount, unfilledCount: outcome.unfilledCount });
    if (outcome.filledCount === 0) {
      if (outcome.unfilledCount) showToast('No open spots could be filled', null, 10_000, true);
      else showToast(`Nothing to fill: every position is covered in ${scopeLabel(scope)}`);
      return;
    }
    // 10s, as on iOS: a whole-game fill is the edit most worth a second look.
    const did = done ?? outcome.undoMessage;
    editLineup(() => outcome.lineup);
    showToast(outcome.openSummary ? `${did}. ${outcome.openSummary}` : did, lineup, 10_000, !!outcome.openSummary);
  };

  const wb: Workbench = {
    ...data!,
    ...derived,
    nameOf: (p) => derived.names.get(p.id) ?? p.firstName,
    holder: (i, pos) => derived.holders[i]?.get(pos),
    posOf: (pid, i) => lineup.innings[i]?.assignments[pid],

    screen,
    go: (s) => {
      if (s === 'settings') openSettings('team');
      else leave(() => { closeOverlays(); setGameLogId(null); setScreen(s); });
    },
    settingsPlace, openSettings,
    closeSettings: () => leave(() => { closeOverlays(); setScreen(settingsOver); }),
    step, goStep: (n) => leave(() => { closeOverlays(); setScreen('game'); setStep(n); }),
    defView, setDefView: (v) => { closeOverlays(); setDefView(v); },
    histView, setHistView, gameLogId, openGameLog: setGameLogId, inning, setInning,
    showInning: (i) => leave(() => { closeOverlays(); setScreen('game'); setStep(3); setDefView('field'); setInning(i); }),

    prompt, setPrompt,
    autoFill: () => fillOpen({ kind: 'through', inning: lineup.innings.length - 1 },
      `Filled ${lineup.innings.length} innings for ${activePlayers(lineup, players).length} players`),
    fillScope: (scope) => fillOpen(scope),
    fillNotes, clearFillNotes: () => setFillNotes(null),

    picker,
    openPicker: (anchor, i, pos) => {
      const r = anchor.getBoundingClientRect();
      const W = window.innerWidth;
      const H = window.innerHeight;
      let x = r.left + r.width / 2 - 160;
      let y = r.bottom + 6;
      if (y + 510 > H) y = Math.max(8, r.top - 516);
      x = Math.max(8, Math.min(x, W - 328));
      setMenu(null);
      setPicker({ inning: i, pos, x, y });
    },
    menu,
    openMenu: (e, pid, i) => {
      e.preventDefault();
      if (!pid) return;
      setPicker(null);
      setMenu({ pid, inning: i, x: Math.max(8, Math.min(e.clientX, window.innerWidth - 274)), y: Math.max(8, Math.min(e.clientY, window.innerHeight - 340)) });
    },
    closeOverlays,

    playerModal, setPlayerModal,
    newGameOpen, setNewGameOpen: (open) => { closeOverlays(); setNewGameOpen(open); },
    intro, setIntro: (kind) => { closeOverlays(); setIntro(kind); },
    setSettingsProblems: setProblems,
    leave, pendingLeave, resolveLeave,

    place: (pid, i, pos, via) => guarded([{ pid, inning: i }], pos, () => {
      closeOverlays(); setDropKey(null); tally(`assign.${via}`); editLineup((l) => place(l, pid, i, pos));
    }),
    placeMany: (pid, innings, pos, via) => guarded(innings.map((inning) => ({ pid, inning })), pos, () => {
      closeOverlays(); setDropKey(null); tally(`assign.${via}`);
      if (innings.length > 1) signal('quickset.applied', { inningCount: innings.length });
      editLineup((l) => innings.reduce((acc, i) => place(acc, pid, i, pos), l));
    }),
    clearSpot: (pos, innings) => {
      const held = innings.flatMap((inning) => { const p = derived.holders[inning]?.get(pos); return p ? [{ pid: p.id, inning }] : []; });
      guarded(held, null, () => { closeOverlays(); editLineup((l) => held.reduce((acc, m) => place(acc, m.pid, m.inning, null), l)); });
    },
    pendingOverride,
    resolveOverride: (go) => {
      const run = pendingOverride?.run;
      setPendingOverride(null);
      if (go && run) run();
    },
    applyTemplate: (t) => {
      closeOverlays();
      const isDefault = t.id === data!.defaultTemplateId;
      // A player added since the template was saved still needs a place in the order.
      edit((l) => completeBattingOrder(applyTemplate(l, t, players, team.gameInningCount, data!.defaultTemplateId), players),
        `Applied “${t.name}”`, 10_000);
      // No template name: coaches name templates after players, and signals carry no names.
      signal('template.applied', { isDefault, lockCount: t.positionLocks.length });
    },
    edit,
    toast, showToast,
    undo: () => {
      if (toast?.before) { const b = toast.before; editLineup(() => b); }
      // The notes describe a fill that's no longer on screen.
      setFillNotes(null);
      setToast(null);
    },

    dropKey,
    dragging,
    dragProps: (pid, from) => (pid ? {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        drag.current = { pid, from };
        setDragging(drag.current);
        closeOverlays();
        try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', pid); } catch { /* old browsers */ }
      },
      onDragEnd: () => { drag.current = null; setDragging(null); setDropKey(null); },
    } : { draggable: false }),
    dropProps: (key, onDrop, accept = () => true) => ({
      onDragOver: (e: DragEvent) => {
        if (!drag.current || !accept(drag.current)) return;
        e.preventDefault();
        if (dropKey !== key) setDropKey(key);
      },
      onDragLeave: () => { if (dropKey === key) setDropKey(null); },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        const src = drag.current;
        drag.current = null;
        setDragging(null);
        setDropKey(null);
        if (src && accept(src)) onDrop(src);
      },
    }),
  };
  return <Ctx.Provider value={wb}>{children}</Ctx.Provider>;
}

/** Settings saves as the coach goes; only something half filled in makes leaving it ask first. */
export function useLeaveGuard() {
  const problems = useRef<string[]>([]);
  const [waiting, setWaiting] = useState<{ run(): void; problems: string[] } | null>(null);
  const setProblems = useCallback((p: string[]) => { problems.current = p; }, []);
  return {
    setProblems,
    leave: (run: () => void) => {
      if (problems.current.length) setWaiting({ run, problems: problems.current });
      else run();
    },
    pendingLeave: waiting?.problems ?? null,
    resolveLeave: (discard: boolean) => {
      setWaiting(null);
      if (discard && waiting) { problems.current = []; waiting.run(); }
    },
  };
}

export function useWorkbench(): Workbench {
  const w = useContext(Ctx);
  if (!w) throw new Error('useWorkbench outside WorkbenchProvider');
  return w;
}

/** Drop a batting-order row onto another: move it to that row's slot. */
export const reorderTo = (lineup: Lineup, active: Player[], pid: string, targetId: string): Lineup => {
  if (pid === targetId) return lineup;
  const to = active.findIndex((p) => p.id === targetId);
  // Until a batting order is saved, the roster order stands in for it.
  return to < 0 ? lineup : moveBatter({ ...lineup, battingOrder: active.map((p) => p.id) }, pid, to);
};

/** iOS DefensiveGridView's defaultOverrideMessage, in the web's words for a cleared spot. */
function overrideMessage(o: Override, inning: number, pid: string, to: FieldPosition | null, byId: Map<string, Player>): string {
  const name = (id: string) => byId.get(id)?.firstName ?? 'This player';
  const n = inning + 1;
  if (o.kind === 'moving') {
    const where = to ? `Moving them to ${POSITION_NAMES[to]}` : 'Taking them out of that spot';
    return `“${o.templateName}” has ${name(o.pid)} at ${POSITION_NAMES[o.from]} for inning ${n}. ${where} overrides your default template for this game. Continue?`;
  }
  return `“${o.templateName}” has ${name(o.occupant)} at ${to ? POSITION_NAMES[to] : 'that spot'} for inning ${n}. Putting ${name(pid)} there overrides your default template for this game. Continue?`;
}
