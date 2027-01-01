// One team's pages in Settings: the team and its game format, Fair play, Pitch
// counts, Coaches, and Backup and delete. They save as the coach goes. What's
// half filled in waits, and the header says so; the rest is saved without it.
//
// Everything here reads useTeam(), never the workbench: the team may not be the
// one the coach is working on (see SettingsScreen).

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { lastAssignedInning } from '@/core/lineupOps';
import { POSITION_NAMES, type FairPlayConfig } from '@/core/model';
import { signal } from '@/data/analytics';
import { canChangeSettings, isOwner, leaveTeam, MAX_COACH_NAME, ownerDisplayName, setMyCoachName } from '@/data/sharing';
import { downloadTeamFile } from '@/data/teamExport';
import { deleteTeam } from '@/data/teams';
import { useTeam } from '@/data/teamStore';

import { ConfirmDelete } from './AccountPage';
import { CoachesSection } from './CoachesSection';
import {
  ColorSwatches, Fade, GameLength, Group, HAIR, HeaderButton, NumInput, Question, Row, Seg, Stepper, TextInput, Toggle,
} from './controls';
import { Icon } from './Icon';
import { SettingsPane, useSettings } from './settingsFrame';
import { SUB } from './Shell';
import type { SettingsSection } from './state';
import {
  changeCount, clampToGame, draftFromTeam, draftProblems, littleLeagueRows, missingAgesNote, nextBracket, positionsCleared, resetFairPlay,
  savable, sortBrackets, teamBracket, teamWithChanges, tierCells, unfinished, type BracketRow, type SettingsDraft,
} from './teamSettings';
import { C } from './theme';
import { useRefreshOnReturn } from './useRefreshOnReturn';

