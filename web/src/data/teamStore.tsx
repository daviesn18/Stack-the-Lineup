// One team, loaded from Supabase, with edits applied to the screen at once and
// saved in the background, strictly in order (a queue), so quick grid edits
// can't land out of sequence. If a save fails the team is reloaded from the
// database and the error is shown: the screen never pretends a failed save
// worked. The Android app instead keeps lineup changes on the phone until they
// can be sent (lineupSync).

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { readCalendarFile } from '../core/calendarFile';
import { activeFieldPositions } from '../core/fairPlay';
import {
  addToBattingOrder, benchUnplaced, changedCells, completeBattingOrder, dropPositions, removeAllPlayers, removePlayer, resizeInnings,
} from '../core/lineupOps';
import {
  defaultFairPlayConfig, defaultPitchingConfig, effectiveGameDate, type FairPlayConfig, type FieldPosition, type GameLog, type Lineup,
  type LineupTemplate, type PitchingConfig, type Player, type ScheduledGame,
} from '../core/model';
import { archivedMessage, resolveOpenLineup } from '../core/openGame';
import { planOpenGame, type SavedGameLineup } from '../core/schedule';
import { addGameLog, gameLogFrom, nextGameLineup, type ArchiveInput } from '../core/newGame';
import { defaultTemplate, withDefaultTemplate } from '../core/templates';
import { signal, takeTallies, teamOpened } from './analytics';
import { useAuth } from './auth';
import { hasUnsaved, LineupSync, type SyncStatus } from './lineupSync';
import { copiedTeams, readTeam, writeTeam } from './phoneCopy';
import { RequestError } from './requestError';
import { readOpenLineup, rememberOpenLineup } from './openLineup';
import { refreshInLine, sameData } from './refresh';
import { canChangeSettings, canEdit, ownerDisplayName, resolveAccess, type MemberRow, type TeamAccess } from './sharing';
import { supabase } from './supabase';
import { upperId } from './teams';

export interface TeamInfo {
  id: string;
  name: string;
  colorHex: string;
  coachName: string;
  gameInningCount: number;
  fairPlayConfig: FairPlayConfig;
  pitchingConfig: PitchingConfig;
}

export interface TeamData {
  team: TeamInfo;
  players: Player[];
  /** The lineup open for editing: this browser's own choice (data/openLineup). */
  lineup: Lineup & { id: string };
  /** Archived games, newest first, with pitch counts (pitch rules read these). */
  gameLogs: GameLog[];
  /** The imported schedule, soonest first (iOS Team.scheduledGames). */
  scheduledGames: ScheduledGame[];
  /** The team's GameChanger calendar link and when it was last pulled (schedule-sync). */
  calendar: { url: string | null; syncedAt: Date | null };
  /** The scheduled game the open lineup belongs to (iOS currentGameID); unset for an ad-hoc lineup. */
  currentGameId?: string;
  /** Other scheduled games' saved lineups, by game id (iOS gameLineups). */
  savedGames: Record<string, SavedGameLineup>;
  /** Set once, when the game this browser had open was archived elsewhere and the next one opened instead. */
  archivedNotice?: string;
  /** This coach's role on the team (Merge 4): owner, or a coach who joined from the invite link. */
  access: TeamAccess;
  /** Saved lineup templates (iOS Team.lineupTemplates), in no particular order: see core/templates sortTemplates. */
  templates: LineupTemplate[];
  /** The template that fills every new game (teams.default_template_id), while it still exists. */
  defaultTemplateId?: string;
}

function toTemplate(r: Row): LineupTemplate {
  return {
    id: upperId(r.id), name: r.name, battingOrder: up(r.batting_order), createdAt: new Date(r.created_at),
    positionLocks: (r.template_locks ?? []).map((k: Row) => ({
      id: upperId(k.id), playerID: upperId(k.player_id), position: k.position, innings: [k.first_inning, k.last_inning],
    })),
  };
}

function toScheduledGame(g: Row): ScheduledGame {
  return {
    id: upperId(g.id), icalUID: g.ical_uid, date: new Date(g.starts_at), rawSummary: g.raw_summary,
    isCancelled: g.is_cancelled, lastSyncedAt: new Date(g.last_synced_at ?? g.starts_at),
    ...(g.opponent !== null ? { opponent: g.opponent } : {}),
    ...(g.location !== null ? { location: g.location } : {}),
  };
}

type Row = Record<string, any>;

const up = (ids: string[] | null | undefined) => (ids ?? []).map(upperId);
const upKeys = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [upperId(k), v]));

function toPlayer(r: Row): Player {
  const p: Player = {
    id: upperId(r.id), firstName: r.first_name, lastName: r.last_name, number: r.number,
    positionPreferences: r.position_preferences ?? {},
  };
  if (r.league_age !== null) p.leagueAge = r.league_age;
  if (r.hitting_style || r.speed || r.on_base) {
    p.hittingArchetype = {
      ...(r.hitting_style ? { hitting: r.hitting_style } : {}),
      ...(r.speed ? { speed: r.speed } : {}),
      ...(r.on_base ? { onBase: r.on_base } : {}),
    };
  }
  return p;
}

export function toLineup(r: Row): Lineup & { id: string } {
  const innings = Array.from({ length: r.inning_count }, () => ({ assignments: {} as Record<string, FieldPosition> }));
  for (const c of r.lineup_cells ?? []) {
    if (innings[c.inning]) innings[c.inning].assignments[upperId(c.player_id)] = c.position;
  }
  return {
    id: upperId(r.id),
    // Shown as today if it's a past date nobody picked; never written back unless a coach picks it.
    gameDate: effectiveGameDate(new Date(r.game_date), !!r.game_date_chosen),
    gameDateChosen: !!r.game_date_chosen,
    opponent: r.opponent,
    battingOrder: up(r.batting_order),
    innings,
    absentPlayerIDs: up(r.absent_player_ids),
    status: r.status,
    ...(r.last_finalized_by ? { lastFinalizedBy: r.last_finalized_by } : {}),
    ...(r.last_finalized_at ? { lastFinalizedAt: new Date(r.last_finalized_at) } : {}),
    ...(r.default_template_id ? { defaultTemplateID: upperId(r.default_template_id) } : {}),
  };
}

