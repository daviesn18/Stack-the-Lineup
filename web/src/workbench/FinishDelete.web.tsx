// Back from Apple after Delete account: finishes the deletion the coach
// confirmed, or says why nothing was deleted. Over whatever page loads.

import { useEffect, useState } from 'react';

import { appleReturn } from '@/data/appleReturn';
import { finishAppleDelete } from '@/data/deleteAccount';

import { Dialog, HeaderButton } from './controls';
import { CSS } from './theme';

// One attempt per page load, however often this mounts.
let attempt: Promise<string | null> | null = null;

export function FinishDelete() {
  const [state, setState] = useState<'working' | 'done' | { error: string }>(appleReturn ? 'working' : 'done');
  useEffect(() => {
    if (!appleReturn) return;
    let live = true;
    attempt ??= finishAppleDelete(appleReturn)
      .catch(() => 'Check your connection and open Settings to see whether your account is still there.');
    void attempt.then((error) => { if (live) setState(error ? { error } : 'done'); });
    return () => { live = false; };
  }, []);

  if (state === 'done') return null;
  const working = state === 'working';
  const close = () => { if (!working) setState('done'); };
  return (
    <div className="stl">
      <style>{CSS}</style>
      <Dialog title={working ? 'Deleting your account' : "Your account wasn't deleted"} onClose={close} width={440}
        footer={<span style={{ marginLeft: 'auto' }}><HeaderButton onClick={close} disabled={working}>OK</HeaderButton></span>}>
        <p role={working ? 'status' : 'alert'} style={{ margin: '0 4px', fontSize: 14, lineHeight: 1.5 }}>
          {working ? 'This takes a moment. Keep this page open.' : state.error}
        </p>
      </Dialog>
    </div>
  );
}
