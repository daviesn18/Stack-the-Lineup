// Android: Settings, one place for everything, in the iPhone's order: you, your
// teams, then help. Each team's own settings are on its page here, and they
// save as the coach goes.
//
// Any team can be changed without switching to it: the open team's pages use
// the copy the coach is working on, and any other team is loaded for its pages.

import { useRouter } from 'expo-router';
import { ChevronRight, CircleUserRound, CirclePlus, FileDown, Lightbulb, Mail, UserPlus } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, View } from 'react-native';

import { accountTitle } from '@/data/accountLabel';
import { signal } from '@/data/analytics';
import { useAuth } from '@/data/auth';
import { forgetTeam, readList } from '@/data/phoneCopy';
import { isOwner } from '@/data/sharing';
import { SUPPORT_EMAIL } from '@/data/support';
import { TeamProvider, useTeam, type TeamData } from '@/data/teamStore';
import { Button, Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { useSettingsTeams, type ListedTeam } from '@/workbench/useSettingsTeams';

import { AccountPage, DeleteAccountPage } from './AccountPage';
import { emailSupport, openLink, policyUrl, VERSION } from './appLinks';
import { plainError, saveErrorText } from './connection';
import { NewTeamForm } from './NewTeamForm';
import { Line, Section, useBusy } from './parts';
import { useMobileGate } from './pro';
import { QuickTipsPage } from './QuickTips';
import { Group, NavRow, Pane, SettingsNavProvider, useSettingsNav, type SettingsNav, type SettingsRoute } from './settingsFrame';
import { TeamPages } from './TeamSettings';

interface Shown { route: SettingsRoute; y: number }
const LIST: Shown = { route: { page: 'list' }, y: 0 };

export function Settings({ path = [], open, demo, demoTeams, onClose, onOpenTeam, onImport }: {
  /** Starts on a page, with the list one step back. */
  path?: SettingsRoute[];
  /** The team the coach is working on, if Settings opened over one. */
  open?: TeamData;
  demo?: boolean;
  /** Development only: made-up teams to list beside the open one. */
  demoTeams?: TeamData[];
  onClose(): void;
  onOpenTeam(id: string): void;
  onImport(): void;
}) {
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id;
  const [known] = useState(() => (userId && !demo ? readList<ListedTeam[]>(userId, 'teams') : null));
  const list = useSettingsTeams({ open, known, demo, demoTeams });
  const gateOf = useMobileGate(demo);
  const [stack, setStack] = useState<Shown[]>(() => [LIST, ...path.map((route) => ({ route, y: 0 }))]);
  const [problems, setProblems] = useState<string[]>([]);
  const [held, setHeld] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const y = useRef(0);
  const openId = open?.team.id;
  const { route, y: scrollY } = stack[stack.length - 1];
  const { forget } = list;

  /** Runs now, or after the coach agrees to drop what couldn't be saved. */
  const leave = (run: () => void) => {
    if (held) return;
    if (!problems.length) { run(); return; }
    Alert.alert('Leave without saving this?', `${problems.join(' ')} Everything else is saved.`, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: run },
    ]);
  };
  const back = () => leave(() => {
    if (stack.length === 1) { onClose(); return; }
    y.current = stack[stack.length - 2].y;
    setStack((s) => s.slice(0, -1));
  });
  const push = (next: SettingsRoute) => leave(() => {
    const at = y.current;
    y.current = 0;
    setStack((s) => [...s.slice(0, -1), { ...s[s.length - 1], y: at }, { route: next, y: 0 }]);
  });

  const onGone = useCallback((id: string) => {
    if (id === openId) { onClose(); router.dismissTo('/'); }
    else { forget(id); y.current = 0; setStack([LIST]); }
    if (userId) forgetTeam(userId, id);
  }, [openId, onClose, forget, userId, router]);

  const nav: SettingsNav = {
    push, back, done: () => leave(onClose), canGoBack: stack.length > 1, scrollY, onScrolled: (at) => { y.current = at; },
    setProblems, problems, setHeld, saveError: saveError && saveErrorText(saveError), dismissSaveError: () => setSaveError(null), onGone, gateOf, demo,
  };

  return (
    <Modal animationType="slide" onRequestClose={back} statusBarTranslucent navigationBarTranslucent>
      <SettingsNavProvider value={nav}>
        {'teamId' in route ? (route.teamId === openId
          ? <TeamPages key={route.teamId} page={route.page} />
          : (
            <TeamProvider key={route.teamId} teamId={route.teamId} demo={demoTeams?.find((t) => t.team.id === route.teamId)} onSaveError={setSaveError}>
              <OtherTeam page={route.page} onSeen={list.seen} />
            </TeamProvider>
          ))
          : route.page === 'account' ? <AccountPage />
            : route.page === 'deleteAccount' ? <DeleteAccountPage />
              : route.page === 'tips' ? <QuickTipsPage />
                : route.page === 'add' ? <AddTeamPage onImport={onImport} />
                  : route.page === 'newTeam' ? (
                    <Pane title="New team">
                      <NewTeamForm onCreated={(id) => { signal('team.created', { teamCount: list.teams.length + 1 }); onOpenTeam(id); }} />
                    </Pane>
                  ) : <ListPage list={list} open={open} />}
      </SettingsNavProvider>
    </Modal>
  );
}

