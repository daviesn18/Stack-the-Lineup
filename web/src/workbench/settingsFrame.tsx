// What the Settings pages share: the page header and column, and what they need
// from whatever they're shown over (the workbench, or the team list).

import { createContext, useContext, type ReactNode } from 'react';

import { CANVAS, Heading } from './controls';
import { PageHeader, SUB } from './Shell';

export interface SettingsContext {
  demo?: boolean;
  toast(text: string): void;
  /** What's half filled in and can't be saved, so leaving the page asks first. */
  setProblems(problems: string[]): void;
  /** The team was deleted, or this coach left it. */
  onGone(teamId: string): void;
  /** The open team's Roster; missing on any other team's pages. */
  openRoster?(): void;
}

const Ctx = createContext<SettingsContext | null>(null);
export const SettingsProvider = Ctx.Provider;

export function useSettings(): SettingsContext {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSettings outside Settings');
  return s;
}

/** A page: where it is in the header, its status on the right, then one column of groups. */
export function SettingsPane({ title, sub, team, right, children }: { title: string; sub: string; team?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-page" style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', background: CANVAS }}>
      <PageHeader right={right}>
        <span className="ellipsis" style={{ fontSize: 15, fontWeight: 600, minWidth: 0 }}>
          {team && <>{team}<span style={{ color: SUB, fontWeight: 400 }}> / </span></>}{title}
        </span>
      </PageHeader>
      <div className="set-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '24px 32px 56px' }}>
        <div style={{ maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <Heading title={title} sub={sub} />
          {children}
        </div>
      </div>
    </div>
  );
}
