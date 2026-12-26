// Reading the address Apple or Google sign-in comes back to in the Android app.

/** Must be on each Supabase project's list of allowed redirect URLs. */
export const OAUTH_CALLBACK = 'stackthelineup://auth/callback';

export interface OAuthCallback {
  /** Redeemed once for a session. */
  code: string | null;
  error: { code: string; description: string } | null;
}

/** Supabase puts the result in the query, and errors sometimes in the hash. */
export function parseOAuthCallback(url: string): OAuthCallback {
  const [beforeHash, hash = ''] = url.split('#', 2);
  const query = beforeHash.split('?', 2)[1] ?? '';
  let code: string | null = null;
  for (const raw of [query, hash]) {
    const p = new URLSearchParams(raw);
    if (p.get('error')) {
      return { code: null, error: { code: p.get('error_code') ?? p.get('error') ?? '', description: p.get('error_description') ?? '' } };
    }
    code ??= p.get('code');
  }
  return { code, error: null };
}