const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? '' : 's'}`;
/** Long enough to take a burst of clicks or typing as one save. */
const SAVE_AFTER_MS = 500;

/** The team's settings with this visit's edits on top, saved shortly after each one and on the way out. */
function useTeamDraft() {
  const { data, updateTeam } = useTeam();
  const { setProblems } = useSettings();
  const team = data!.team;
  const saved = useMemo(() => draftFromTeam(team), [team]);
  const [edits, setEdits] = useState<Partial<SettingsDraft>>({});
  const draft: SettingsDraft = { ...saved, ...edits };
  const ready = savable(saved, draft);
  const unsaved = changeCount(saved, ready) > 0;
  const problems = Object.keys(edits).length ? draftProblems(draft) : [];
  const waiting = problems.join('\n');
  // A refresh under a half-filled age bracket would put the other brackets back as they were.
  useRefreshOnReturn(Object.keys(edits).length > 0);

  const save = () => {
    if (!unsaved) return;
    updateTeam(teamWithChanges(team, saved, ready));
    setEdits(unfinished);
  };
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  useEffect(() => {
    if (!unsaved) return;
    const timer = setTimeout(() => latest.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [edits, unsaved]);
  useEffect(() => () => latest.current(), []);

  useEffect(() => { setProblems(waiting ? waiting.split('\n') : []); }, [waiting, setProblems]);
  useEffect(() => () => setProblems([]), [setProblems]);

  return { draft, problems, unsaved, set: (p: Partial<SettingsDraft>) => setEdits((e) => ({ ...e, ...p })) };
}

export function TeamPages({ section }: { section: SettingsSection }) {
  const { data, saving, saveError } = useTeam();
  const { team, players, access } = data!;
  const { draft, problems, unsaved, set } = useTeamDraft();
  const locked = !canChangeSettings(access);
  const owner = ownerDisplayName(access);
  const name = team.name || 'Untitled team';
  const busy = unsaved || saving;

  useEffect(() => {
    if (!busy && !problems.length) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, problems.length]);

  const role = isOwner(access) ? 'You are the head coach.'
    : `${owner === 'the head coach' ? 'Shared by the head coach.' : `${owner} is the head coach.`} You can ${access.role === 'viewer' ? 'view' : 'edit'} lineups.`;
  const pages: Record<SettingsSection, [string, string]> = {
    team: [name, isOwner(access) ? `${plural(players.length, 'player')}. ${role}` : role],
    fair: ['Fair play', 'The rules Auto-Fill follows and the lineup checks before you finalize.'],
    pitch: ['Pitch counts', "Pitch counts from archived games set each pitcher's rest days."],
    coaches: ['Coaches', isOwner(access) ? 'Invite your assistant coaches to build lineups with you.' : `${owner} shared this team with you.`],
    backup: [isOwner(access) ? 'Backup and delete' : 'Backup and leave', isOwner(access) ? 'Save a copy of this team, or delete it.' : 'Save a copy of this team, or leave it.'],
  };
  const [title, sub] = pages[section];
  const draftPage = section === 'team' || section === 'fair' || section === 'pitch';

  const status = !draftPage ? null
    : locked ? <Status icon="lock.fill" color={SUB}>Only {owner} can change these</Status>
      : problems.length ? <Status icon="exclamationmark.triangle.fill" color={C.orange}>Not saved yet. {problems[0]}</Status>
        : busy ? <Status>Saving…</Status>
          : saveError ? null
            : <Status icon="checkmark" color={C.green}>All changes saved</Status>;

  return (
    <SettingsPane title={title} sub={sub} team={section === 'team' ? undefined : name} right={status}>
      {section === 'coaches' && <CoachesSection />}
      {section === 'backup' && <BackupSection />}
      {section === 'team' && !isOwner(access) && <MyName />}
      {draftPage && (
        // A disabled fieldset turns off every control inside it at once.
        <fieldset disabled={locked} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24, opacity: locked ? 0.7 : 1 }}>
          {section === 'team' && <TeamSection d={draft} set={set} />}
          {section === 'fair' && <FairSection d={draft} set={set} />}
          {section === 'pitch' && <PitchSection d={draft} set={set} />}
        </fieldset>
      )}
    </SettingsPane>
  );
}

function Status({ icon, color, children }: { icon?: string; color?: string; children: ReactNode }) {
  return (
    <span role="status" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: SUB }}>
      {icon && <Icon name={icon} size={14} color={color} />}<span>{children}</span>
    </span>
  );
}

type SectionProps = { d: SettingsDraft; set(p: Partial<SettingsDraft>): void };

// MARK: - Team

function TeamSection({ d, set }: SectionProps) {
  const { team, lineup, access } = useTeam().data!;
  /** A change that would take positions off the lineup being built, waiting on the coach. */
  const [asking, setAsking] = useState<{ title: string; text: string; action: string; change: Partial<SettingsDraft> } | null>(null);

  const setLength = (n: number) => {
    const change = { gameLen: n, fair: clampToGame(d.fair, n) };
    const through = lastAssignedInning(lineup);
    if (n >= lineup.innings.length || through <= n) { set(change); return; }
    setAsking({
      title: 'Shorten the game?', action: `Shorten to ${n} innings`, change,
      text: `The lineup you're building has positions through inning ${through}. Shortening to ${n} innings removes the ones after that. Archived games aren't affected.`,
    });
  };
  const setField = (p: Partial<FairPlayConfig>) => {
    const fair = { ...d.fair, ...p };
    const gone = positionsCleared(lineup.innings, team.fairPlayConfig, fair).map((pos) => POSITION_NAMES[pos].toLowerCase());
    if (!gone.length) { set({ fair }); return; }
    const spots = gone.length > 1 ? `${gone.slice(0, -1).join(', ')} and ${gone[gone.length - 1]}` : gone[0];
    setAsking({
      title: 'Change the positions?', action: 'Change positions', change: { fair },
      text: `The lineup you're building has players at ${spots}. This takes them out of ${gone.length > 1 ? 'those spots' : 'that spot'}. Archived games aren't affected.`,
    });
  };

  return (
    <>
      <Group label="Team">
        <Row label="Team name"><TextInput value={d.name} onChange={(name) => set({ name })} placeholder="e.g. Mudcats 10U" label="Team name" /></Row>
        <Row label="Team color" help="Used in the team menu and on the Coaches Guide." stacked>
          <div style={{ marginTop: 12 }}><ColorSwatches value={d.color} onChange={(color) => set({ color })} /></div>
        </Row>
        {isOwner(access) && <Row label="Your name here" help="Other coaches see it on lineups you finalize."><TextInput value={d.coach} onChange={(coach) => set({ coach })} placeholder="Coach name" label="Your name here" /></Row>}
      </Group>
      <Group label="Game format">
        <Row label="Game length" help="Archived games keep their original length."><GameLength value={d.gameLen} onChange={setLength} /></Row>
        <Row label="Pitcher"><Toggle on={!d.fair.noPitcher} label="Pitcher" onChange={() => setField({ noPitcher: !d.fair.noPitcher })} /></Row>
        <Row label="Catcher" help="Turn off for coach pitch or tee ball."><Toggle on={!d.fair.noCatcher} label="Catcher" onChange={() => setField({ noCatcher: !d.fair.noCatcher })} /></Row>
        <Row label="Outfielders">
          <Seg value={String(d.fair.outfielderCount)} onChange={(v) => setField({ outfielderCount: Number(v) })}
            options={[['3', '3 · LF CF RF'], ['4', '4 · LF LCF RCF RF']]} label="Outfielders" />
        </Row>
      </Group>
      {asking && (
        <Question title={asking.title} action={asking.action} onCancel={() => setAsking(null)}
          onConfirm={() => { set(asking.change); setAsking(null); }}>{asking.text}</Question>
      )}
    </>
  );
}

/** A coach who joined sets their own name on this team, whatever else is the head coach's. */
function MyName() {
  const { data, refresh } = useTeam();
  const { demo } = useSettings();
  const { team, access } = data!;
  const [typed, setTyped] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | string>('idle');
  const name = typed?.trim() ?? access.myName;
  const due = name !== access.myName && name.length > 0 && name.length <= MAX_COACH_NAME;

  const save = async () => {
    if (!due || demo) return;
    setState('saving');
    try {
      await setMyCoachName(team.id, name);
      await refresh();
      setTyped((t) => (t?.trim() === name ? null : t));
      setState('idle');
    } catch (e) {
      setState((e as Error).message);
    }
  };
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(() => void latest.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [typed, due]);
  useEffect(() => () => void latest.current(), []);

  const problem = typed === null ? null : !name ? 'Add your name.' : name.length > MAX_COACH_NAME ? `Use ${MAX_COACH_NAME} letters or fewer.` : null;
  const help = problem ?? (state === 'saving' ? 'Saving…' : state === 'idle' ? 'The other coaches see it, and it goes on lineups you finalize.' : state);
  return (
    <Group label="You">
      <Row label="Your name here" help={help}><TextInput value={typed ?? access.myName} onChange={setTyped} placeholder="Coach name" label="Your name here" /></Row>
    </Group>
  );
}

// MARK: - Backup and delete

function BackupSection() {
  const { data } = useTeam();
  const { onGone } = useSettings();
  const { team, players, gameLogs, access } = data!;
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = team.name || 'Untitled team';
  const owner = ownerDisplayName(access);

  const leave = async () => {
    setLeaving(true); setError(null);
    try {
      await leaveTeam(team.id);
      signal('sharing.account.left');
      onGone(team.id);
    } catch (e) {
      setError((e as Error).message);
      setLeaving(false); setConfirming(false);
    }
  };
  const remove = async () => {
    const failed = await deleteTeam(team.id);
    if (!failed) onGone(team.id);
    return failed;
  };

  return (
    <>
      <Group label="Save a copy">
        <Row label={`Export ${name}`} help="Downloads a .stlteam file with the roster, rules, schedule, templates and game history. Import it in Stack the Lineup on iPhone, or back here. The lineup you're building isn't included.">
          <ExportTeamButton />
        </Row>
      </Group>
      {isOwner(access) ? (
        <Group label="Delete team">
          <Row label={`Delete ${name}`} help="Erases the team on every device and for every coach, with its roster, lineups and game history.">
            <HeaderButton kind="danger" onClick={() => setConfirming(true)}>Delete team…</HeaderButton>
          </Row>
        </Group>
      ) : (
        <Group label="Leave team">
          <Row label={`Leave ${name}`} help={error ?? `You lose access on every device. The team stays with ${owner}, who can invite you again.`}>
            <HeaderButton onClick={() => setConfirming(true)} disabled={leaving}>{leaving ? 'Leaving…' : 'Leave team…'}</HeaderButton>
          </Row>
        </Group>
      )}
      {confirming && isOwner(access) && (
        <ConfirmDelete title={`Delete ${name}?`} action="Delete team" onClose={() => setConfirming(false)} run={remove}>
          This erases {name} on every device and for every coach: {plural(players.length, 'player')}, the lineup you&apos;re building
          and {plural(gameLogs.length, 'archived game')}. This can&apos;t be undone.
        </ConfirmDelete>
      )}
      {confirming && !isOwner(access) && !leaving && (
        <Question title={`Leave ${name}?`} action="Leave team" onCancel={() => setConfirming(false)} onConfirm={() => void leave()}>
          You lose access on every device. The team, its players and its history stay with {owner}.
        </Question>
      )}
    </>
  );
}

function ExportTeamButton() {
  const { data } = useTeam();
  const { toast } = useSettings();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!data || busy) return;
    setBusy(true);
    try {
      const name = await downloadTeamFile(data);
      signal('team.exported', { player_count: String(data.players.length), game_count: String(data.gameLogs.length) });
      toast(`Downloaded ${name}`);
    } catch {
      toast("Couldn't export the team. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return <HeaderButton onClick={run} disabled={busy}>{busy ? 'Exporting…' : 'Export .stlteam'}</HeaderButton>;
}

// MARK: - Fair play

function FairSection({ d, set }: SectionProps) {
  const f = d.fair;
  const len = d.gameLen;
  const patch = (p: Partial<FairPlayConfig>) => set({ fair: { ...f, ...p } });
  const inn = (n: number) => plural(n, 'inning');
  return (
    <>
      <Group label="All rules">
        <Row label="Fair play rules" help="Turn off to pause every rule for this team. Your settings are kept.">
          <Toggle on={d.fp} label="Fair play rules" onChange={() => set({ fp: !d.fp })} />
        </Row>
      </Group>
      <Fade on={d.fp}>
        <Group label="Bench">
          <Row label="No back-to-back bench" help="Nobody sits two innings in a row.">
            <Toggle on={f.noConsecutiveBench} label="No back-to-back bench" onChange={() => patch({ noConsecutiveBench: !f.noConsecutiveBench })} />
          </Row>
          <Row label="Equal bench time" help="Nobody sits twice until everyone has sat once.">
            <Toggle on={f.equalBenchTime} label="Equal bench time" onChange={() => patch({ equalBenchTime: !f.equalBenchTime })} />
          </Row>
        </Group>

        <Group label="Fielding minimums">
          <Row label="Innings in the field" help={f.minimumFieldingInnings ? `Every player plays at least ${f.minimumFieldingInnings} of ${len} innings.` : 'Off. No minimum.'}>
            <Stepper value={f.minimumFieldingInnings} max={len} label="Innings in the field" onChange={(v) => patch({ minimumFieldingInnings: v })} />
          </Row>
          <Row label="Infield innings" help={f.minimumInfieldInnings ? `At least ${inn(f.minimumInfieldInnings)} at P, C, 1B, 2B, SS or 3B.` : 'Off. No infield minimum.'}>
            <Stepper value={f.minimumInfieldInnings} max={len} label="Infield innings" onChange={(v) => patch({ minimumInfieldInnings: v })} />
          </Row>
          <Row label="Outfield innings" help={f.minimumOutfieldInnings ? `At least ${inn(f.minimumOutfieldInnings)} in the outfield.` : 'Off. No outfield minimum.'}>
            <Stepper value={f.minimumOutfieldInnings} max={len} label="Outfield innings" onChange={(v) => patch({ minimumOutfieldInnings: v })} />
          </Row>
        </Group>

        <Group label="Catching and pitching">
          <Row label="Catcher to pitcher" help={f.catcherToPitcherThreshold ? `A player who caught ${inn(f.catcherToPitcherThreshold)} can't pitch in the same game.` : 'Off. Catchers can pitch later in the game.'}>
            <Stepper value={f.catcherToPitcherThreshold} max={len} label="Catcher to pitcher" onChange={(v) => patch({ catcherToPitcherThreshold: v })} />
          </Row>
          <Row label="Pitcher to catcher" help={f.pitcherToCatcherThreshold ? `A player who pitched ${inn(f.pitcherToCatcherThreshold)} can't catch in the same game.` : 'Off. Pitchers can catch later in the game.'}>
            <Stepper value={f.pitcherToCatcherThreshold} max={len} label="Pitcher to catcher" onChange={(v) => patch({ pitcherToCatcherThreshold: v })} />
          </Row>
        </Group>

        <Group label="Auto-Fill">
          <Row label="No repeat positions" help="Auto-Fill gives each player a different spot every inning. If there's no new spot, it repeats one rather than leave it open.">
            <Toggle on={f.noRepeatPositions} label="No repeat positions" onChange={() => patch({ noRepeatPositions: !f.noRepeatPositions })} />
          </Row>
        </Group>
      </Fade>

      <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '0 4px' }}>
        <button className="h-reset" onClick={() => set({ fair: clampToGame(resetFairPlay(f), len), fp: true })}
          style={{ height: 32, padding: '0 14px', borderRadius: 8, background: '#fff', border: '1px solid rgba(255,59,48,0.35)', color: C.red, fontSize: 13, fontWeight: 500, flexShrink: 0 }}>
          Reset to defaults
        </button>
        <span style={{ fontSize: 13, color: SUB, lineHeight: 1.4 }}>No back-to-back bench on. 4 innings in the field, 1 infield and 1 outfield. Everything else off.</span>
      </div>
    </>
  );
}

