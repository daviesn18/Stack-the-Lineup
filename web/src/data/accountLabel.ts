// What settings shows for the signed-in coach, as on iPhone (AccountLabel). An
// Apple Hide My Email address means nothing to a coach, so their name shows instead.

const isAppleRelay = (email: string) => email.toLowerCase().endsWith('@privaterelay.appleid.com');

export function accountTitle(email: string | undefined, name: unknown): string {
  if (email && !isAppleRelay(email)) return email;
  if (typeof name === 'string' && name.trim()) return name.trim();
  return 'Apple Account';   // only Apple can leave out the email
}

const METHODS: Record<string, string> = { apple: 'Apple', google: 'Google', email: 'email' };

/** "Google and email", from the account's app_metadata; '' when it doesn't say. */
export function signInMethods(meta: { provider?: string; providers?: string[] } | undefined): string {
  const names = (meta?.providers ?? (meta?.provider ? [meta.provider] : [])).map((p) => METHODS[p]).filter(Boolean);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
}
