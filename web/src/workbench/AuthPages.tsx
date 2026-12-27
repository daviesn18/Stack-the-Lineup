// Android: sign in with Apple, Google or email, make an account with an email,
// and reset a password. The web uses AuthPages.web.tsx.

import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useAuth } from '@/data/auth';
import { authMessage } from '@/data/authMessage';
import { captcha } from '@/data/botCheck';
import { createAccount, MIN_PASSWORD, resendConfirmation, signInWithEmail } from '@/data/emailAccount';
import { continueWith, type Provider } from '@/data/oauth';
import { supabase } from '@/data/supabase';
import { Body, Button, Card, Field, Notice, Page, Title, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

import { useBotCheck } from './BotCheck';
import { oauthMessage } from './oauthMessage';

/** `joining`: signing in on the way to a team invite. It opens on Create account, as the iPhone does. */
export function SignInPage({ joining = false }: { joining?: boolean }) {
  const c = usePalette();
  const [mode, setMode] = useState<'signIn' | 'create' | 'confirm'>(joining ? 'create' : 'signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const bot = useBotCheck();
  const waiting = busy || provider !== null;
  const creating = mode === 'create';
  const ready = !!email.trim() && (creating ? password.length >= MIN_PASSWORD : !!password);
  const go = (m: typeof mode) => { setMode(m); setError(null); setInfo(null); };

  async function withProvider(p: Provider) {
    setProvider(p); setError(null); setInfo(null);
    try {
      setError(oauthMessage(await continueWith(p)));
    } catch {
      setError("Couldn't open the sign-in page. Check your connection and try again.");
    } finally {
      setProvider(null);
    }
  }

  async function submit() {
    if (!ready || waiting) return;
    setBusy(true); setError(null); setInfo(null);
    const result = await (creating ? createAccount : signInWithEmail)(email, password, await bot.getToken());
    setBusy(false);
    if (result.kind === 'failed') setError(result.message);
    else if (result.kind === 'confirm') {
      if (mode === 'confirm') setError("Your email isn't confirmed yet. Open the link we sent you, then try again.");
      else go('confirm');
    }
  }

  async function resend() {
    setBusy(true); setError(null); setInfo(null);
    const failure = await resendConfirmation(email, await bot.getToken());
    setBusy(false);
    if (failure) setError(failure); else setInfo('Sent. It can take a minute to arrive.');
  }

  async function resetPassword() {
    if (!email.trim()) { setError('Enter your email first, then choose Forgot password.'); return; }
    setBusy(true); setError(null); setInfo(null);
    // The emailed link opens the web, where the new password is chosen.
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), captcha(await bot.getToken()));
    setBusy(false);
    if (error) setError(authMessage(error));
    else setInfo(`If ${email.trim()} has an account, a reset link is on its way. Choose the new password on the web, then sign in here.`);
  }

  if (mode === 'confirm') {
    // The link opens the browser. The email and password wait here, so coming back is one tap.
    return (
      <Page width={440}>
        <Title>Check your email</Title>
        <Body muted>
          {`Open the link we sent to ${email.trim()} to confirm your account, then come back here and sign in.${joining ? " You'll join the team as soon as you confirm." : ''}`}
        </Body>
        {error && <Notice kind="error">{error}</Notice>}
        {info && <Notice>{info}</Notice>}
        {bot.view}
        <Button title="I've confirmed, sign in" onPress={() => void submit()} busy={busy} disabled={waiting} />
        <Button title="Send the email again" kind="secondary" onPress={() => void resend()} disabled={waiting} />
        <Button title="Back to sign in" kind="secondary" onPress={() => go('signIn')} disabled={waiting} />
        <Body muted style={styles.footer}>
          Nothing there? Check your spam folder. If you already have an account with this email, no link is sent: go back and sign in, or reset your password.
        </Body>
      </Page>
    );
  }

  return (
    <Page width={440}>
      <View style={styles.brand}>
        <Image source={require('@/assets/images/icon.png')} style={styles.logo} accessibilityIgnoresInvertColors />
        <Title>{joining ? (creating ? 'Make a free account to join' : 'Sign in to join') : creating ? 'Create your account' : 'Stack the Lineup'}</Title>
        <Body muted style={{ textAlign: 'center' }}>
          {joining ? "A head coach invited you to their team. You'll join as soon as you're in."
            : creating ? "It's free, and works on Android, iPhone and the web." : 'Fair lineups in minutes.'}
        </Body>
      </View>
      <View style={{ gap: 10 }}>
        <ProviderButton provider="google" busy={provider === 'google'} disabled={waiting} onPress={() => void withProvider('google')} />
        <ProviderButton provider="apple" busy={provider === 'apple'} disabled={waiting} onPress={() => void withProvider('apple')} />
      </View>
      <View style={styles.or}>
        <View style={[styles.rule, { backgroundColor: c.line }]} />
        <Text style={{ color: c.muted, fontSize: 13 }}>or use your email</Text>
        <View style={[styles.rule, { backgroundColor: c.line }]} />
      </View>
      <Card>
        <Field label="Email" value={email} onChangeText={setEmail} autoComplete="email" keyboardType="email-address"
          autoCapitalize="none" autoCorrect={false} />
        <Field key={mode} label={creating ? `Password (at least ${MIN_PASSWORD} characters)` : 'Password'} value={password} onChangeText={setPassword}
          secureTextEntry autoComplete={creating ? 'new-password' : 'current-password'} onSubmitEditing={() => void submit()} />
        {bot.view}
        <Button title={creating ? 'Create account' : 'Sign in'} onPress={() => void submit()} busy={busy} disabled={!ready || waiting} />
        {!creating && <Button title="Forgot password" kind="secondary" onPress={() => void resetPassword()} disabled={waiting} />}
      </Card>
      {error && <Notice kind="error">{error}</Notice>}
      {info && <Notice>{info}</Notice>}
      <Button title={creating ? 'I already have an account' : 'Create an account'} kind="secondary"
        onPress={() => go(creating ? 'signIn' : 'create')} disabled={waiting} />
      <Body muted style={styles.footer}>Already coach on iPhone or the web? Sign in the same way to see your teams.</Body>
    </Page>
  );
}

