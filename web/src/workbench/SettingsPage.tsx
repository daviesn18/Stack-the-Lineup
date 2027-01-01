// Android: Settings opens over the team list (TeamPages.tsx) or a team.
// The web uses SettingsPage.web.tsx.

import { Redirect } from 'expo-router';

export function SettingsPage() {
  return <Redirect href="/" />;
}
