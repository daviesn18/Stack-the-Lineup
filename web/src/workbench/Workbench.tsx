// Android: a team's screens. The web uses Workbench.web.tsx.

import { TeamScreens } from '@/mobile/TeamScreens';

import { WorkbenchProvider } from './state';

export function Workbench({ demo }: { demo?: boolean }) {
  return (
    <WorkbenchProvider>
      <TeamScreens demo={demo} />
    </WorkbenchProvider>
  );
}