/** Each provider's own button style, kept the same in dark mode. */
function ProviderButton({ provider, busy, disabled, onPress }: { provider: Provider; busy: boolean; disabled: boolean; onPress(): void }) {
  const apple = provider === 'apple';
  const ink = apple ? '#FFFFFF' : '#1F1F1F';
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.provider, {
        backgroundColor: apple ? '#000000' : '#FFFFFF', borderColor: '#747775', opacity: disabled && !busy ? 0.45 : pressed ? 0.8 : 1,
      }]}>
      {busy ? <ActivityIndicator color={ink} /> : (
        <>
          {apple ? <AppleLogo /> : <GoogleLogo />}
          <Text style={[styles.providerText, { color: ink }]}>Continue with {apple ? 'Apple' : 'Google'}</Text>
        </>
      )}
    </Pressable>
  );
}

const AppleLogo = () => (
  <Svg width={16} height={19} viewBox="0 0 814 1000">
    <Path fill="#fff" d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z" />
  </Svg>
);

const GoogleLogo = () => (
  <Svg width={18} height={18} viewBox="0 0 18 18">
    <Path fill="#EA4335" d="M9 3.48c1.69 0 2.83.73 3.48 1.34l2.54-2.48C13.46.89 11.43 0 9 0 5.48 0 2.44 2.02.96 4.96l2.91 2.26C4.6 5.05 6.62 3.48 9 3.48z" />
    <Path fill="#4285F4" d="M17.64 9.2c0-.74-.06-1.28-.19-1.84H9v3.34h4.96c-.1.83-.64 2.08-1.84 2.92l2.84 2.2c1.7-1.57 2.68-3.88 2.68-6.62z" />
    <Path fill="#FBBC05" d="M3.88 10.78A5.54 5.54 0 0 1 3.58 9c0-.62.11-1.22.29-1.78L.96 4.96A9.008 9.008 0 0 0 0 9c0 1.45.35 2.82.96 4.04l2.92-2.26z" />
    <Path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.84-2.2c-.76.53-1.78.9-3.12.9-2.38 0-4.4-1.57-5.12-3.74L.97 13.04C2.45 15.98 5.48 18 9 18z" />
  </Svg>
);

/** Shown after an invite or password-reset link, before anything else. */
export function SetPasswordPage() {
  const { passwordSet } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError("The two passwords don't match."); return; }
    setBusy(true); setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(error.message);
    else passwordSet();
  }

  return (
    <Page width={440}>
      <Title>Choose a password</Title>
      <Body muted>You&apos;ll use it with your email to sign in from now on.</Body>
      <Card>
        <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
        <Field label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry
          autoComplete="new-password" onSubmitEditing={save} />
        {error && <Notice kind="error">{error}</Notice>}
        <Button title="Save password" onPress={save} busy={busy} disabled={!password || !confirm} />
      </Card>
    </Page>
  );
}

/** Email links open on the web, not in the Android app, so this only says so. */
export function ConfirmPage() {
  return (
    <Page width={440}>
      <Title>Open this link on the web</Title>
      <Body muted>Sign-in links from Stack the Lineup emails open at app.stackthelineup.com.</Body>
    </Page>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: 'center', gap: 6, marginBottom: 8 },
  logo: { width: 76, height: 76, borderRadius: 18, marginBottom: 8 },
  provider: { minHeight: 48, borderRadius: 8, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  providerText: { fontSize: 16, fontWeight: '600' },
  or: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rule: { flex: 1, height: 1 },
  footer: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
});