function toGameLog(r: Row): GameLog {
  return {
    id: upperId(r.id), gameDate: new Date(r.game_date), opponent: r.opponent, inningsPlayed: r.innings_played,
    battingOrder: up(r.batting_order),
    innings: (r.innings ?? []).map((a: Record<string, FieldPosition>) => ({ assignments: upKeys(a) })),
    playerSnapshot: r.player_snapshot ?? [], archivedAt: new Date(r.archived_at), archivedBy: r.archived_by,
    notes: r.notes,
    pitchCounts: Object.fromEntries((r.pitch_counts ?? []).map((pc: Row) => [upperId(pc.player_id), pc.pitches])),
  };
}

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null; status?: number }>): Promise<T> {
  const { data, error, status } = await p;
  if (error) throw new RequestError(error.message, status);
  return data;
}

export async function loadTeam(teamId: string): Promise<TeamData> {
  const [t, lineupRefs, logs, games, templateRows, session] = await Promise.all([
    must(supabase.from('teams').select('*, team_members(user_id, role, name, joined_at)').eq('id', teamId).single()),
    must(supabase.from('lineups').select('id, scheduled_game_id').eq('team_id', teamId).is('deleted_at', null)),
    must(supabase.from('game_logs').select('*, pitch_counts(player_id, pitches)').eq('team_id', teamId)
      .is('deleted_at', null).order('game_date', { ascending: false })),
    must(supabase.from('scheduled_games').select('*').eq('team_id', teamId).is('deleted_at', null).order('starts_at')),
    must(supabase.from('lineup_templates').select('*, template_locks(*)').eq('team_id', teamId).is('deleted_at', null)),
    supabase.auth.getSession(),
  ]);
  const templates = (templateRows as Row[]).map(toTemplate);
  // A default pointing at a deleted template is no default (iOS keeps only ids it has).
  const defaultTemplateId = t.default_template_id && templates.some((x) => x.id === upperId(t.default_template_id))
    ? upperId(t.default_template_id) : undefined;
  const scheduledGames = (games as Row[]).map(toScheduledGame);
  const gameId = (id: string | null | undefined) => (id ? upperId(id) : null);

  // Which lineup this browser opens (Merge 3): its own last choice while that
  // still exists for the same game, else the next game. teams.current_lineup_id
  // is no longer read or written.
  const open = resolveOpenLineup({
    lineups: (lineupRefs as Row[]).map((r) => ({ id: upperId(r.id), scheduledGameId: gameId(r.scheduled_game_id) })),
    games: scheduledGames,
    logs: (logs as Row[]).map((r) => ({
      id: upperId(r.id), scheduledGameId: gameId(r.scheduled_game_id), opponent: r.opponent ?? '',
      archivedByUser: r.archived_by_user ?? null, archivedByName: r.archived_by_name ?? '',
    })),
    stored: readOpenLineup(teamId),
    me: session.data.session?.user.id ?? null,
  });
  const me = session.data.session?.user.id ?? null;
  const access: TeamAccess = resolveAccess(t.owner_id, t.coach_name ?? '', (t.team_members ?? []) as MemberRow[], me)
    // Readable but not resolvable: treat as view only rather than guess at more.
    ?? { role: 'viewer', ownerId: upperId(t.owner_id), ownerName: t.coach_name ?? '', coaches: [], myName: '' };
  const writable = canEdit(access);
  let lineupId = open.lineupId;
  if (!lineupId && !writable) {
    throw new Error('This team has no game set up yet. Ask the head coach to start one');
  }
  if (!lineupId) {
    // A team with no lineup at all (new team, or every one archived away): start one.
    lineupId = crypto.randomUUID().toUpperCase();
    await must(supabase.from('lineups').insert({ id: lineupId, team_id: teamId, inning_count: t.game_inning_count }));
  }
  if (open.archived) signal('lineup.openGame.archivedElsewhere', { byMe: open.archived.byMe });

  const [players, lineup, gameLineups] = await Promise.all([
    must(supabase.from('players').select('*').eq('team_id', teamId).is('deleted_at', null)
      .order('roster_order').order('created_at')),
    must(supabase.from('lineups').select('*, lineup_cells(inning, player_id, position)').eq('id', lineupId).single()),
    must(supabase.from('lineups').select('id, scheduled_game_id, status, batting_order, lineup_cells(inning)').eq('team_id', teamId)
      .is('deleted_at', null).not('scheduled_game_id', 'is', null).order('updated_at', { ascending: false })),
  ]);
  rememberOpenLineup(teamId, { lineupId: upperId(lineupId), gameId: gameId(lineup.scheduled_game_id) });
  const savedGames: Record<string, SavedGameLineup> = {};
  for (const r of gameLineups as Row[]) {
    const gameId = upperId(r.scheduled_game_id);
    // Newest first, so a game with two rows keeps the one edited last.
    if (upperId(r.id) === upperId(lineupId) || savedGames[gameId]) continue;
    savedGames[gameId] = {
      lineupId: upperId(r.id), status: r.status,
      hasContent: (r.batting_order ?? []).length > 0 || (r.lineup_cells ?? []).length > 0,
    };
  }
  const roster = (players as Row[]).map(toPlayer);
  const saved = toLineup(lineup);
  const complete = { ...completeBattingOrder(saved, roster), id: saved.id };
  if (writable && complete.battingOrder !== saved.battingOrder) {
    // Repair a partial batting order once, so every screen and printout has everyone.
    await must(supabase.from('lineups').update({ batting_order: complete.battingOrder }).eq('id', saved.id));
  }
  const fairPlayConfig = { ...defaultFairPlayConfig(), ...(t.fair_play_config ?? {}) };
  const benched = { ...benchUnplaced(complete, roster, fairPlayConfig), id: saved.id };
  if (writable && benched.innings !== complete.innings && saved.status === 'draft') {
    // Lineups filled by hand before benchUnplaced ran: store their sitters as Bench once.
    await saveLineup(complete, benched);
  }
  return {
    team: {
      id: upperId(t.id), name: t.name, colorHex: t.color_hex, coachName: t.coach_name,
      gameInningCount: t.game_inning_count,
      fairPlayConfig,
      pitchingConfig: { ...defaultPitchingConfig(), ...(t.pitching_config ?? {}) },
    },
    players: roster,
    lineup: benched,
    gameLogs: (logs as Row[]).map(toGameLog),
    scheduledGames,
    calendar: {
      url: t.calendar_subscription_url ?? null,
      syncedAt: t.calendar_synced_at ? new Date(t.calendar_synced_at) : null,
    },
    ...(lineup.scheduled_game_id ? { currentGameId: upperId(lineup.scheduled_game_id) } : {}),
    savedGames,
    ...(open.archived ? { archivedNotice: archivedMessage(open.archived) } : {}),
    access,
    templates,
    ...(defaultTemplateId ? { defaultTemplateId } : {}),
  };
}

