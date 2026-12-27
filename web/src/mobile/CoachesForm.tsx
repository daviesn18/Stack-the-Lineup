// Android: who coaches this team. The head coach makes and shares the invite
// link, picks what coaches can do, removes a coach or stops sharing; a coach
// who joined sees the others and can leave. The server decides all of it, as
// for the web's CoachesSection.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, View } from 'react-native';

import { signal } from '@/data/analytics';
import { useAuth } from '@/data/auth';
import { forgetTeam } from '@/data/phoneCopy';
import {
  coachDisplayName, createInvite, inviteUrl, isOwner, isShared, leaveTeam, liveLink, ownerDisplayName, removeCoach,
  ROLE_TEXT, setInviteRole, SharingError, stopSharing, type LiveLink, type TeamCoach,
} from '@/data/sharing';
import { useTeam } from '@/data/teamStore';
import { Button, Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import type { GateState, ProFeature } from '@/workbench/proGate';
import { useWorkbench } from '@/workbench/state';

import { Form, Line, proOnly, Section, Segmented, useCanSave } from './parts';

const ask = (title: string, text: string, action: string, go: () => void) =>
  Alert.alert(title, text, [{ text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: go }]);

export function CoachesForm({ gateOf, onClose }: { gateOf(f: ProFeature): GateState; onClose(): void }) {
  const w = useWorkbench();
  return (
    <Form title="Coaches" dirty={false} onClose={onClose}>
      {isOwner(w.access) ? <HeadCoach gate={gateOf('shared_teams')} /> : <JoinedCoach onClose={onClose} />}
    </Form>
  );
}

function HeadCoach({ gate }: { gate: GateState }) {
  const w = useWorkbench();
  const c = usePalette();
  const { reload } = useTeam();
  const canSave = useCanSave();
  const teamId = w.team.id;
  const access = w.access;
  const [link, setLink] = useState<LiveLink | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLink = useCallback(() => liveLink(teamId).then(setLink, (e: Error) => { setLink(null); setError(e.message); }), [teamId]);
  useEffect(() => { void loadLink(); }, [loadLink]);

  /** Makes a sharing change, then reads the team and link again so both are the server's. */
  const run = async (change: () => Promise<unknown>) => {
    if (busy || !canSave()) return;
    setBusy(true); setError(null);
    try {
      await change();
      await Promise.all([reload(), loadLink()]);
    } catch (e) {
      if (e instanceof SharingError && e.kind === 'proRequired') proOnly('Sharing a team');
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = async (token: string) => {
    const result = await Share.share({ message: `Join ${w.team.name.trim() || 'my team'} on Stack the Lineup: ${inviteUrl(token)}` });
    if (result.action === Share.sharedAction) signal('sharing.account.linkCopied');
  };
  const create = () => {
    if (gate === 'locked') { proOnly('Sharing a team'); return; }
    void run(async () => {
      setLink(await createInvite(teamId, 'editor'));
      signal('sharing.account.linkCreated');
    });
  };

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      {link === undefined ? <ActivityIndicator color={c.accent} /> : link === null ? (
        <View style={{ gap: 12 }}>
          <Text style={{ color: c.muted, fontSize: 15, lineHeight: 21 }}>
            Make a link and send it to your assistant coaches. They sign in to join, and the team shows up on their phone and computer.
          </Text>
          <Button title={gate === 'locked' ? 'Create invite link (Pro)' : 'Create invite link'} onPress={create} busy={busy} disabled={gate === 'pending'} />
        </View>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <Button title="Share invite link" onPress={() => void send(link.token)} />
            <Text style={{ color: c.muted, fontSize: 14, paddingHorizontal: 4 }}>Anyone with the link can join after they sign in. Stop sharing to turn it off.</Text>
          </View>
          <View style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 13, fontWeight: '600', paddingHorizontal: 4 }}>What coaches can do</Text>
            <Segmented label="What coaches can do" value={link.role} options={[['editor', ROLE_TEXT.editor.title], ['viewer', ROLE_TEXT.viewer.title]] as const}
              onChange={(role) => { if (role !== link.role) void run(async () => { await setInviteRole(teamId, role); signal('sharing.account.roleChanged', { role }); }); }} />
            <Text style={{ color: c.muted, fontSize: 14, paddingHorizontal: 4 }}>{ROLE_TEXT[link.role].explanation} This applies to every coach.</Text>
          </View>
        </>
      )}

      <Section title="Coaches">
        <Person first name={access.ownerName.trim() ? `${access.ownerName.trim()} (you)` : 'You'} detail="Head coach" />
        {access.coaches.map((p) => (
          <Person key={p.userId} name={coachDisplayName(p)} detail={ROLE_TEXT[p.role].title} action="Remove"
            onAction={() => ask(`Remove ${coachDisplayName(p)}?`, 'They lose access right away.', 'Remove',
              () => void run(async () => { await removeCoach(teamId, p.userId); signal('sharing.account.coachRemoved'); }))} />
        ))}
        {access.coaches.length === 0 && <Line><Text style={{ flex: 1, color: c.muted, fontSize: 15 }}>No one has joined yet.</Text></Line>}
      </Section>

      {(link || isShared(access)) && (
        <Button title="Stop sharing" kind="danger" busy={busy}
          onPress={() => ask('Stop sharing this team?', 'Every coach loses access and the link stops working. Your team and its history stay with you.', 'Stop sharing',
            () => void run(async () => { await stopSharing(teamId); signal('sharing.account.stopped'); }))} />
      )}
    </>
  );
}

function JoinedCoach({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const c = usePalette();
  const router = useRouter();
  const { session } = useAuth();
  const canSave = useCanSave();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const role = ROLE_TEXT[w.access.role === 'viewer' ? 'viewer' : 'editor'];
  const owner = ownerDisplayName(w.access);

  const leave = async () => {
    if (!canSave()) return;
    setBusy(true); setError(null);
    try {
      await leaveTeam(w.team.id);
      signal('sharing.account.left');
      onClose();
      router.replace('/');
      if (session) forgetTeam(session.user.id, w.team.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <Section title="Your access">
        <Line first>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{role.title}</Text>
            <Text style={{ color: c.muted, fontSize: 14 }}>{role.participant}</Text>
          </View>
        </Line>
      </Section>
      <Section title="Coaches">
        <Person first name={owner} detail="Head coach" />
        {w.access.coaches.map((p: TeamCoach) => <Person key={p.userId} name={coachDisplayName(p)} detail={ROLE_TEXT[p.role].title} />)}
      </Section>
      <Button title="Leave team" kind="danger" busy={busy}
        onPress={() => ask('Leave this team?', `You lose access on every device. ${owner} can invite you again.`, 'Leave team', () => void leave())} />
    </>
  );
}

function Person({ first, name, detail, action, onAction }: { first?: boolean; name: string; detail: string; action?: string; onAction?(): void }) {
  const c = usePalette();
  return (
    <Line first={first}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontSize: 16 }}>{name}</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>{detail}</Text>
      </View>
      {action && (
        <Pressable accessibilityRole="button" accessibilityLabel={`${action} ${name}`} hitSlop={14} onPress={onAction}>
          <Text style={{ color: c.danger, fontSize: 15, fontWeight: '600' }}>{action}</Text>
        </Pressable>
      )}
    </Line>
  );
}
