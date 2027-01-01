// app.stackthelineup.com/pro: the short way to buy Pro, for a coach the Android
// app sent here. Signed out, they sign in on this page first; then the paywall
// opens by itself. A coach who has Pro is told so, and where it works.

import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/data/auth';
import { forgetUpgrade, rememberUpgrade } from '@/data/pendingUpgrade';

import { SignInPage } from './AuthPages.web';
import { Icon } from './Icon';
import { ProProvider, useEntitlement, useProAsk } from './pro';
import { PrimaryButton, SecondaryButton, SUB } from './Shell';
import { AppFrame } from './TeamPages.web';
import { C } from './theme';

export function ProPage() {
  const { session, mustSetPassword } = useAuth();
  const router = useRouter();
  // Apple, Google and email links come back to the team list, which sends the coach on here.
  useEffect(() => { if (session === null) rememberUpgrade(); else if (session && !mustSetPassword) forgetUpgrade(); }, [session, mustSetPassword]);
  useEffect(() => { if (session && mustSetPassword) { rememberUpgrade(); router.replace('/set-password'); } }, [session, mustSetPassword, router]);

  if (session === undefined || mustSetPassword) return null;
  if (!session) return <SignInPage upgrading />;
  return (
    <ProProvider key={session.user.id}>
      <AppFrame width={560}><Status email={session.user.email} /></AppFrame>
    </ProProvider>
  );
}

function Status({ email }: { email: string | undefined }) {
  const router = useRouter();
  const entitlement = useEntitlement();
  const ask = useProAsk();
  const [slow, setSlow] = useState(false);

  // Once: closing the paywall leaves it closed.
  const asked = useRef(false);
  useEffect(() => {
    if (entitlement !== 'free' || asked.current) return;
    asked.current = true;
    ask?.('account');
  }, [entitlement, ask]);
  useEffect(() => {
    if (entitlement !== 'loading') return;
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, [entitlement]);

  const account = email ? ` (${email})` : '';
  const teams = <SecondaryButton height={36} onClick={() => router.replace('/')}>Your teams</SecondaryButton>;
  if (entitlement === 'loading') {
    return slow
      ? <Card icon="exclamationmark.triangle.fill" title="Couldn't check your account" text="Check your connection, then try again.">
          <PrimaryButton onClick={() => window.location.reload()}>Try again</PrimaryButton>
        </Card>
      : <div style={{ fontSize: 14, color: SUB }}>Checking your account…</div>;
  }
  if (entitlement === 'pro') {
    return (
      <Card icon="star.fill" title="You have Pro"
        text={`Pro is on this account${account}. It works in the Android app, on iPhone and iPad, and here on the web, wherever you sign in with it.`}>
        {teams}
      </Card>
    );
  }
  return (
    <Card icon="star.fill" title="Stack the Lineup Pro"
      text={`Pro goes on this account${account}, and works everywhere you sign in with it: the Android app, iPhone and iPad, and the web.`}>
      <PrimaryButton onClick={() => ask?.('account')}>See Pro</PrimaryButton>
      {teams}
    </Card>
  );
}

function Card({ icon, title, text, children }: { icon: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <div style={{ background: '#fff', borderRadius: 14, padding: '36px 28px', textAlign: 'center' }}>
      <span style={{ width: 52, height: 52, borderRadius: 14, background: 'rgba(0,122,255,0.1)', display: 'inline-grid', placeItems: 'center' }}>
        <Icon name={icon} size={24} color={C.blue} />
      </span>
      <h1 style={{ margin: '14px 0 6px', fontSize: 20, fontWeight: 700 }}>{title}</h1>
      <p style={{ margin: '0 auto 18px', maxWidth: 400, fontSize: 14, lineHeight: 1.5, color: SUB, overflowWrap: 'anywhere' }}>{text}</p>
      <div style={{ display: 'inline-flex', gap: 8 }}>{children}</div>
    </div>
  );
}