// MARK: - Persistence of a lineup change

async function saveLineup(before: Lineup & { id: string }, after: Lineup & { id: string }) {
  const cells = changedCells(before, after);
  if (Object.keys(cells).length) await must(supabase.rpc('save_cells', { p_lineup_id: after.id, p_changes: cells }));
  const fields: Row = {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(before.battingOrder, after.battingOrder)) fields.batting_order = after.battingOrder;
  if (!same(before.absentPlayerIDs, after.absentPlayerIDs)) fields.absent_player_ids = after.absentPlayerIDs;
  if (before.opponent !== after.opponent) fields.opponent = after.opponent;
  // Picking a date writes it even when it matches what was shown: an unpicked
  // past date is shown as today but still stored as the old day.
  const chosen = !before.gameDateChosen && !!after.gameDateChosen;
  if (chosen || before.gameDate.getTime() !== after.gameDate.getTime()) fields.game_date = after.gameDate.toISOString();
  if (chosen) fields.game_date_chosen = true;
  if (before.status !== after.status || before.lastFinalizedAt?.getTime() !== after.lastFinalizedAt?.getTime()) {
    fields.status = after.status;
    fields.last_finalized_by = after.lastFinalizedBy ?? null;
    fields.last_finalized_at = after.lastFinalizedAt?.toISOString() ?? null;
  }
  if (before.innings.length !== after.innings.length) fields.inning_count = after.innings.length;
  // Which template filled the grid, so its cells ask before an override (iOS Lineup.defaultTemplateID).
  if (before.defaultTemplateID !== after.defaultTemplateID) fields.default_template_id = after.defaultTemplateID ?? null;
  if (Object.keys(fields).length) await must(supabase.from('lineups').update(fields).eq('id', after.id));
}

// MARK: - Store

interface TeamStore {
  data: TeamData | null;
  loadError: string | null;
  saveError: string | null;
  saving: boolean;
  dismissSaveError(): void;
  /** "Sam archived the game vs Tigers. Showing your next game." (Merge 3), until dismissed. */
  notice: string | null;
  dismissNotice(): void;
  /** Apply a lineup edit now; save it in the background. */
  editLineup(edit: (l: Lineup) => Lineup): void;
  addPlayer(p: Omit<Player, 'id'>): void;
  updatePlayer(p: Player): void;
  deletePlayer(id: string): void;
  /** Takes every player off the roster and out of every lineup (owner only). Archived games keep them. Android only so far. */
  clearRoster(): void;
  /**
   * Team settings (name, color, coach, game length, rules). A new game length
   * resizes the open lineup, and positions the rules take off the field are
   * unassigned, as in the grid they'd otherwise be invisible.
   */
  updateTeam(team: TeamInfo): void;
  /**
   * Starts the next game in the open lineup: archives the current one first
   * when `archive` is given (see core/newGame), then sets the next opponent
   * and date with the positions cleared.
   */
  startNewGame(next: { opponent: string; gameDate: Date }, archive?: Omit<ArchiveInput, 'id' | 'archivedAt'>): void;
  /**
   * Edits an archived game after the fact (iOS updateGameLogNotes and
   * replacePitchCounts). Pitch counts replace the whole set, so a pitcher
   * left out is cleared; zeros are dropped.
   */
  updateGameLog(id: string, change: { notes?: string; pitchCounts?: Record<string, number> }): void;
  /** Removes an archived game from history, stats and pitcher rest (a soft delete). */
  deleteGameLog(id: string): void;
  /**
   * Opens a scheduled game's lineup (iOS applyScheduledGame), saving first and
   * then reloading the team. Resolves once the game is open.
   */
  openScheduledGame(gameId: string): Promise<void>;
  /**
   * Pulls the GameChanger calendar into the schedule (the schedule-sync Edge
   * Function), after any pending saves, then reloads the team. `url` is a
   * newly pasted link (owner only); without it the stored link is used.
   */
  syncCalendar(url?: string): Promise<CalendarSyncResult>;
  /** Adds the games in an .ics file to the schedule. The team's calendar link, if any, stays as it is. */
  importCalendarFile(text: string): Promise<CalendarSyncResult>;
  /** Stops syncing (owner only). Games already imported, and their lineups, stay. */
  unlinkCalendar(): Promise<CalendarSyncResult>;
  /**
   * Saves a new template with its locks (iOS saveTemplate). The Pro check
   * (first template free) is the caller's, as on iOS. `makeDefault` needs the
   * owner, since the default is a team setting; a coach's request is ignored.
   */
  saveTemplate(template: LineupTemplate, makeDefault: boolean): void;
  /** Removes a template (a soft delete); it stops being the default or marking the grid. */
  deleteTemplate(id: string): void;
  /** Makes a template the one that fills every new game, or clears it with null (owner only). */
  setDefaultTemplate(id: string | null): void;
  reload(): Promise<void>;
  /** Android: whether lineup changes are waiting on this phone, and why. Always settled on the web. */
  sync: SyncStatus;
  /** Android: the coach's answer when another coach changed the same things meanwhile. */
  settleConflict(keep: 'mine' | 'theirs'): void;
  /** Web: quietly shows changes made on other devices. Waits for saves, and never replaces an unsaved edit. */
  refresh(): Promise<void>;
  /** Goes up when a refresh brings in someone else's lineup, so an older Undo can't overwrite it. */
  lineupRevision: number;
}