// MARK: - Pitching

/** Pitch limits go by age, so without one a player can't be cleared to pitch. */
function MissingAges() {
  const { players } = useTeam().data!;
  const { openRoster } = useSettings();
  const text = missingAgesNote(players);
  if (!text) return null;
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, borderRadius: 12, padding: '12px 18px', background: 'rgba(255,149,0,0.10)', fontSize: 14, lineHeight: 1.4 }}>
      <Icon name="exclamationmark.triangle.fill" size={18} color={C.orange} />
      <span style={{ flex: 1 }}>{text}</span>
      {openRoster && <button type="button" className="h-link" onClick={openRoster} style={{ color: C.blue, fontWeight: 500, whiteSpace: 'nowrap' }}>Add ages on Roster</button>}
    </div>
  );
}

function PitchSection({ d, set }: SectionProps) {
  const { players } = useTeam().data!;
  const mine = useMemo(() => teamBracket(players), [players]);
  const add = nextBracket(d.brackets);
  const setRow = (i: number, r: BracketRow) => set({ brackets: d.brackets.map((x, j) => (j === i ? r : x)) });
  return (
    <>
      <Group label="All rules">
        <Row label="Pitch count rules" help="The lineup warns you when a pitcher still needs rest. Turn off to pause them.">
          <Toggle on={d.pc} label="Pitch count rules" onChange={() => set({ pc: !d.pc })} />
        </Row>
      </Group>
      {d.pc && <MissingAges />}
      <Fade on={d.pc}>
        <Group label="Weekly cap">
          <Row label="Weekly pitch cap">
            <Toggle on={d.cap} label="Weekly pitch cap" onChange={() => set({ cap: !d.cap, capN: d.capN || 100 })} />
          </Row>
          <div style={{ opacity: d.cap ? 1 : 0.4, transition: 'opacity .2s ease' }}>
            <Row label="Most pitches per week">
              <NumInput value={d.capN} onChange={(capN) => set({ capN })} label="Most pitches per week" width={80} />
            </Row>
            <Row label="Cap resets" help={d.capReset === 'Calendar Week'
              ? 'Starts over every Monday.'
              : 'Counts any 7 days in a row. A game last Tuesday drops off this Tuesday.'}>
              <Seg value={d.capReset} onChange={(capReset) => set({ capReset })} label="Cap resets"
                options={[['Calendar Week', 'Every Monday'], ['Rolling 7 Days', 'Any 7 days']]} />
            </Row>
          </div>
        </Group>

        <section>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, padding: '0 4px', marginBottom: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Age brackets</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: SUB }}>Pitch count where each rest tier starts. Leave 3 or 4 blank to skip it.</span>
          </div>
          <div style={{ background: '#fff', borderRadius: 12, overflowX: 'auto' }}>
            <div style={{ minWidth: 560 }}>
            <div style={{ ...GRID, background: '#FAFAFC', padding: '9px 18px', fontSize: 12, fontWeight: 600, color: SUB }}>
              <span>Ages</span>
              {['Daily max', '1 rest day', '2 rest days', '3 rest days', '4 rest days'].map((h) => <span key={h} style={{ textAlign: 'center' }}>{h}</span>)}
              <span />
            </div>
            {d.brackets.length === 0 && (
              <div style={{ padding: '14px 18px', borderTop: HAIR, fontSize: 14, color: SUB }}>
                No age brackets yet.{' '}
                <button className="h-link" onClick={() => set({ brackets: littleLeagueRows() })} style={{ color: C.blue, fontSize: 14 }}>Use Little League pitch counts</button>
              </div>
            )}
            {d.brackets.map((r, i) => (
              <BracketLine key={r.bracket} r={r} mine={r.bracket === mine} onChange={(x) => setRow(i, x)}
                onRemove={() => set({ brackets: d.brackets.filter((_, j) => j !== i) })} />
            ))}
            <button className={add ? 'h-row3' : ''} disabled={!add} onClick={() => add && set({ brackets: sortBrackets([...d.brackets, add]) })}
              style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '12px 18px', borderTop: HAIR, fontSize: 14, fontWeight: 500, color: add ? C.blue : C.label3 }}>
              <Icon name="plus.circle.fill" size={18} color={add ? C.blue : C.label3} />
              {add ? 'Add age bracket' : 'Every age bracket is in the table'}
            </button>
            </div>
          </div>
        </section>
      </Fade>
    </>
  );
}

