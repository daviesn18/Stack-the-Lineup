// Settings: one page for everything, in place of the side menu. The list on the
// left is you, your teams, then help, in the same order as on iPhone; the page
// beside it saves as you go. In a narrow window the list sits above the page.
//
// Any team can be changed without switching to it: the open team's pages use
// the workbench's own copy, and any other team is loaded just for its pages.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { accountTitle } from '@/data/accountLabel';
import { signal } from '@/data/analytics';
import { useAuth } from '@/data/auth';
import { isOwner, ownerDisplayName } from '@/data/sharing';
import { buildLabel, openSupportEmail } from '@/data/support';
import { listTeams } from '@/data/teams';
import { TeamProvider, useTeam, type TeamData } from '@/data/teamStore';

import { AccountPage } from './AccountPage';
import { Group, HeaderButton, Question, Row } from './controls';
import { Icon } from './Icon';
import { NewTeamDialog } from './NewTeamDialog';
import { SettingsPane, SettingsProvider, type SettingsContext } from './settingsFrame';
import { SUB } from './Shell';
import { useWorkbench, type SettingsPlace, type SettingsSection } from './state';
import { TeamPages } from './TeamSettingsPages';
import { C } from './theme';

interface ListedTeam { id: string; name: string; colorHex: string; sharedBy: string | null; coachCount: number }

const listed = (d: TeamData): ListedTeam => ({
  id: d.team.id, name: d.team.name, colorHex: d.team.colorHex,
  sharedBy: isOwner(d.access) ? null : ownerDisplayName(d.access), coachCount: d.access.coaches.length,
});

export interface SettingsProps {
  place: SettingsPlace;
  onPlace(place: SettingsPlace): void;
  onBack(): void;
  backTo: string;
  /** Runs now, or after the coach agrees to drop what couldn't be saved. */
  leave(run: () => void): void;
  setProblems(problems: string[]): void;
  toast(text: string): void;
  onTour(): void;
  /** The team open in the workbench, if Settings was opened over one. */
  open?: TeamData;
  openRoster?(): void;
  demo?: boolean;
  /** Development only: made-up teams to list beside the open one. */
  demoTeams?: TeamData[];
}

/** Settings over the workbench. */
export function SettingsScreen({ demo, demoTeams }: { demo?: boolean; demoTeams?: TeamData[] }) {
  const w = useWorkbench();
  const { data } = useTeam();
  return (
    <Settings place={w.settingsPlace} onPlace={w.openSettings} onBack={w.closeSettings} backTo={w.team.name || 'your team'}
      leave={w.leave} setProblems={w.setSettingsProblems} toast={w.showToast} onTour={() => w.setIntro('welcome')}
      open={data!} openRoster={() => w.go('roster')} demo={demo} demoTeams={demoTeams} />
  );
}

