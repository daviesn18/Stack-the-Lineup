// Android: account and team settings open from the team list (TeamPages.tsx).
// The web uses SettingsPage.web.tsx.

import { Redirect } from 'expo-router';

export function SettingsPage() {
  return <Redirect href="/" />;
}
