// Android: the app's version, its web pages, and writing to support.

import Constants from 'expo-constants';
import { Alert, Linking, Platform } from 'react-native';

import { phoneSupportMailto, SUPPORT_EMAIL } from '@/data/support';

export const SITE = 'https://www.stackthelineup.com';
export const VERSION = Constants.expoConfig?.version ?? '';

export const openLink = (url: string) => void Linking.openURL(url).catch(() => Alert.alert("Couldn't open the page", url));

export function emailSupport() {
  const phone = Platform.constants as { Release?: string; Model?: string };
  void Linking.openURL(phoneSupportMailto({ version: VERSION, android: phone.Release ?? 'unknown', model: phone.Model ?? 'unknown' }))
    .catch(() => Alert.alert('No email app', `Write to us at ${SUPPORT_EMAIL}.`));
}
