// The bot check on Android's sign-in page: the website's bot-check.html in a
// web view that stays out of sight unless there's a box to tick. The web uses
// BotCheck.web.tsx.

import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { BOT_CHECK_PAGE, readBotCheckMessage } from '@/data/botCheck';

/** The page gives up after 15 seconds; this covers the page itself not loading. */
const GIVE_UP_MS = 20_000;

/** `getToken` before each email request; `view` goes above the button. */
export function useBotCheck() {
  const [attempt, setAttempt] = useState(0); // 0: no check running
  const [interactive, setInteractive] = useState(false);
  const pending = useRef<{ resolve(token?: string): void; timer: ReturnType<typeof setTimeout> } | null>(null);
  const count = useRef(0);

  const finish = useCallback((token?: string) => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    clearTimeout(p.timer);
    setAttempt(0);
    setInteractive(false);
    p.resolve(token);
  }, []);

  const getToken = useCallback(() => new Promise<string | undefined>((resolve) => {
    finish();
    pending.current = { resolve, timer: setTimeout(() => finish(), GIVE_UP_MS) };
    setAttempt(++count.current);
  }), [finish]);

  useEffect(() => () => finish(), [finish]);

  const view = attempt > 0 ? (
    <View style={interactive ? styles.shown : styles.hidden} pointerEvents={interactive ? 'auto' : 'none'}
      importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}>
      <WebView key={attempt} source={{ uri: BOT_CHECK_PAGE }} style={styles.page} scrollEnabled={false}
        onMessage={(e) => {
          const m = readBotCheckMessage(e.nativeEvent.data);
          if (m?.type === 'done') finish(m.token);
          else if (m) {
            if (pending.current) clearTimeout(pending.current.timer);
            setInteractive(true);
          }
        }}
        onError={() => finish()} onHttpError={() => finish()} />
    </View>
  ) : null;
  return { getToken, view };
}

const styles = StyleSheet.create({
  shown: { height: 72 },
  hidden: { position: 'absolute', left: 0, right: 0, height: 72, opacity: 0 },
  page: { backgroundColor: 'transparent' },
});
