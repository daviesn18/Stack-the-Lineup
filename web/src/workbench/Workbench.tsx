// Android: a team's screens. The web uses Workbench.web.tsx.

import type { TeamData } from '@/data/teamStore';
import { TeamScreens } from '@/mobile/TeamScreens';

import { WorkbenchProvider } from './state';

export function Workbench({ demo, demoTeams }: { demo?: boolean; demoTeams?: TeamData[] }) {
  return (
    <WorkbenchProvider>
      <TeamScreens demo={demo} demoTeams={demoTeams} />
    </WorkbenchProvider>
  );
}
