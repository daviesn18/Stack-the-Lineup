// pro-refresh: a signed-in coach's app asks us to re-read their Pro from
// RevenueCat now, instead of waiting for revenuecat-webhook.
//
// Why it exists: RevenueCat sends no webhook when signing in merges a phone's
// anonymous customer into the coach's account. Someone who bought Pro before
// 4.0, opened it signed out and then signed in had Pro in RevenueCat while
// their account here stayed Free (seen on staging 2026-12-28).
//
// The caller chooses nothing: the account is the one in their own session, and
// the answer comes from RevenueCat, so asking can't grant Pro that isn't paid
// for. Same rules as the webhook (see _shared/revenuecat.ts).
//
// Secrets: REVENUECAT_SECRET_API_KEY and REVENUECAT_ALLOW_SANDBOX, the same
// ones revenuecat-webhook uses.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { refreshEntitlement } from '../_shared/revenuecat.ts';

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });

  // verify_jwt also lets the publishable key through, so check for a real, existing coach.
  const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: userError } = await caller.auth.getUser();
  if (userError || !user) return json(401, { error: 'Not signed in' });

  const apiKey = Deno.env.get('REVENUECAT_SECRET_API_KEY');
  if (!apiKey) return json(500, { error: 'RevenueCat secrets are not set' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // The apps log in to RevenueCat with the lower-cased user id.
  const userId = user.id.toLowerCase();
  const result = await refreshEntitlement({ revenueCatId: userId, userId }, {
    apiKey,
    allowSandbox: Deno.env.get('REVENUECAT_ALLOW_SANDBOX') === 'true',
    fetch,
    apply: (args) => admin.rpc('apply_revenuecat_entitlement', args),
  });
  if (!result.ok) {
    console.error('pro-refresh:', result.detail);
    return json(result.httpStatus, { error: result.error });
  }
  console.log('pro-refresh', userId, result.outcome);
  return json(200, { outcome: result.outcome });
});
