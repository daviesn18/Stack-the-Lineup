// Android: the app's settings, laid out like the iPhone's. The account (with
// Sign out and Delete account), Pro, help, and about. Opens from the team list
// and the Players tab.

import type { User } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { ChevronRight, CircleUserRound, Star } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, View } from 'react-native';

import { accountTitle, signInMethods } from '@/data/accountLabel';
import { signOutHere, useAuth } from '@/data/auth';
import { billingFor, keepsCharging, readAccountPro, subscriptionWords, type AccountPro } from '@/data/billing';
import { usesApple } from '@/data/deleteAccount';
import { deleteOnPhone } from '@/data/deleteOnPhone';
import { hasUnsaved } from '@/data/lineupSync';
import { copiedTeams, readTeam } from '@/data/phoneCopy';
import { phoneSupportMailto, SUPPORT_EMAIL } from '@/data/support';
import { Button, Field, Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

import { plainError } from './connection';
import { Form, Line, Section, useBusy } from './parts';
import { QuickTipsForm } from './QuickTips';

const SITE = 'https://www.stackthelineup.com';
const VERSION = Constants.expoConfig?.version ?? '';

const openLink = (url: string) => void Linking.openURL(url).catch(() => Alert.alert("Couldn't open the page", url));

function emailSupport() {
  const phone = Platform.constants as { Release?: string; Model?: string };
  void Linking.openURL(phoneSupportMailto({ version: VERSION, android: phone.Release ?? 'unknown', model: phone.Model ?? 'unknown' }))
    .catch(() => Alert.alert('No email app', `Write to us at ${SUPPORT_EMAIL}.`));
}

/** Signing out erases the phone's copy, so say so first when it holds changes nobody else has. */
function confirmSignOut(userId: string | undefined) {
  const waiting = userId ? copiedTeams(userId).map((id) => readTeam(userId, id)).filter((s) => s && hasUnsaved(s)).length : 0;
  const [title, text, action] = waiting
    ? ['Lineup changes not sent yet', "This phone has lineup changes that haven't been saved to your account. Signing out loses them. Connect first to keep them.", 'Sign out anyway']
    : ['Sign out on this phone?', 'Your teams stay in your account. Sign back in anytime to get them back.', 'Sign out'];
  Alert.alert(title, text, [
    { text: waiting ? 'Stay signed in' : 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: () => void signOutHere() },
  ]);
}

export function SettingsForm({ onClose }: { onClose(): void }) {
  const c = usePalette();
  const { session } = useAuth();
  const [open, setOpen] = useState<'tips' | 'delete' | null>(null);
  const [pro, setPro] = useState<AccountPro | null | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    void readAccountPro().then((p) => { if (live) setPro(p); }, () => { if (live) setPro(null); });
    return () => { live = false; };
  }, []);
  const billing = pro && pro !== 'loading' ? billingFor(pro) : null;
  const words = billing?.kind === 'free' ? { label: 'Free', help: "Pro isn't sold in the Android app yet." } : billing && subscriptionWords(billing);
  const manage = billing && (billing.kind === 'web' || billing.kind === 'other') ? billing.manageUrl : null;
  const user = session?.user;
  const methods = signInMethods(user?.app_metadata);
  const close = () => setOpen(null);

  return (
    <>
      <Form title="Settings" dirty={false} onClose={onClose}>
        <Section title="Account">
          <Line first>
            <CircleUserRound size={26} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{accountTitle(user?.email, user?.user_metadata?.full_name)}</Text>
              {!!methods && <Text style={{ color: c.muted, fontSize: 14 }}>Signed in with {methods}</Text>}
            </View>
          </Line>
          <Row title="Sign out" color={c.accent} onPress={() => confirmSignOut(user?.id)} />
          <Row title="Delete account" color={c.danger} onPress={() => setOpen('delete')} />
        </Section>

        <Section title="Subscription">
          <Line first>
            <Star size={24} color={c.accent} fill={billing && billing.kind !== 'free' ? c.accent : 'none'} />
            {pro === 'loading' ? <ActivityIndicator color={c.accent} /> : (
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{words?.label ?? "Couldn't load your subscription"}</Text>
                <Text style={{ color: c.muted, fontSize: 14 }}>{words?.help ?? 'Check your connection and open Settings again.'}</Text>
              </View>
            )}
          </Line>
          {manage && <Row title="Manage" color={c.accent} onPress={() => openLink(manage)} />}
        </Section>

        <Section title="Help and support">
          <Row first title="Quick tips" onPress={() => setOpen('tips')} />
          <Row title="Email support" detail={SUPPORT_EMAIL} onPress={emailSupport} />
        </Section>

        <Section title="About">
          <Line first><Text style={{ flex: 1, color: c.ink, fontSize: 16 }}>Version</Text><Text style={{ color: c.muted, fontSize: 15 }}>{VERSION}</Text></Line>
          <Row title="Privacy policy" onPress={() => openLink(`${SITE}/privacy`)} />
          <Row title="Terms of use" onPress={() => openLink(`${SITE}/terms`)} />
        </Section>
      </Form>
      {open === 'tips' && <QuickTipsForm onClose={close} />}
      {open === 'delete' && user && <DeleteAccountForm user={user} who={accountTitle(user?.email, user?.user_metadata?.full_name)} subscribed={!!billing && keepsCharging(billing)} onClose={close} />}
    </>
  );
}

function DeleteAccountForm({ user, who, subscribed, onClose }: { user: User; who: string; subscribed: boolean; onClose(): void }) {
  const [typed, setTyped] = useState('');
  const [busy, run] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE';
  // On success the session ends and the app goes to sign-in, taking this with it.
  const go = () => run(async () => {
    setError(null);
    try {
      const failed = await deleteOnPhone(user);
      if (failed) setError(plainError(failed));
    } catch (e) {
      setError(plainError((e as Error).message));
    }
  });
  return (
    <Form title="Delete account" dirty={false} onClose={busy ? () => {} : onClose}>
      <Body>This erases your sign-in ({who}) and every team you own in this account, with their rosters, lineups and game history, on every device. This can&apos;t be undone.</Body>
      <Body>Assistants lose the teams you shared with them. Teams other coaches shared with you stay with them.</Body>
      {subscribed && <Notice kind="warn">Deleting your account doesn&apos;t cancel your Pro subscription. Cancel it first, where you subscribed, or you&apos;ll keep being charged.</Notice>}
      {usesApple(user) && <Body>Apple will ask you to confirm.</Body>}
      <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} placeholder="DELETE" autoCapitalize="characters" autoCorrect={false} editable={!busy} />
      {error && <Notice kind="error">Couldn&apos;t delete your account. {error}</Notice>}
      <Button title="Delete account" kind="danger" onPress={go} busy={busy} disabled={!ready} />
    </Form>
  );
}

function Body({ children }: { children: ReactNode }) {
  const c = usePalette();
  return <Text style={{ color: c.ink, fontSize: 16, lineHeight: 23, paddingHorizontal: 4 }}>{children}</Text>;
}

function Row({ first, title, detail, color, onPress }: { first?: boolean; title: string; detail?: string; color?: string; onPress(): void }) {
  const c = usePalette();
  return (
    <Line first={first} onPress={onPress} label={detail ? `${title}, ${detail}` : title}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: color ?? c.ink, fontSize: 16 }}>{title}</Text>
        {detail && <Text style={{ color: c.muted, fontSize: 14 }}>{detail}</Text>}
      </View>
      {!color && <ChevronRight size={20} color={c.muted} />}
    </Line>
  );
}
