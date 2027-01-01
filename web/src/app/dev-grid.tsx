// Development-only preview of the workbench on the design handoff's made-up
// team, held in memory (nothing is read from or written to Supabase). Renders
// nothing in production builds. /dev-grid?new=1 opens a brand-new, empty team.

import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { TeamProvider } from '@/data/teamStore';
import { demoTeam, newDemoTeam, otherDemoTeams } from '@/dev/demoTeam';
import { Workbench } from '@/workbench/Workbench';

export default function DevGrid() {
  const isNew = useLocalSearchParams<{ new?: string }>().new === '1';
  const demo = useMemo(() => (isNew ? newDemoTeam() : demoTeam()), [isNew]);
  const others = useMemo(() => otherDemoTeams(), []);
  if (!__DEV__) return null;
  return (
    <TeamProvider teamId="DEMO" demo={demo}>
      <Workbench demo demoTeams={others} />
    </TeamProvider>
  );
}
