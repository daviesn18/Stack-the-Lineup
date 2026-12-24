// A failed request to Supabase, with enough to tell "couldn't reach it" from
// "it said no". The message is what the server or the network layer reported.

export class RequestError extends Error {
  constructor(message: string, readonly status: number | undefined) {
    super(message);
  }
}

/**
 * Worth trying again later: no answer at all (0), signed-in state that couldn't
 * be refreshed (401), too slow or too busy, or a server problem. Anything else
 * is a refusal, which trying again won't change.
 */
export function canRetry(e: unknown): boolean {
  if (!(e instanceof RequestError)) return false;
  const s = e.status;
  return s === 0 || s === 401 || s === 408 || s === 429 || (s !== undefined && s >= 500);
}
