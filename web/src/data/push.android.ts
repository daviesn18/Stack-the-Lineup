// Notifications for shared teams on Android: "Sam finalized the lineup",
// "Jo joined". The database decides who hears about what and the push Worker
// sends it (docs/merge5-push-design.md); the app only registers this phone and
// opens the team when a notification is tapped.
//
// Needs google-services.json from the Firebase project. Without it there is no
// token, so nothing is registered and the coach is never asked.

import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { supabase } from './supabase';

const CHANNEL = 'team-updates';   // also in app.json and the Worker
const ASKED = 'stl.push.asked';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let current: string | null = null;

async function phoneToken(): Promise<string | null> {
  try {
    const { data } = await Notifications.getDevicePushTokenAsync();
    return typeof data === 'string' && data ? data : null;
  } catch {
    return null;
  }
}

/** The one kind of notification the app has, as listed in the phone's settings. */
const createChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Team updates', importance: Notifications.AndroidImportance.HIGH });

async function register(token: string): Promise<void> {
  current = token;
  await createChannel();
  await supabase.rpc('register_device_token', {
    p_token: token, p_platform: 'android', p_apns_env: 'production', p_app_version: Constants.expoConfig?.version ?? '',
  });
}

/** Registers this phone for the signed-in coach, and opens the team a tapped notification is about. */
export function usePush(userId: string | null | undefined): void {
  const router = useRouter();
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void Notifications.getPermissionsAsync().then(async ({ granted }) => {
      const token = granted ? await phoneToken() : null;
      if (live && token) await register(token);
    }).catch(() => {});
    const renewed = Notifications.addPushTokenListener(({ data }) => {
      if (typeof data === 'string' && data !== current) void register(data).then(undefined, () => {});
    });
    return () => { live = false; renewed.remove(); };
  }, [userId]);

  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!userId || !tapped) return;
    const team = tapped.notification.request.content.data?.teamID;
    void Notifications.clearLastNotificationResponseAsync();   // or it opens again at the next launch
    if (typeof team === 'string' && team) router.navigate({ pathname: '/team/[id]', params: { id: team } });
  }, [userId, tapped, router]);
}

/** On a shared team, where there's something to hear about: asks once, ever. */
export async function askForPush(): Promise<void> {
  try {
    if (localStorage.getItem(ASKED)) return;
    const token = await phoneToken();
    if (!token) return;
    localStorage.setItem(ASKED, '1');
    // Android only shows its question once a channel exists.
    await createChannel();
    const { granted } = await Notifications.requestPermissionsAsync();
    if (granted) await register(token);
  } catch { /* the team still works without notifications */ }
}

/** Before signing out, so the next coach on this phone doesn't get this one's. Never holds up the sign-out for long. */
export async function forgetPush(): Promise<void> {
  const token = current;
  if (!token) return;
  current = null;
  await Promise.race([
    supabase.rpc('unregister_device_token', { p_token: token }).then(undefined, () => {}),
    new Promise((done) => setTimeout(done, 3000)),
  ]);
}
