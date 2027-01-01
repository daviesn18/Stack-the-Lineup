// Settings opened from the team list, with no team open: the same page, starting
// at Account.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { Intro } from './IntroDialog';
import { ProProvider } from './pro';
import { LeaveDialog, Settings } from './SettingsScreen';
import { useLeaveGuard, type SettingsPlace } from './state';
import { C, CSS } from './theme';

export function SettingsPage() {
  const router = useRouter();
  const guard = useLeaveGuard();
  const [place, setPlace] = useState<SettingsPlace>({ page: 'account' });
  const [tour, setTour] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const { leave } = guard;
  const onPlace = (next: SettingsPlace) => {
    const same = next.page === 'team' && place.page === 'team' && next.teamId === place.teamId;
    if (same) setPlace(next); else leave(() => setPlace(next));
  };
  const onToast = useCallback((text: string) => setToast(text), []);

  return (
    <ProProvider>
      <style>{CSS}</style>
      <div className="stl" style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: C.grouped, display: 'flex' }}>
        <Settings place={place} onPlace={onPlace} onBack={() => leave(() => router.replace('/'))} backTo="your teams"
          leave={leave} setProblems={guard.setProblems} toast={onToast} onTour={() => setTour(true)} />
        {guard.pendingLeave && <LeaveDialog problems={guard.pendingLeave} onAnswer={guard.resolveLeave} />}
        {tour && <Intro forced="welcome" onClosed={() => setTour(false)} />}
        {toast && (
          <div role="status" className="pop" style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 40, background: 'rgba(28,28,30,0.94)', color: '#fff', borderRadius: 10, padding: '10px 16px', fontSize: 14 }}>{toast}</div>
        )}
      </div>
    </ProProvider>
  );
}
