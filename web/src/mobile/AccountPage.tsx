// Android: the Account page in Settings. Who's signed in, Pro, signing out and
// deleting the account.

import type { User } from '@supabase/supabase-js';
import { CircleUserRound, Star } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { accountTitle, signInMethods } from '@/data/accountLabel';
import { signOutHere, useAuth } from '@/data/auth';
import { androidSubscriptionWords, billingFor, keepsCharging, readAccountPro, type AccountPro } from '@/data/billing';
import { usesApple } from '@/data/deleteAccount';
import { deleteOnPhone } from '@/data/deleteOnPhone';
import { hasUnsaved } from '@/data/lineupSync';
import { copiedTeams, readTeam } from '@/data/phoneCopy';
import { playAvailable } from '@/data/playBilling';
import { useProVersion } from '@/data/proChanges';
import { Button, Field, Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

import { openLink } from './appLinks';
import { plainError } from './connection';
import { Body, Line, proOnly, Section, useBusy } from './parts';
import { Group, NavRow, Pane, useSettingsNav } from './settingsFrame';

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

/** Who's signed in, and their subscription: undefined until it's known, null when it couldn't be read. */
function useAccount() {
  const { session } = useAuth();
  const version = useProVersion();
  const [pro, setPro] = useState<AccountPro | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void readAccountPro().then((p) => { if (live) setPro(p); }, () => { if (live) setPro(null); });
    return () => { live = false; };
  }, [version]);
  const user = session?.user;
  return { user, who: accountTitle(user?.email, user?.user_metadata?.full_name), billing: pro && billingFor(pro), loading: pro === undefined };
}

export function AccountPage() {
  const c = usePalette();
  const nav = useSettingsNav();
  const { user, who, billing, loading } = useAccount();
  const words = billing && androidSubscriptionWords(billing, playAvailable);
  const manage = words?.manageUrl;
  const methods = signInMethods(user?.app_metadata);

  return (
    <Pane title="Account">
      <Section>
        <Line first>
          <CircleUserRound size={26} color={c.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{who}</Text>
            {!!methods && <Text style={{ color: c.muted, fontSize: 14 }}>Signed in with {methods}</Text>}
          </View>
        </Line>
      </Section>
      <Section title="Pro">
        <Line first>
          <Star size={24} color={c.accent} fill={billing && billing.kind !== 'free' ? c.accent : 'none'} />
          {loading ? <ActivityIndicator color={c.accent} /> : (
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{words?.label ?? "Couldn't load your subscription"}</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>{words?.help ?? 'Check your connection and open Account again.'}</Text>
            </View>
          )}
        </Line>
        {billing?.kind === 'free' && playAvailable && <NavRow title="See what's in Pro" color={c.accent} chevron={false} onPress={() => proOnly('account')} />}
        {manage && <NavRow title="Manage subscription" color={c.accent} chevron={false} onPress={() => openLink(manage)} />}
      </Section>
      {user && (
        <>
          <Section><NavRow first title="Sign out" color={c.accent} chevron={false} onPress={() => confirmSignOut(user.id)} /></Section>
          <Group note="Erases your sign-in and everything saved to it, on every device.">
            <NavRow first title="Delete account" color={c.danger} chevron={false} onPress={() => nav.push({ page: 'deleteAccount' })} />
          </Group>
        </>
      )}
    </Pane>
  );
}

export function DeleteAccountPage() {
  const { user, who, billing } = useAccount();
  return user ? <DeleteAccount user={user} who={who} subscribed={!!billing && keepsCharging(billing)} /> : null;
}

function DeleteAccount({ user, who, subscribed }: { user: User; who: string; subscribed: boolean }) {
  const { setHeld } = useSettingsNav();
  const [typed, setTyped] = useState('');
  const [busy, run] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE';
  // On success the session ends and the app goes to sign-in, taking this with it.
  const go = () => run(async () => {
    setError(null);
    setHeld(true);
    try {
      const failed = await deleteOnPhone(user);
      if (failed) setError(plainError(failed));
    } catch (e) {
      setError(plainError((e as Error).message));
    } finally {
      setHeld(false);
    }
  });
  return (
    <Pane title="Delete account">
      <Body>This erases your sign-in ({who}) and every team you own in this account, with their rosters, lineups and game history, on every device. This can&apos;t be undone.</Body>
      <Body>Assistants lose the teams you shared with them. Teams other coaches shared with you stay with them.</Body>
      {subscribed && <Notice kind="warn">Deleting your account doesn&apos;t cancel your Pro subscription. Cancel it first, where you subscribed, or you&apos;ll keep being charged.</Notice>}
      {usesApple(user) && <Body>Apple will ask you to confirm.</Body>}
      <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} placeholder="DELETE" autoCapitalize="characters" autoCorrect={false} editable={!busy} />
      {error && <Notice kind="error">Couldn&apos;t delete your account. {error}</Notice>}
      <Button title="Delete account" kind="danger" onPress={go} busy={busy} disabled={!ready} />
    </Pane>
  );
}