export function Settings({ place, onPlace, onBack, backTo, leave, setProblems, toast, onTour, open, openRoster, demo, demoTeams }: SettingsProps) {
  const router = useRouter();
  const [fetched, setFetched] = useState<ListedTeam[] | null>(null);
  const [listError, setListError] = useState(false);
  // The open team and any other that's been visited, as they are now: the list was read once.
  const [live, setLive] = useState<Record<string, ListedTeam>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const openId = open?.team.id;

  useEffect(() => {
    if (demo) return;
    let on = true;
    listTeams().then((t) => { if (on) setFetched(t); }, () => { if (on) setListError(true); });
    return () => { on = false; };
  }, [demo]);

  const teams = useMemo(() => {
    const all = fetched ?? (demoTeams ?? []).map(listed);
    const mine = open ? listed(open) : null;
    const list = mine && !all.some((t) => t.id === mine.id) ? [mine, ...all] : all;
    return list.map((t) => (t.id === mine?.id ? mine : live[t.id] ?? t));
  }, [fetched, demoTeams, open, live]);

  const seen = useCallback((d: TeamData) => {
    const t = listed(d);
    setLive((l) => (JSON.stringify(l[t.id]) === JSON.stringify(t) ? l : { ...l, [t.id]: t }));
  }, []);

  const onGone = useCallback((id: string) => {
    if (id === openId) { router.replace('/'); return; }
    setFetched((t) => t?.filter((x) => x.id !== id) ?? t);
    onPlace(openId ? { page: 'team', teamId: openId, section: 'team' } : { page: 'account' });
    toast('Team removed');
  }, [openId, onPlace, router, toast]);

  const isOpenTeam = place.page === 'team' && place.teamId === openId;
  const context = useMemo<SettingsContext>(() => ({
    demo, toast, setProblems, onGone, ...(isOpenTeam && openRoster ? { openRoster } : {}),
  }), [demo, toast, setProblems, onGone, isOpenTeam, openRoster]);

  // Stacked in a narrow window, the page is below the list: bring it into view.
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef(place);
  useEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    if (window.matchMedia(NARROW).matches) page.current?.scrollIntoView({ block: 'start' });
  }, [place]);

  return (
    <SettingsProvider value={context}>
      <div className="set-root" style={{ flex: 1, display: 'flex', minWidth: 0, minHeight: 0 }}>
        <SettingsList teams={teams} loading={!fetched && !listError && !demo} failed={listError} place={place} onPlace={onPlace}
          onBack={onBack} backTo={backTo} onTour={onTour} open={open} />
        <div ref={page} className="set-main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {saveError && (
            <div role="alert" style={{ background: 'rgba(255,59,48,0.09)', color: C.red, fontSize: 14, padding: '8px 20px', display: 'flex', gap: 12, borderBottom: C.hair }}>
              <span style={{ flex: 1 }}>{saveError}</span>
              <button className="h-link" onClick={() => setSaveError(null)} style={{ color: C.blue }}>Dismiss</button>
            </div>
          )}
          {place.page === 'account' && <AccountPage leave={leave} />}
          {place.page === 'add' && <AddTeamPage teamCount={teams.length} leave={leave} />}
          {place.page === 'team' && (isOpenTeam
            ? <TeamPages key={place.teamId} section={place.section} />
            : (
              <TeamProvider key={place.teamId} teamId={place.teamId} demo={demoTeams?.find((t) => t.team.id === place.teamId)} onSaveError={setSaveError}>
                <OtherTeam section={place.section} onSeen={seen} />
              </TeamProvider>
            ))}
        </div>
      </div>
    </SettingsProvider>
  );
}

const NARROW = '(max-width: 760px)';

/** A team that isn't the open one, loaded for its settings. */
function OtherTeam({ section, onSeen }: { section: SettingsSection; onSeen(d: TeamData): void }) {
  const { data, loadError } = useTeam();
  useEffect(() => { if (data) onSeen(data); }, [data, onSeen]);
  if (data) return <TeamPages section={section} />;
  return <SettingsPane title={loadError ? "Couldn't open this team" : 'Loading…'} sub={loadError ?? ''}>{null}</SettingsPane>;
}

// MARK: - The list

