// Shared by the web's and Android's invite pages.

import { forgetInvite, inviteFromAccount, METADATA_KEY } from './pendingInvite';
import { supabase } from './supabase';

/** Joined, declined, or the link no longer works: forget it here and on the account. */
export async function settleInvite() {
  forgetInvite();
  const { data } = await supabase.auth.getSession();
  if (inviteFromAccount(data.session?.user.user_metadata)) {
    await supabase.auth.updateUser({ data: { [METADATA_KEY]: null } });
  }
}

/** The name Apple or Google gave the account, as a starting point. */
export function accountName(meta: Record<string, unknown> | undefined): string {
  const n = meta?.full_name ?? meta?.name;
  return typeof n === 'string' ? n.trim() : '';
}