const GRID: CSSProperties = { display: 'grid', gridTemplateColumns: '128px repeat(5, minmax(0,1fr)) 24px', columnGap: 10, alignItems: 'center' };

function BracketLine({ r, mine, onChange, onRemove }: { r: BracketRow; mine: boolean; onChange(r: BracketRow): void; onRemove(): void }) {
  const cells = tierCells(r);
  const setTier = (i: number, v: number | '') => { const t = [...r.t] as BracketRow['t']; t[i] = v; onChange({ ...r, t }); };
  const under = (children: ReactNode, color: string = SUB) => (
    <div className="num" style={{ fontSize: 11, color, textAlign: 'center', marginTop: 4, height: 14 }}>{children}</div>
  );
  return (
    <div style={{ ...GRID, alignItems: 'start', padding: '10px 18px 8px', borderTop: HAIR, background: mine ? 'rgba(0,122,255,0.03)' : undefined }}>
      <div style={{ paddingTop: 7 }}>
        <div style={{ fontSize: 14, fontWeight: 500 }}>Ages {r.bracket}</div>
        {mine && <span style={{ display: 'inline-block', marginTop: 2, fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 999, background: 'rgba(0,122,255,0.12)', color: C.blue }}>Your team</span>}
      </div>
      <div>
        <NumInput value={r.max} onChange={(max) => onChange({ ...r, max })} label={`Ages ${r.bracket} daily max`} color={C.label} block />
        {under('per game')}
      </div>
      {r.t.map((v, i) => {
        const c = cells[i];
        return (
          <div key={i}>
            <NumInput value={v} onChange={(x) => setTier(i, x)} label={`Ages ${r.bracket}: ${i + 1} rest day${i ? 's' : ''} starts at`}
              placeholder="Skip" block maxWidth={76} fill={v === '' ? '#F7F7FA' : 'rgba(0,122,255,0.08)'} />
            {c.kind === 'skipped' ? under('Skipped', C.label3) : c.kind === 'check' ? under('Check order', C.red) : under(c.text)}
          </div>
        );
      })}
      <button className="h-remove" title="Remove bracket" aria-label={`Remove ages ${r.bracket}`} onClick={onRemove}
        style={{ display: 'grid', placeItems: 'center', height: 34 }}>
        <Icon name="minus.circle.fill" size={18} color={C.red} />
      </button>
    </div>
  );
}
