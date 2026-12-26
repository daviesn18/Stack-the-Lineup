// Android: an assistant coach opens the head coach's invite link. The same
// steps as the web's JoinPage.web.tsx: signed out, they sign in first and then
// join straight away; signed in, they see who invited them and choose.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { signal } from '@/data/analytics';
import { useAuth } from '@/data/auth';
import { accountName, settleInvite } from '@/data/joinInvite';
import { isHandedOff, rememberInvite } from '@/data/pendingInvite';
import { acceptInvite, inviteToken, previewInvite, ROLE_TEXT, type InvitePreview } from '@/data/sharing';
import { Body, Button, Card, Field, Loading, Notice, Page, Title, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

import { SignInPage } from './AuthPages';

type Phase = { kind: 'loading' } | { kind: 'ready'; preview: InvitePreview } | { kind: 'invalid' } | { kind: 'failed'; message: string };

export function JoinPage({ token: raw }: { token: string | undefined }) {
  const { session } = useAuth();
  const token = inviteToken(raw);
  const [signedOutHere, setSignedOutHere] = useState(false);
  if (session === null && !signedOutHere) setSignedOutHere(true);
  // Kept for after Apple or Google sign-in, which can come back to the team list instead.
  useEffect(() => { if (session === null && token) rememberInvite(token); }, [session, token]);

  if (session === undefined) return <Loading />;
  if (!token) return <Invalid />;
  if (!session) {
    return <SignInPage intro={{ title: 'Sign in to join', text: "A head coach invited you to their team. You'll join as soon as you're signed in." }} />;
  }
  return <SignedIn key={token} token={token} defaultName={accountName(session.user.user_metadata)} auto={isHandedOff(token) || signedOutHere} />;
}

function SignedIn({ token, defaultName, auto }: { token: string; defaultName: string; auto: boolean }) {
  const router = useRouter();
  const c = usePalette();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [name, setName] = useState(defaultName);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => previewInvite(token).then((preview) => {
    if (!preview) void settleInvite();
    setPhase(preview ? { kind: 'ready', preview } : { kind: 'invalid' });
  }, (e: Error) => setPhase({ kind: 'failed', message: e.message })), [token]);
  useEffect(() => { void load(); }, [load]);

  const join = async (p: InvitePreview) => {
    setJoining(true); setError(null);
    try {
      const id = p.isMember ? p.teamId : await acceptInvite(token, name.trim());
      await settleInvite();
      if (!id) { setPhase({ kind: 'invalid' }); return; }
      if (!p.isMember) signal('sharing.account.joined', { role: p.role, via: auto ? 'afterSignIn' : 'link' });
      router.replace({ pathname: '/team/[id]', params: { id } });
    } catch (e) {
      setError((e as Error).message);
      setJoining(false);
    }
  };

  // Back from signing in: join without another tap.
  const autoJoined = useRef(false);
  useEffect(() => {
    if (!auto || autoJoined.current || phase.kind !== 'ready') return;
    autoJoined.current = true;
    void join(phase.preview);
  });

  if (phase.kind === 'loading') return <Loading />;
  if (phase.kind === 'invalid') return <Invalid />;
  if (phase.kind === 'failed') {
    return (
      <Page width={440}>
        <Title>Couldn&apos;t open the invite</Title>
        <Notice kind="error">{phase.message}</Notice>
        <Button title="Try again" onPress={() => { setPhase({ kind: 'loading' }); void load(); }} />
        <Button title="Your teams" kind="secondary" onPress={() => router.replace('/')} />
      </Page>
    );
  }

  const p = phase.preview;
  const owner = p.ownerName.trim() || 'A head coach';
  return (
    <Page width={440}>
      <Body muted>{p.isMember ? "You're on this team" : `${owner} invited you to coach`}</Body>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 14, height: 40, borderRadius: 3, backgroundColor: `#${p.colorHex}` }} />
        <View style={{ flex: 1 }}><Title>{p.teamName || 'Untitled team'}</Title></View>
      </View>
      {!p.isMember && (
        <Card>
          <Text style={{ color: c.ink, fontSize: 16, lineHeight: 23 }}>
            <Text style={{ fontWeight: '700' }}>{ROLE_TEXT[p.role].title}. </Text>{ROLE_TEXT[p.role].participant}
          </Text>
          <Field label="Your name" value={name} onChangeText={setName} placeholder="Coach name" autoComplete="name" />
          <Body muted style={{ fontSize: 14, lineHeight: 20 }}>{`${owner} and the other coaches see this.`}</Body>
        </Card>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <Button title={p.isMember ? 'Open team' : 'Join team'} busy={joining} onPress={() => void join(p)} />
      <Button title="Not now" kind="secondary" disabled={joining} onPress={() => { void settleInvite(); router.replace('/'); }} />
    </Page>
  );
}

function Invalid() {
  const router = useRouter();
  const { session } = useAuth();
  return (
    <Page width={440}>
      <Title>This invite link doesn&apos;t work</Title>
      <Body muted>It may have been replaced, or the team stopped sharing. Ask the head coach to send you a new link.</Body>
      <Button title={session ? 'Your teams' : 'Sign in'} onPress={() => router.replace('/')} />
    </Page>
  );
}
