// Shows changes made on other devices when the coach comes back to this tab.
// While `busy` (something on screen holds unsaved work) the refresh waits.

import { useEffect, useRef } from 'react';

import { useTeam } from '@/data/teamStore';

export function useRefreshOnReturn(busy: boolean) {
  const { refresh } = useTeam();
  const due = useRef(false);
  useEffect(() => {
    const run = () => {
      if (!due.current || busy || document.visibilityState !== 'visible') return;
      due.current = false;
      void refresh();
    };
    const back = () => { due.current = true; run(); };
    run();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [busy, refresh]);
}
