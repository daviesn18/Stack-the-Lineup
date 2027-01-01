// Settings › Account: who is signed in, Pro (and where to manage it), sign out
// here, and Delete account. Deleting asks the coach to type DELETE, because it
// erases every team and can't be undone. Also the shared type-DELETE
// confirmation that Delete team uses.

import { useEffect, useState, type ReactNode } from 'react';

import { accountTitle, signInMethods } from '@/data/accountLabel';
import { signOutHere, useAuth } from '@/data/auth';
import { billingFor, keepsCharging, readAccountPro, subscriptionWords, type AccountPro } from '@/data/billing';
import { startDelete, usesApple } from '@/data/deleteAccount';

import { Dialog, Group, HeaderButton, Row, TextInput } from './controls';
import { Icon } from './Icon';
import { useProAsk } from './pro';
import { SettingsPane, useSettings } from './settingsFrame';
import { C } from './theme';

export function AccountPage({ leave }: { leave(run: () => void): void }) {
  const { session } = useAuth();
  const { demo } = useSettings();
  const [confirming, setConfirming] = useState(false);
  const user = session?.user;
  const email = accountTitle(user?.email, user?.user_metadata?.full_name);
  const methods = signInMethods(user?.app_metadata);
  const [pro, setPro] = useState<AccountPro | null | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    void readAccountPro().then((p) => { if (live) setPro(p); }, () => { if (live) setPro(null); });
    return () => { live = false; };
  }, []);
  const subscribed = !!pro && pro !== 'loading' && keepsCharging(billingFor(pro));

  return (
    <SettingsPane title="Account" sub="You, on every device.">
      <Group label="You">
        <Row label="Signed in as" help={demo ? 'Demo team' : email}>{null}</Row>
        {methods && (
          <Row label="Sign-in method" help={`${methods.charAt(0).toUpperCase()}${methods.slice(1)}.${/email/.test(methods) ? ' To change your password, sign out and choose Forgot password.' : ''}`}>{null}</Row>
        )}
      </Group>
      <Subscription pro={pro} />
      <Group label="This browser">
        <Row label="Sign out" help="Your teams stay in your account.">
          <HeaderButton disabled={demo} onClick={() => leave(() => { void signOutHere(); })}>Sign out</HeaderButton>
        </Row>
      </Group>
      <Group label="Delete account">
        <Row label="Delete my account and data" help="Erases your sign-in and every team you own in this account, on every device. Teams kept only on your iPhone or in iCloud aren't affected.">
          <HeaderButton kind="danger" disabled={demo} onClick={() => setConfirming(true)}>Delete account…</HeaderButton>
        </Row>
      </Group>
      {confirming && (
        <ConfirmDelete title="Delete your account?" action="Delete account" onClose={() => setConfirming(false)}
          // On success the session ends and the app returns to sign-in, closing this.
          // With Sign in with Apple, the page leaves for Apple first (FinishDelete finishes it).
          run={async () => (user ? startDelete(user) : 'Sign in again first.')}
          notes={<>
            {subscribed && <Warning>Deleting your account doesn&apos;t cancel your Pro subscription. Cancel it first, where you subscribed, or you&apos;ll keep being charged.</Warning>}
            {usesApple(user) && <p style={{ margin: '0 4px', fontSize: 14, lineHeight: 1.5 }}>Apple will ask you to confirm.</p>}
          </>}>
          This erases your sign-in ({email}) and every team you own in this account, with their rosters, lineups and game
          history, on every device. Teams kept only on your iPhone or in iCloud aren&apos;t affected. This can&apos;t be undone.
        </ConfirmDelete>
      )}
    </SettingsPane>
  );
}

/**
 * "Type DELETE to confirm" for something that can't be undone. `run` returns
 * an error message to show, or null when it worked (the caller then navigates
 * away or the app does).
 */
export function ConfirmDelete({ title, action, children, notes, run, onClose }: {
  title: string; action: string; children: ReactNode; notes?: ReactNode; run(): Promise<string | null>; onClose(): void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE' && !busy;

  const go = async () => {
    if (!ready) return;
    setBusy(true); setError(null);
    const failed = await run();
    if (failed) { setBusy(false); setError(failed); }
  };

  return (
    <Dialog title={title} onClose={busy ? () => {} : onClose} width={520}
      footer={<span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
        <HeaderButton onClick={onClose} disabled={busy}>Cancel</HeaderButton>
        <HeaderButton kind="danger" onClick={() => void go()} disabled={!ready}>{busy ? 'Deleting…' : action}</HeaderButton>
      </span>}>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <p style={{ margin: '0 4px', fontSize: 14, lineHeight: 1.5 }}>{children}</p>
        {notes}
        <Group label="Confirm">
          <Row label="Type DELETE to confirm"><TextInput value={typed} onChange={setTyped} placeholder="DELETE" label="Type DELETE to confirm" autoFocus width={160} /></Row>
        </Group>
        {error && (
          <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 8, background: 'rgba(255,59,48,0.08)', color: C.red, fontSize: 13, lineHeight: 1.4 }}>
            <Icon name="exclamationmark.triangle.fill" size={15} color={C.red} style={{ marginTop: 1 }} />
            <span>Nothing was deleted: {error}</span>
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <div role="note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 8, background: 'rgba(255,149,0,0.12)', fontSize: 14, lineHeight: 1.5 }}>
      <Icon name="exclamationmark.triangle.fill" size={15} color={C.orange} style={{ marginTop: 3 }} />
      <span>{children}</span>
    </div>
  );
}

function Subscription({ pro }: { pro: AccountPro | null | 'loading' }) {
  const ask = useProAsk();
  if (pro === 'loading') return null;
  if (pro === null) {
    return <Group label="Pro"><Row label="Couldn't load your subscription" help="Check your connection and open Settings again.">{null}</Row></Group>;
  }
  const billing = billingFor(pro);
  const words = subscriptionWords(billing);
  const manageUrl = billing.kind === 'web' || billing.kind === 'play_store' || billing.kind === 'other' ? billing.manageUrl : null;
  return (
    <Group label="Pro">
      <Row label={words.label} help={words.help}>
        {manageUrl ? <HeaderButton onClick={() => window.open(manageUrl, '_blank', 'noopener')}>Manage subscription</HeaderButton>
          : billing.kind === 'free' && ask ? <HeaderButton kind="primary" onClick={() => ask('account')}>See Pro</HeaderButton>
            : null}
      </Row>
    </Group>
  );
}