const SETTLED: SyncStatus = { offline: false, unsaved: false, behind: false, conflicts: null };

/** The syncs still finishing for each team, so two never run at once. */
const finishing = new Map<string, Promise<void>>();

/**
 * Android: sends lineup changes left waiting on teams that aren't open. One
 * that needs the coach to choose stays waiting until they open that team.
 */
export async function sendWaitingChanges(userId: string): Promise<void> {
  for (const teamId of copiedTeams(userId)) {
    const saved = readTeam<TeamData>(userId, teamId);
    if (!saved || !hasUnsaved(saved) || finishing.has(teamId)) continue;
    let data: TeamData | null = null;
    const sync = new LineupSync<TeamData>({
      ...syncDeps(userId, teamId), current: () => data, show: (d) => { data = d; }, status: () => {}, error: () => {},
    });
    const run = sync.start().then(() => sync.idle()).catch(() => {}).finally(() => { sync.stop(); finishing.delete(teamId); });
    finishing.set(teamId, run);
    await run;
  }
}

const syncDeps = (userId: string, teamId: string) => ({
  load: () => loadTeam(teamId), save: saveLineup, canEdit: (d: TeamData) => canEdit(d.access),
  read: () => readTeam<TeamData>(userId, teamId),
  write: (saved: { data: TeamData; base: TeamData['lineup'] }) => writeTeam(userId, teamId, saved),
});

export type CalendarSyncResult = { ok: true; added: number; updated: number } | { ok: false; error: string };

/** The message an Edge Function error carries, or a generic one. */
async function functionError(error: { message: string; context?: unknown }): Promise<string> {
  try {
    const body = await (error.context as Response | undefined)?.json();
    if (body && typeof body.error === 'string') return body.error;
  } catch { /* not JSON */ }
  return "Couldn't reach the server. Check your connection and try again.";
}

const Ctx = createContext<TeamStore | null>(null);

/**
 * `demo` (development only) runs the store on in-memory data: nothing is
 * loaded from or saved to Supabase. Used by the /dev-grid preview.
 *
 * `onSaveError` is for a team opened only for its settings, beside the one the
 * coach is working on: a save can fail after they've moved on, so whoever is
 * still on screen shows it. It isn't counted as opening the team.
 */