/** A team that isn't the open one, loaded for its settings. */
function OtherTeam({ page, onSeen }: { page: Parameters<typeof TeamPages>[0]['page']; onSeen(d: TeamData): void }) {
  const c = usePalette();
  const { data, loadError, reload } = useTeam();
  const [busy, run] = useBusy();
  useEffect(() => { if (data) onSeen(data); }, [data, onSeen]);
  if (data) return <TeamPages page={page} />;
  return (
    <Pane title="Team">
      {loadError ? (
        <>
          <Notice kind="error">Couldn&apos;t open this team. {plainError(loadError)}</Notice>
          <Button title="Try again" busy={busy} onPress={() => run(reload)} />
        </>
      ) : <ActivityIndicator color={c.accent} />}
    </Pane>
  );
}

// MARK: - The list

function ListPage({ list, open }: { list: ReturnType<typeof useSettingsTeams>; open?: TeamData }) {
  const c = usePalette();
  const nav = useSettingsNav();
  const { session } = useAuth();
  const user = session?.user;
  const me = useMemo(() => {
    // On a team, the coach goes by the name they use there.
    const here = open && (isOwner(open.access) ? open.team.coachName : open.access.myName);
    return here?.trim() || accountTitle(user?.email, user?.user_metadata?.full_name);
  }, [open, user]);
  return (
    <Pane title="Settings">
      <Section>
        <Line first onPress={() => nav.push({ page: 'account' })} label={`${me}. Account, Pro and sign out`}>
          <CircleUserRound size={36} strokeWidth={1.5} color={c.accent} />
          <View style={{ flex: 1, paddingVertical: 4 }}>
            <Text numberOfLines={1} style={{ color: c.ink, fontSize: 17, fontWeight: '600' }}>{me}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>Account, Pro and sign out</Text>
          </View>
          <ChevronRight size={20} color={c.muted} />
        </Line>
      </Section>

      <Section title="Teams">
        {list.teams.map((t, i) => {
          const whose = t.sharedBy ? `Shared by ${t.sharedBy}` : 'Head coach';
          const sub = t.id === open?.team.id ? `${whose}. Open now.` : whose;
          return (
            <Line key={t.id} first={i === 0} onPress={() => nav.push({ page: 'team', teamId: t.id })} label={`${t.name || 'Untitled team'}. ${sub}`}>
              <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: `#${t.colorHex}`, borderWidth: 1, borderColor: c.line }} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16 }}>{t.name || 'Untitled team'}</Text>
                <Text numberOfLines={1} style={{ color: c.muted, fontSize: 14 }}>{sub}</Text>
              </View>
              <ChevronRight size={20} color={c.muted} />
            </Line>
          );
        })}
        {list.loading && <Line first={!list.teams.length}><ActivityIndicator color={c.accent} /><Text style={{ color: c.muted, fontSize: 15 }}>Loading your teams…</Text></Line>}
        {list.failed && <Line first={!list.teams.length}><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>Couldn&apos;t load your other teams. Check your connection and open Settings again.</Text></Line>}
        <NavRow first={!list.teams.length && !list.loading && !list.failed} icon={CirclePlus} title="Add a team" detail="Start fresh, join one or import a file" color={c.accent} onPress={() => nav.push({ page: 'add' })} />
      </Section>

      <Section title="Help">
        <NavRow first icon={Lightbulb} title="Quick tips" onPress={() => nav.push({ page: 'tips' })} />
        <NavRow icon={Mail} title="Contact support" detail={SUPPORT_EMAIL} chevron={false} onPress={emailSupport} />
      </Section>

      <Section title="About">
        <NavRow first title="Privacy policy" chevron={false} onPress={() => openLink(policyUrl('privacy'))} />
        <NavRow title="Terms of use" chevron={false} onPress={() => openLink(policyUrl('terms'))} />
      </Section>
      <Text style={{ color: c.muted, fontSize: 13, textAlign: 'center' }}>Stack the Lineup {VERSION}</Text>
    </Pane>
  );
}

// MARK: - Add a team

function AddTeamPage({ onImport }: { onImport(): void }) {
  const c = usePalette();
  const nav = useSettingsNav();
  return (
    <Pane title="Add a team">
      <Group title="Your own team" note="A team file ends in .stlteam. Export one from Backup and delete on any team.">
        <NavRow first icon={CirclePlus} title="Start a new team" onPress={() => nav.push({ page: 'newTeam' })} />
        <NavRow icon={FileDown} title="Import a team file" onPress={onImport} />
      </Group>
      <Section title="Join a team">
        <Line first>
          <UserPlus size={21} color={c.accent} />
          <Text style={{ flex: 1, color: c.ink, fontSize: 16, lineHeight: 22 }}>Open the invite link your head coach sent you. The team shows up here once you join.</Text>
        </Line>
      </Section>
    </Pane>
  );
}
