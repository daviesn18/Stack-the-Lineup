import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { AuthProvider, useAuth } from '@/data/auth';
import { markLanded, resetLanding } from '@/data/landing';
import { usePush } from '@/data/push';
import { Paywall } from '@/mobile/Paywall';
import { registerPrintouts } from '@/print/openPdf';
import { Loading } from '@/ui/kit';
import { FinishDelete } from '@/workbench/FinishDelete';

export default function RootLayout() {
  useEffect(registerPrintouts, []);
  return (
    <AuthProvider>
      <StatusBar style="auto" />
      <Routes />
      <FinishDelete />
      <Paywall />
    </AuthProvider>
  );
}

/**
 * Signed out: only sign-in. Arrived from an invite or reset email: only
 * set-password. Otherwise the app. A blocked route falls back to the first
 * screen whose guard is on (redirectTo needs SDK 58).
 */
function Routes() {
  const { session, mustSetPassword } = useAuth();
  const pathname = usePathname();
  usePush(session === undefined || mustSetPassword ? undefined : session?.user.id ?? null);
  // See data/landing: being inside the app ends the landing; signing out resets it.
  useEffect(() => {
    if (session === null) resetLanding();
    else if (session && (pathname.startsWith('/team/') || pathname === '/import' || pathname === '/settings')) markLanded();
  }, [session, pathname]);
  if (session === undefined) return <Loading />;
  const signedIn = !!session && !mustSetPassword;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="import" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="team/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && mustSetPassword}>
        <Stack.Screen name="set-password" />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      {/* Email links: open signed in or out; the page moves on once the link is used. */}
      <Stack.Screen name="auth/confirm" />
      {/* Android: Apple and Google sign-in come back to the app here. */}
      <Stack.Screen name="auth/callback" />
      {/* Invite links (Merge 4): signed out, the page signs the coach in first. */}
      <Stack.Screen name="join/[token]" />
      {/* The short way to buy Pro on the web: signed out, the page signs the coach in first. */}
      <Stack.Screen name="pro" />
      {/* Development-only preview on a made-up in-memory team (renders nothing in production). */}
      <Stack.Protected guard={__DEV__}>
        <Stack.Screen name="dev-grid" />
      </Stack.Protected>
    </Stack>
  );
}