function SettingsList({ teams, loading, failed, place, onPlace, onBack, backTo, onTour, open }: {
  teams: ListedTeam[]; loading: boolean; failed: boolean; place: SettingsPlace; onPlace(p: SettingsPlace): void;
  onBack(): void; backTo: string; onTour(): void; open?: TeamData;
}) {
  const { session } = useAuth();
  const user = session?.user;
  // On a team, the coach goes by the name they use there.
  const teamName = open && (isOwner(open.access) ? open.team.coachName : open.access.myName);
  const me = teamName?.trim() || (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) || accountTitle(user?.email, null);
  const initials = me.split(/\s+/).map((x: string) => x.charAt(0)).join('').slice(0, 2).toUpperCase();
  // One team's pages are listed at a time: the one being looked at, else the open one.
  const expanded = place.page === 'team' ? place.teamId : open?.team.id;

  return (
    <nav aria-label="Settings" className="set-list"
      style={{ width: 272, flexShrink: 0, background: '#F2F2F7', borderRight: '1px solid rgba(60,60,67,0.12)', padding: '16px 12px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
      <button className="h-link" onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 4px', fontSize: 14, fontWeight: 500, color: C.blue, minWidth: 0 }}>
        <Icon name="chevron.left" size={16} color={C.blue} /><span className="ellipsis">Back to {backTo}</span>
      </button>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.01em', padding: '18px 10px 12px' }}>Settings</div>

      <Item on={place.page === 'account'} onClick={() => onPlace({ page: 'account' })} title={me} sub="Account, Pro and sign out"
        lead={<span style={{ width: 30, height: 30, borderRadius: 15, background: 'rgba(60,60,67,0.75)', color: '#fff', fontSize: 11, fontWeight: 600, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{initials}</span>} />

      <Label>Teams</Label>
      {teams.map((t) => {
        const section = place.page === 'team' && place.teamId === t.id ? place.section : null;
        const go = (s: SettingsSection) => onPlace({ page: 'team', teamId: t.id, section: s });
        const sub: [SettingsSection, string][] = [['fair', 'Fair play'], ['pitch', 'Pitch counts'], ['coaches', 'Coaches'], ['backup', t.sharedBy ? 'Backup and leave' : 'Backup and delete']];
        return (
          <div key={t.id}>
            <Item on={section === 'team'} onClick={() => go('team')} title={t.name || 'Untitled team'} sub={t.sharedBy ? `Shared by ${t.sharedBy}` : 'Head coach'}
              lead={<span style={{ width: 12, height: 12, margin: '0 2px', borderRadius: 6, background: `#${t.colorHex}`, flexShrink: 0, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.08)' }} />} />
            {expanded === t.id && sub.map(([id, label]) => (
              <Item key={id} on={section === id} onClick={() => go(id)} title={label} indent count={id === 'coaches' && t.coachCount ? t.coachCount : undefined} />
            ))}
          </div>
        );
      })}
      {loading && <div style={{ fontSize: 13, color: SUB, padding: '8px 10px 8px 36px' }}>Loading your other teams…</div>}
      {failed && <div role="alert" style={{ fontSize: 13, color: SUB, padding: '8px 10px' }}>Couldn&apos;t load your other teams. Check your connection and open Settings again.</div>}
      <Item on={place.page === 'add'} onClick={() => onPlace({ page: 'add' })} title="Add a team" blue lead={<Icon name="plus.circle" size={16} color={C.blue} />} />

      <Label>Help</Label>
      <Item onClick={onTour} title="Welcome tour" lead={<Icon name="lightbulb" size={16} color={SUB} />} />
      <Item onClick={openSupportEmail} title="Contact support" lead={<Icon name="envelope" size={16} color={SUB} />} />
      <div style={{ marginTop: 'auto', padding: '24px 10px 0', fontSize: 12, color: SUB }}>{buildLabel()}</div>
    </nav>
  );
}

function Label({ children }: { children: string }) {
  return <div style={{ fontSize: 12, fontWeight: 600, color: SUB, padding: '18px 10px 6px' }}>{children}</div>;
}

function Item({ title, sub, lead, on, onClick, indent, count, blue }: {
  title: string; sub?: string; lead?: ReactNode; on?: boolean; onClick(): void; indent?: boolean; count?: number; blue?: boolean;
}) {
  return (
    <button onClick={onClick} aria-current={on ? 'page' : undefined} className={on ? '' : 'h-rail'}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 36, padding: indent ? '6px 10px 6px 36px' : '6px 10px', borderRadius: 8, textAlign: 'left',
        background: on ? '#fff' : 'transparent', boxShadow: on ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
      }}>
      {lead}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="ellipsis" style={{ display: 'block', fontSize: 14, fontWeight: 500, color: blue ? C.blue : undefined }}>{title}</span>
        {sub && <span className="ellipsis" style={{ display: 'block', fontSize: 12, color: SUB }}>{sub}</span>}
      </span>
      {count !== undefined && <span className="num" style={{ fontSize: 12, color: SUB }}>{count}</span>}
    </button>
  );
}

// MARK: - Add a team

function AddTeamPage({ teamCount, leave }: { teamCount: number; leave(run: () => void): void }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  return (
    <SettingsPane title="Add a team" sub="Start one here, bring one over, or join another coach's.">
      <Group label="Your own team">
        <Row label="Start a new team" help="Name it, then add your players.">
          <HeaderButton kind="primary" onClick={() => setCreating(true)}>New team</HeaderButton>
        </Row>
        <Row label="Import a team file" help="A team file ends in .stlteam. Export one from Backup and delete on any team.">
          <HeaderButton onClick={() => leave(() => router.push('/import'))}>Import…</HeaderButton>
        </Row>
      </Group>
      <Group label="Join a team">
        <Row label="Open the invite link your head coach sent you" help="The team shows up here once you join.">{null}</Row>
      </Group>
      {creating && (
        <NewTeamDialog onClose={() => setCreating(false)}
          onCreated={(id) => { signal('team.created', { teamCount: teamCount + 1 }); router.replace({ pathname: '/team/[id]', params: { id } }); }} />
      )}
    </SettingsPane>
  );
}

// MARK: - Leaving

/** Leaving with something half filled in, which is the only thing that isn't saved. */
export function LeaveDialog({ problems, onAnswer }: { problems: string[]; onAnswer(discard: boolean): void }) {
  return (
    <Question title="Leave without saving this?" action="Leave" cancel="Keep editing" onCancel={() => onAnswer(false)} onConfirm={() => onAnswer(true)}>
      {problems.join(' ')} Everything else is saved.
    </Question>
  );
}
