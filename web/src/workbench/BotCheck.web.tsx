// The bot check on the web's sign-in pages. Android uses BotCheck.tsx.

import { useCallback, useRef, useState } from 'react';

type Run = (el: HTMLElement, onInteractive?: () => void) => Promise<string | null>;
const run = () => (window as unknown as { stlBotCheck?: Run }).stlBotCheck;

let loading: Promise<void> | null = null;
function load(): Promise<void> {
  if (run()) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/bot-check.js';
    s.onload = () => resolve();
    s.onerror = () => { loading = null; s.remove(); reject(new Error('bot-check.js')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** `getToken` before each email request; `view` goes above the button, empty unless there's a box to tick. */
export function useBotCheck() {
  const box = useRef<HTMLDivElement>(null);
  const [interactive, setInteractive] = useState(false);
  const getToken = useCallback(async (): Promise<string | undefined> => {
    try {
      await load();
      return (box.current && await run()?.(box.current, () => setInteractive(true))) || undefined;
    } catch {
      return undefined; // Supabase says so if it needed one.
    } finally {
      setInteractive(false);
    }
  }, []);
  // Out of the form's flow until there's a box, so it adds no gap.
  return { getToken, view: <div ref={box} style={interactive ? undefined : { position: 'absolute', width: 300, pointerEvents: 'none' }} /> };
}