export function TeamProvider({ teamId, demo, onSaveError, children }: {
  teamId: string; demo?: TeamData; onSaveError?(message: string): void; children: ReactNode;
}) {
  const [data, setData] = useState<TeamData | null>(demo ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const current = useRef<TeamData | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const { session } = useAuth();
  const userId = Platform.OS === 'android' ? session?.user.id : undefined;
  // Android only; the web saves through `queue` below.
  const phone = useRef<LineupSync<TeamData> | null>(null);
  const [sync, setSync] = useState<SyncStatus>(SETTLED);
  const unsaved = useRef(0);
  const refreshing = useRef<Promise<void> | null>(null);
  const [lineupRevision, setLineupRevision] = useState(0);
  const beside = !!onSaveError;

  const set = (next: TeamData) => {
    if (next.archivedNotice) setNotice(next.archivedNotice);
    const { archivedNotice: _shown, ...rest } = next;
    current.current = rest; setData(rest);
  };

  const reload = useCallback(async () => {
    if (phone.current && current.current) return phone.current.refresh();
    if (phone.current) {
      // Nothing on screen yet: the first load failed, and there was no copy on the phone.
      try { phone.current.adopt(await loadTeam(teamId)); setLoadError(null); } catch (e) { setLoadError((e as Error).message); }
      return;
    }
    try { set(await loadTeam(teamId)); setLoadError(null); } catch (e) { setLoadError((e as Error).message); }
  }, [teamId]);

  // Initial load: state is only set when the fetch resolves, and never after unmount.
  useEffect(() => {
    if (demo) { current.current = demo; return; }
    let live = true;
    if (Platform.OS === 'android') {
      if (!userId) return;
      const id = teamId.toUpperCase();
      const engine = new LineupSync<TeamData>({
        ...syncDeps(userId, id),
        current: () => current.current,
        show: (d) => { if (live) set(d); else current.current = d; },
        status: (s) => { if (live) setSync(s); },
        error: (m) => {
          if (onSaveError) onSaveError(`${current.current?.team.name || 'Team'}: ${m}`);
          else if (live) setSaveError(m);
        },
      });
      phone.current = engine;
      const starting = (finishing.get(id) ?? Promise.resolve()).then(() => (live ? engine.start() : undefined));
      starting.then(
        () => { const d = current.current; if (live && d) { setLoadError(null); if (!beside) teamOpened(d.team.id, d.players.length); } },
        (e: Error) => { if (live) setLoadError(e.message); },
      );
      const front = AppState.addEventListener('change', (s) => { if (s === 'active') engine.wake(); });
      return () => {
        live = false;
        front.remove();
        engine.stop();
        phone.current = null;
        const last = starting.catch(() => {}).then(() => engine.idle()).finally(() => { if (finishing.get(id) === last) finishing.delete(id); });
        finishing.set(id, last);
      };
    }
    // A save still on its way from the last time this team was open goes first.
    (finishing.get(teamId.toUpperCase()) ?? Promise.resolve()).then(() => loadTeam(teamId)).then(
      (d) => { if (live) { set(d); if (!beside) teamOpened(d.team.id, d.players.length); } },
      (e: Error) => { if (live) setLoadError(e.message); },
    );
    return () => { live = false; };
  }, [teamId, demo, userId, beside, onSaveError]);

  /** Runs `work` after every earlier save; on failure, reload and report. */
  const enqueue = useCallback((work: () => Promise<void>): Promise<void> | undefined => {
    if (demo) return undefined;
    setPending((n) => n + 1);
    if (phone.current) return phone.current.op(work).finally(() => setPending((n) => n - 1));
    unsaved.current += 1;
    queue.current = queue.current.then(work).catch(async (e: Error) => {
      if (onSaveError) onSaveError(`${current.current?.team.name || 'Team'}: ${e.message}. Your last change wasn't saved.`);
      else setSaveError(`${e.message}. Your last change wasn't saved; the lineup has been reloaded.`);
      await reload();
    }).finally(() => { unsaved.current -= 1; setPending((n) => n - 1); });
    const id = teamId.toUpperCase();
    const last = queue.current.finally(() => { if (finishing.get(id) === last) finishing.delete(id); });
    finishing.set(id, last);
    return queue.current;
  }, [reload, demo, teamId, onSaveError]);

  const refresh = useCallback(() => {
    // Android catches up through its own sync (LineupSync.wake), which knows about changes still on the phone.
    if (demo || phone.current) return Promise.resolve();
    refreshing.current ??= refreshInLine<TeamData>({
      inLine: (work) => { queue.current = queue.current.then(work); return queue.current; },
      current: () => current.current,
      unsaved: () => unsaved.current > 0,
      load: (now) => {
        // Another tab may have opened a different game since; this one stays on its own.
        rememberOpenLineup(teamId, { lineupId: now.lineup.id, gameId: now.currentGameId ?? null });
        return loadTeam(teamId);
      },
      show: (next, before) => {
        if (sameData(next, before)) return;
        if (!sameData(next.lineup, before.lineup)) setLineupRevision((n) => n + 1);
        set(next);
      },
    }).finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [teamId, demo]);

  /**
   * Merge 4: refuses a change this coach's role doesn't allow, with a note
   * saying why, before it reaches the screen. The server refuses it too.
   */
  const blocked = useCallback((now: TeamData, need: 'lineup' | 'edit' | 'settings') => {
    const a = now.access;
    const ok = need === 'settings' ? canChangeSettings(a) : canEdit(a);
    if (ok) {
      // Only lineup changes can wait on the phone.
      if (need === 'lineup' || !phone.current?.isBehind) return false;
      setNotice("You're offline, or still catching up. Lineup changes are kept on this phone, but this one needs a connection.");
      return true;
    }
    const owner = ownerDisplayName(a);
    setNotice(need === 'settings' ? `Only ${owner} can change team settings.`
      : `You can view this team. Only ${owner} and coaches who can make changes can edit it.`);
    return true;
  }, []);

  const editLineup = useCallback((edit: (l: Lineup) => Lineup) => {
    const now = current.current;
    if (!now || blocked(now, 'lineup')) return;
    // Sitters in a full inning are stored as Bench, so BN and fair play count them.
    const next = { ...benchUnplaced(edit(now.lineup), now.players, now.team.fairPlayConfig), id: now.lineup.id };
    set({ ...now, lineup: next });
    if (now.lineup.status !== 'finalized' && next.status === 'finalized') {
      // assignDrag / assignPicker / assignMenu / assignKey are web only: how positions were set for this game.
      signal('lineup.finalized', takeTallies('assign'));
    } else if (now.lineup.status === 'finalized' && next.status !== 'finalized') {
      signal('lineup.reverted_to_draft', { trigger: 'edit' });
    }
    if (phone.current) phone.current.edited();
    else enqueue(() => saveLineup(now.lineup, next));
  }, [enqueue, blocked]);

  const addPlayer = useCallback((fields: Omit<Player, 'id'>) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    const player: Player = { ...fields, id: crypto.randomUUID().toUpperCase() };
    const lineup = { ...benchUnplaced(addToBattingOrder(now.lineup, player.id), [...now.players, player], now.team.fairPlayConfig), id: now.lineup.id };
    set({ ...now, players: [...now.players, player], lineup });
    enqueue(async () => {
      await must(supabase.from('players').insert({ ...playerRow(player), team_id: now.team.id, roster_order: now.players.length }));
      await saveLineup(now.lineup, lineup);
    });
  }, [enqueue, blocked]);

  const updatePlayer = useCallback((player: Player) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    set({ ...now, players: now.players.map((p) => (p.id === player.id ? player : p)) });
    enqueue(async () => { await must(supabase.from('players').update(playerRow(player)).eq('id', player.id)); });
  }, [enqueue, blocked]);

  const deletePlayer = useCallback((id: string) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    const lineup = { ...removePlayer(now.lineup, id), id: now.lineup.id };
    set({ ...now, players: now.players.filter((p) => p.id !== id), lineup });
    enqueue(async () => {
      // Soft delete keeps the player recoverable; their cells go, as on iOS.
      await must(supabase.from('players').update({ deleted_at: new Date().toISOString() }).eq('id', id));
      await must(supabase.from('lineup_cells').delete().eq('player_id', id));
      await saveLineup({ ...now.lineup, innings: lineup.innings }, lineup);
    });
  }, [enqueue, blocked]);

  const clearRoster = useCallback(() => {
    const now = current.current;
    if (!now || !now.players.length || blocked(now, 'settings')) return;
    const ids = now.players.map((p) => p.id);
    const lineup = { ...removeAllPlayers(now.lineup), id: now.lineup.id };
    const savedGames = Object.fromEntries(Object.entries(now.savedGames).map(([game, s]) => [game, { ...s, status: 'draft' as const, hasContent: false }]));
    set({ ...now, players: [], lineup, savedGames });
    enqueue(async () => {
      // As deletePlayer, for the players this coach saw: a soft delete, and their cells go.
      await must(supabase.from('players').update({ deleted_at: new Date().toISOString() }).in('id', ids));
      await must(supabase.from('lineup_cells').delete().in('player_id', ids));
      // The other games' saved lineups are empty now too, so none may still say Finalized.
      await must(supabase.from('lineups').update({
        batting_order: [], absent_player_ids: [], status: 'draft', last_finalized_by: null, last_finalized_at: null,
      }).eq('team_id', now.team.id).neq('id', lineup.id).is('deleted_at', null));
      await saveLineup({ ...now.lineup, innings: lineup.innings }, lineup);
    });
  }, [enqueue, blocked]);

  const updateTeam = useCallback((team: TeamInfo) => {
    const now = current.current;
    if (!now || blocked(now, 'settings')) return;
    const kept = new Set(activeFieldPositions(team.fairPlayConfig));
    const removed = activeFieldPositions(now.team.fairPlayConfig).filter((p) => !kept.has(p));
    const resized = resizeInnings(dropPositions(now.lineup, removed), team.gameInningCount);
    const lineup = { ...resized, id: now.lineup.id };
    set({ ...now, team, lineup });
    const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    if (changed(now.team.fairPlayConfig, team.fairPlayConfig)) {
      const f = team.fairPlayConfig;
      signal('fairplay.config.updated', {
        noPitcher: f.noPitcher, noCatcher: f.noCatcher, outfielderCount: f.outfielderCount, minimumFieldingInnings: f.minimumFieldingInnings,
      });
    }
    if (changed(now.team.pitchingConfig, team.pitchingConfig)) {
      const pc = team.pitchingConfig;
      signal('pitching.config.updated', { rulesEnabled: pc.rulesEnabled, weeklyLimitEnabled: pc.weeklyLimitEnabled, rollingWindowType: pc.rollingWindowType });
    }
    if (now.team.gameInningCount !== team.gameInningCount) {
      signal('team.gameInningCount.changed', { count: team.gameInningCount });
      if (now.lineup.status === 'finalized' && lineup.status !== 'finalized') signal('lineup.reverted_to_draft', { trigger: 'inningCountReduced' });
    }
    enqueue(async () => {
      // Only what changed here, so a rule changed on another device meanwhile stays.
      const fields: Row = {};
      if (now.team.name !== team.name) fields.name = team.name;
      if (now.team.colorHex !== team.colorHex) fields.color_hex = team.colorHex;
      if (now.team.coachName !== team.coachName) fields.coach_name = team.coachName;
      if (now.team.gameInningCount !== team.gameInningCount) fields.game_inning_count = team.gameInningCount;
      if (changed(now.team.fairPlayConfig, team.fairPlayConfig)) fields.fair_play_config = team.fairPlayConfig;
      if (changed(now.team.pitchingConfig, team.pitchingConfig)) fields.pitching_config = team.pitchingConfig;
      if (Object.keys(fields).length) await must(supabase.from('teams').update(fields).eq('id', team.id));
      if (lineup.innings.length < now.lineup.innings.length) {
        // Cells past the new last inning would come back if the game got longer again.
        await must(supabase.from('lineup_cells').delete().eq('lineup_id', lineup.id).gte('inning', lineup.innings.length));
      }
      // Sends any cleared positions, then the new inning_count (and draft status).
      await saveLineup(now.lineup, lineup);
    });
  }, [enqueue, blocked]);

  const startNewGame = useCallback((next: { opponent: string; gameDate: Date }, archive?: Omit<ArchiveInput, 'id' | 'archivedAt'>) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    const count = now.team.gameInningCount;
    const log = archive && gameLogFrom(now.lineup, now.players, count, now.team.coachName, {
      ...archive, id: crypto.randomUUID().toUpperCase(), archivedAt: new Date(),
    });
    // A new game is where the default template earns its keep (iOS archiveCurrentLineup).
    const template = defaultTemplate(now.templates, now.defaultTemplateId);
    const lineup = withDefaultTemplate(nextGameLineup(now.lineup, count, next), template, now.players, count);
    if (template) signal('template.default.autoApplied');
    // The next game is an ad-hoc lineup: a scheduled game that was open has been
    // played (archive) or set aside, so its slot is let go, as on iOS.
    const { currentGameId: wasGame, ...rest } = now;
    set({ ...rest, lineup, gameLogs: log ? addGameLog(now.gameLogs, log) : now.gameLogs });
    // The same lineup row carries on as this browser's ad-hoc lineup.
    rememberOpenLineup(now.team.id, { lineupId: lineup.id, gameId: null });
    if (log) {
      signal('game.archived', {
        inningsPlayed: log.inningsPlayed, playerCount: log.battingOrder.length,
        pitchCountsEntered: Object.values(log.pitchCounts).filter((n) => n > 0).length,
      });
    }
    enqueue(async () => {
      if (!log) {
        if (wasGame) await must(supabase.from('lineups').update({ scheduled_game_id: null }).eq('id', lineup.id));
        await saveLineup(now.lineup, lineup);
        return;
      }
      await must(supabase.rpc('archive_game', {
        p_lineup_id: lineup.id, p_innings_played: log.inningsPlayed, p_notes: log.notes,
        p_pitch_counts: log.pitchCounts, p_game_log_id: log.id,
      }));
      // archive_game cleared the cells and reverted to draft but kept the batting
      // order and absences; send the rest of the next game.
      const archived = nextGameLineup(now.lineup, count, now.lineup);
      await saveLineup({ ...archived, battingOrder: now.lineup.battingOrder, absentPlayerIDs: now.lineup.absentPlayerIDs }, lineup);
    });
  }, [enqueue, blocked]);

  const updateGameLog = useCallback((id: string, change: { notes?: string; pitchCounts?: Record<string, number> }) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    const notes = change.notes?.trim();
    const pitchCounts = change.pitchCounts && Object.fromEntries(Object.entries(change.pitchCounts).filter(([, n]) => n > 0));
    set({
      ...now,
      gameLogs: now.gameLogs.map((g) => (g.id !== id ? g : {
        ...g, ...(notes !== undefined ? { notes } : {}), ...(pitchCounts ? { pitchCounts } : {}),
      })),
    });
    if (notes !== undefined) signal('gamelog.notes.updated');
    if (pitchCounts) signal('pitchcounts.retroactive', { pitcherCount: Object.keys(pitchCounts).length });
    enqueue(async () => {
      if (notes !== undefined) await must(supabase.from('game_logs').update({ notes }).eq('id', id));
      if (pitchCounts) await must(supabase.rpc('replace_pitch_counts', { p_game_log_id: id, p_counts: pitchCounts }));
    });
  }, [enqueue, blocked]);

  const deleteGameLog = useCallback((id: string) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    set({ ...now, gameLogs: now.gameLogs.filter((g) => g.id !== id) });
    enqueue(async () => {
      await must(supabase.from('game_logs').update({ deleted_at: new Date().toISOString() }).eq('id', id));
    });
  }, [enqueue, blocked]);

  const openScheduledGame = useCallback((gameId: string) => new Promise<void>((resolve) => {
    const now = current.current;
    const game = now?.scheduledGames.find((g) => g.id === gameId);
    if (!now || !game || demo || blocked(now, 'edit')) { resolve(); return; }
    const plan = planOpenGame(gameId, now.currentGameId, now.savedGames);
    if (plan.kind === 'noop') { resolve(); return; }
    signal('schedule.game.applied');
    enqueue(async () => {
      try {
        let target = now.lineup.id;
        if (plan.kind === 'reopen') {
          target = plan.lineupId;
          // iOS replaces an ad-hoc lineup outright when a saved game is opened.
          if (!now.currentGameId) {
            await must(supabase.from('lineups').update({ deleted_at: new Date().toISOString() }).eq('id', now.lineup.id));
          }
        } else if (plan.kind === 'stamp') {
          // Stamping the game onto the lineup is an edit, so a finalized lineup reverts to draft.
          await must(supabase.from('lineups').update({
            scheduled_game_id: gameId, game_date: game.date.toISOString(), game_date_chosen: true,
            ...(game.opponent !== undefined ? { opponent: game.opponent } : {}),
            ...(now.lineup.status === 'finalized' ? { status: 'draft', last_finalized_by: null, last_finalized_at: null } : {}),
          }).eq('id', now.lineup.id));
        } else {
          target = crypto.randomUUID().toUpperCase();
          // A game with no lineup yet starts from the default template, as a new game does (iOS applyScheduledGame).
          const template = defaultTemplate(now.templates, now.defaultTemplateId);
          await must(supabase.from('lineups').insert({
            id: target, team_id: now.team.id, scheduled_game_id: gameId, game_date: game.date.toISOString(),
            opponent: game.opponent ?? '', inning_count: now.team.gameInningCount,
            ...(template ? { default_template_id: template.id } : {}),
          }));
          if (template) {
            const filled = withDefaultTemplate<Lineup>(
              { ...now.lineup, innings: [] }, template, now.players, now.team.gameInningCount,
            ).innings;
            const body: Record<string, Record<string, FieldPosition>> = {};
            filled.forEach((inn, i) => { if (Object.keys(inn.assignments).length) body[String(i)] = inn.assignments; });
            if (Object.keys(body).length) await must(supabase.rpc('save_innings', { p_lineup_id: target, p_innings: body }));
            signal('template.default.autoApplied');
          }
        }
        // This browser's own open game (Merge 3); other devices and coaches stay put.
        rememberOpenLineup(teamId, { lineupId: target, gameId });
        const opened = await loadTeam(teamId);
        if (phone.current) phone.current.adopt(opened); else set(opened);
      } finally {
        resolve();
      }
    })?.then(resolve);   // Android can drop the work (the connection went first)
  }), [enqueue, demo, teamId, blocked]);

  const syncCalendar = useCallback(async (url?: string): Promise<CalendarSyncResult> => {
    const now = current.current;
    if (!now || demo) return { ok: false, error: 'Calendar sync is off in this preview.' };
    if (blocked(now, url === undefined ? 'edit' : 'settings')) return { ok: false, error: '' };
    await (phone.current?.idle() ?? queue.current);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const { data: result, error } = await supabase.functions.invoke('schedule-sync', {
      body: { teamId: now.team.id, url, since: today.toISOString(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    if (error) return { ok: false, error: await functionError(error) };
    await reload();
    signal('schedule.import.completed', { count: result.games, added: result.added, updated: result.updated, source: 'url' });
    return { ok: true, added: result.added, updated: result.updated };
  }, [demo, blocked, reload]);

  const importCalendarFile = useCallback(async (text: string): Promise<CalendarSyncResult> => {
    const now = current.current;
    if (!now || demo) return { ok: false, error: 'Schedule import is off in this preview.' };
    if (blocked(now, 'edit')) return { ok: false, error: '' };
    const file = readCalendarFile(text, Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (!file.ok) {
      signal('schedule.import.failed', { reason: file.reason, source: 'file' });
      return { ok: false, error: file.error };
    }
    await (phone.current?.idle() ?? queue.current);
    // The same merge a linked calendar goes through; with no link, the team's stays.
    const { data: result, error } = await supabase.rpc('merge_scheduled_games', { p_team_id: now.team.id, p_url: null, p_games: file.games });
    // Android turns a connection error into its own words (plainError).
    if (error) return { ok: false, error: Platform.OS === 'android' ? error.message : "Couldn't save the schedule. Try again." };
    await reload();
    signal('schedule.import.completed', { count: file.games.length, added: result.added, updated: result.updated, source: 'file' });
    return { ok: true, added: result.added, updated: result.updated };
  }, [demo, blocked, reload]);

  const unlinkCalendar = useCallback(async (): Promise<CalendarSyncResult> => {
    const now = current.current;
    if (!now || demo || blocked(now, 'settings')) return { ok: false, error: '' };
    const { error } = await supabase.rpc('unlink_calendar', { p_team_id: now.team.id });
    if (error) return { ok: false, error: error.message };
    await reload();
    signal('schedule.cleared');
    return { ok: true, added: 0, updated: 0 };
  }, [demo, blocked, reload]);

  const saveTemplate = useCallback((template: LineupTemplate, makeDefault: boolean) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    const asDefault = makeDefault && canChangeSettings(now.access);
    set({
      ...now,
      templates: [...now.templates, template],
      ...(asDefault ? { defaultTemplateId: template.id, lineup: withoutGridLink(now.lineup) } : {}),
    });
    signal('template.saved', { templateCount: now.templates.length + 1 });
    if (asDefault) signal('template.default.set');
    enqueue(async () => {
      await must(supabase.from('lineup_templates').insert({
        id: template.id, team_id: now.team.id, name: template.name, batting_order: template.battingOrder,
        created_at: template.createdAt.toISOString(),
      }));
      if (template.positionLocks.length) {
        const { error } = await supabase.from('template_locks').insert(template.positionLocks.map((k) => ({
          id: k.id, template_id: template.id, team_id: now.team.id, player_id: k.playerID, position: k.position,
          first_inning: k.innings[0], last_inning: k.innings[1],
        })));
        if (error) {
          // Never leave a template without the locks the coach chose.
          await supabase.from('lineup_templates').update({ deleted_at: new Date().toISOString() }).eq('id', template.id);
          throw new Error(error.message);
        }
      }
      if (asDefault) {
        await must(supabase.from('teams').update({ default_template_id: template.id }).eq('id', now.team.id));
        await saveLineup(now.lineup, withoutGridLink(now.lineup));
      }
    });
  }, [enqueue, blocked]);

  const deleteTemplate = useCallback((id: string) => {
    const now = current.current;
    if (!now || blocked(now, 'edit')) return;
    const wasDefault = now.defaultTemplateId === id;
    const lineup = now.lineup.defaultTemplateID === id ? withoutGridLink(now.lineup) : now.lineup;
    const { defaultTemplateId: _d, ...rest } = now;
    set({ ...(wasDefault ? rest : now), templates: now.templates.filter((t) => t.id !== id), lineup });
    signal('template.deleted');
    enqueue(async () => {
      await must(supabase.from('lineup_templates').update({ deleted_at: new Date().toISOString() }).eq('id', id));
      // Only the owner can write the team row; a coach's delete leaves a pointer every app ignores.
      if (wasDefault && canChangeSettings(now.access)) {
        await must(supabase.from('teams').update({ default_template_id: null }).eq('id', now.team.id));
      }
      await saveLineup(now.lineup, lineup);
    });
  }, [enqueue, blocked]);

  const setDefaultTemplate = useCallback((id: string | null) => {
    const now = current.current;
    if (!now || blocked(now, 'settings') || (now.defaultTemplateId ?? null) === id) return;
    // The open grid wasn't built from the new default, so it mustn't claim its cells (iOS setDefaultTemplate).
    const lineup = withoutGridLink(now.lineup);
    const { defaultTemplateId: _d, ...rest } = now;
    set({ ...rest, ...(id ? { defaultTemplateId: id } : {}), lineup });
    signal(id ? 'template.default.set' : 'template.default.cleared');
    enqueue(async () => {
      await must(supabase.from('teams').update({ default_template_id: id }).eq('id', now.team.id));
      await saveLineup(now.lineup, lineup);
    });
  }, [enqueue, blocked]);

  const store: TeamStore = {
    data, loadError, saveError, saving: pending > 0 || (sync.unsaved && !sync.offline && !sync.conflicts), dismissSaveError: () => setSaveError(null),
    notice, dismissNotice: () => setNotice(null),
    editLineup, addPlayer, updatePlayer, deletePlayer, clearRoster, updateTeam, startNewGame, updateGameLog, deleteGameLog, openScheduledGame,
    syncCalendar, importCalendarFile, unlinkCalendar, saveTemplate, deleteTemplate, setDefaultTemplate, reload,
    sync, settleConflict: (keep) => phone.current?.settle(keep), refresh, lineupRevision,
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

/** The open lineup no longer traced to a template, so none of its cells ask before an override. */
function withoutGridLink<L extends Lineup>(l: L): L {
  if (!l.defaultTemplateID) return l;
  const { defaultTemplateID: _t, ...rest } = l;
  return rest as L;
}

function playerRow(p: Player) {
  return {
    id: p.id, first_name: p.firstName, last_name: p.lastName, number: p.number,
    league_age: p.leagueAge ?? null, position_preferences: p.positionPreferences,
    hitting_style: p.hittingArchetype?.hitting ?? null, speed: p.hittingArchetype?.speed ?? null,
    on_base: p.hittingArchetype?.onBase ?? null,
  };
}

export function useTeam(): TeamStore {
  const s = useContext(Ctx);
  if (!s) throw new Error('useTeam outside TeamProvider');
  return s;
}
