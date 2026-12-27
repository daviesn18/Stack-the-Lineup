// What the sign-in pages share about the bot check. public/bot-check.js runs
// it; BotCheck.web.tsx and BotCheck.tsx show it.

export const BOT_CHECK_PAGE = 'https://app.stackthelineup.com/bot-check.html';

/** Supabase's option for the token. Nothing at all when no check ran. */
export const captcha = (token?: string) => (token ? { captchaToken: token } : {});

export type BotCheckMessage = { type: 'interactive' } | { type: 'done'; token?: string };

/** What bot-check.html tells the app, or null for anything else. */
export function readBotCheckMessage(text: string): BotCheckMessage | null {
  try {
    const m = JSON.parse(text) as { type?: unknown; token?: unknown } | null;
    if (m?.type === 'interactive') return { type: 'interactive' };
    if (m?.type === 'done') return { type: 'done', token: typeof m.token === 'string' && m.token ? m.token : undefined };
  } catch { /* not ours */ }
  return null;
}
