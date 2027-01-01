// Session state for the whole app, plus the coach's Pro entitlement.

import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { Platform } from 'react-native';

import { setAnalyticsUser, signal } from './analytics';
import { erase, readList, writeList } from './phoneCopy';
import { boughtHere, useProVersion } from './proChanges';
import { forgetPush } from './push';
import { arrivedVia, storedSession, supabase } from './supabase';

interface AuthState {
  /** undefined while the stored session is still loading. */
  session: Session | null | undefined;
  /** True after an invite or reset link, until the coach has set a password. */
  mustSetPassword: boolean;
  passwordSet(): void;
}

const AuthContext = createContext<AuthState>({ session: undefined, mustSetPassword: false, passwordSet: () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [mustSetPassword, setMustSetPassword] = useState(arrivedVia !== null);

  useEffect(() => {
    // Offline, a sign-in older than an hour can't be renewed and reads as no
    // session at all. The coach is still signed in: Android keeps them in until
    // the server says otherwise (SIGNED_OUT).
    const settle = async (next: Session | null) => {
      const known = next ?? (Platform.OS === 'android' ? await storedSession() : null);
      if (Platform.OS === 'android' && known) erase(known.user.id);   // nothing of an earlier coach's stays on the phone
      setSession(known);
    };
    if (Platform.OS === 'android') void storedSession().then((s) => { if (s) setSession((now) => now ?? s); });
    supabase.auth.getSession().then(({ data }) => (Platform.OS === 'web' ? setSession(data.session) : settle(data.session)));
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (Platform.OS === 'web' || next || event === 'SIGNED_OUT') setSession(next);
      else void settle(next);
      if (event === 'PASSWORD_RECOVERY') setMustSetPassword(true);
      if (event === 'SIGNED_OUT') setMustSetPassword(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session === undefined ? undefined : session?.user.id ?? null;
  useEffect(() => { if (userId !== undefined) setAnalyticsUser(userId); }, [userId]);

  return (
    <AuthContext.Provider value={{ session, mustSetPassword, passwordSet: () => setMustSetPassword(false) }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

/** Signs this browser or phone out, taking the phone's copy of the teams with it. */
export async function signOutHere(): Promise<void> {
  if (Platform.OS === 'android') {
    await forgetPush();
    erase();
  }
  await supabase.auth.signOut({ scope: 'local' });
}

/**
 * Erases the signed-in coach's account and every team it owns (the
 * delete_account database function), then signs this browser out. Returns an
 * error message, or null once the account is gone.
 */
export async function deleteAccount(): Promise<string | null> {
  const { error } = await supabase.rpc('delete_account');
  if (error) return error.message;
  signal('account.deleted');   // web only; sent before the sign-out ends the session
  await signOutHere();
  return null;
}

/**
 * Pro, from the entitlements row the database creates for every account.
 * Coaches can read it but never write it; RevenueCat's webhook does.
 */
export function useIsPro(): boolean | undefined {
  const { session } = useAuth();
  const userId = session?.user.id;
  const version = useProVersion();
  const [loaded, setLoaded] = useState<{ userId: string; isPro: boolean } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    supabase.from('entitlements').select('is_pro, expires_at').maybeSingle().then(({ data, error }) => {
      if (!live) return;
      if (Platform.OS === 'android') {
        // Offline, the last answer stands (until the day it runs out).
        if (error) data = readList<NonNullable<typeof data>>(userId, 'pro');
        else writeList(userId, 'pro', data);
      }
      const expired = data?.expires_at ? new Date(data.expires_at) < new Date() : false;
      setLoaded({ userId, isPro: !!data?.is_pro && !expired });
    });
    return () => { live = false; };
  }, [userId, version]);
  if (boughtHere(userId)) return true;
  // Only trust a result loaded for the user who is signed in now.
  return userId && loaded?.userId === userId ? loaded.isPro : undefined;
}
