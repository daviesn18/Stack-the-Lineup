import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';

import { TeamProvider, useTeam } from '@/data/teamStore';
import { plainError } from '@/mobile/connection';
import { Button, Loading, Notice, Page } from '@/ui/kit';
import { Workbench } from '@/workbench/Workbench';

export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <TeamProvider teamId={id}>
      <TeamPage />
    </TeamProvider>
  );
}

function TeamPage() {
  const router = useRouter();
  const { data, loadError, reload } = useTeam();
  const [retrying, setRetrying] = useState(false);
  if (loadError) {
    return (
      <Page>
        <Notice kind="error">Couldn&apos;t open this team: {Platform.OS === 'web' ? loadError : plainError(loadError)}</Notice>
        {Platform.OS !== 'web' && (
          <Button title="Try again" busy={retrying}
            onPress={() => { setRetrying(true); void reload().finally(() => setRetrying(false)); }} />
        )}
        <Button title="Back to teams" kind="secondary" onPress={() => router.replace('/')} />
      </Page>
    );
  }
  if (!data) return <Loading />;
  return <Workbench />;
}
