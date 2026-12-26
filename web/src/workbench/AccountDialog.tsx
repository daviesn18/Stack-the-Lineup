// The Account dialog (team list header and the sidebar's account menu): who
// is signed in, the subscription (and where to manage it), Support (email
// with the build id), and Delete account. Deleting asks the coach to type DELETE,
// because it erases every team and can't be undone. Also the shared
// type-DELETE confirmation that Delete team uses.

import { useEffect, useState, type ReactNode } from 'react';

import { useAuth } from '@/data/auth';
import { billingFor, keepsCharging, readAccountPro, subscriptionWords, type AccountPro } from '@/data/billing';
import { startDelete, usesApple } from '@/data/deleteAccount';
import { buildLabel, openSupportEmail, SUPPORT_EMAIL } from '@/data/support';

import { Dialog, Group, HeaderButton, Row, TextInput } from './controls';
import { Icon } from './Icon';
import { useProAsk } from './pro';
import { C } from './theme';

export function AccountDialog({ onClose }: { onClose(): void }) {
  const { session } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const email = session?.user.email ?? '';
  const [pro, setPro] = useState<AccountPro | null | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    void readAccountPro().then((p) => { if (live) setPro(p); }, () => { if (live) setPro(null); });
    return () => { live = false; };
  }, []);
  const subscribed = !!pro && pro !== 'loading' && keepsCharging(billingFor(pro));

  if (confirming) {
    return (
      <ConfirmDelete title="Delete your account?" action="Delete account" onClose={() => setConfirming(false)}
        // On success the session ends and the app returns to sign-in, closing this.
        // With Sign in with Apple, the page leaves for Apple first (FinishDelete finishes it).
        run={async () => (session ? startDelete(session.user) : 'Sign in again first.')}
        notes={<>
          {subscribed && <Warning>Deleting your account doesn&apos;t cancel your Pro subscription. Cancel it first, where you subscribed, or you&apos;ll keep being charged.</Warning>}
          {usesApple(session?.user) && <p style={{ margin: '0 4px', fontSize: 14, lineHeight: 1.5 }}>Apple will ask you to confirm.</p>}
        </>}>
        This erases your sign-in ({email}) and every team you own in this account, with their rosters, lineups and game
        history, on every device. Teams kept only on your iPhone or in iCloud aren&apos;t affected. This can&apos;t be undone.
      </ConfirmDelete>
    );
  }

  return (
    <Dialog title="Account" onClose={onClose} width={520}
      footer={<span style={{ marginLeft: 'auto' }}><HeaderButton onClick={onClose}>Done</HeaderButton></span>}>
      <Group label="Signed in as">
        <Row label={email || 'Unknown'} help="To change your password, sign out and choose Forgot password.">{null}</Row>
      </Group>
      <Subscription pro={pro} />
      <Group label="Support">
        <Row label="Email support" help={`${SUPPORT_EMAIL} · ${buildLabel()}`}>
          <HeaderButton onClick={openSupportEmail}>Email us</HeaderButton>
        </Row>
      </Group>
      <Group label="Delete account">
        <Row label="Delete my account and data" help="Erases your sign-in and every team you own in this account, on every device. Teams kept only on your iPhone or in iCloud aren't affected.">
          <HeaderButton kind="danger" onClick={() => setConfirming(true)}>Delete account…</HeaderButton>
        </Row>
      </Group>
    </Dialog>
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
    return <Group label="Subscription"><Row label="Couldn't load your subscription" help="Check your connection and open Account again.">{null}</Row></Group>;
  }
  const billing = billingFor(pro);
  const words = subscriptionWords(billing);
  const manageUrl = billing.kind === 'web' || billing.kind === 'other' ? billing.manageUrl : null;
  return (
    <Group label="Subscription">
      <Row label={words.label} help={words.help}>
        {manageUrl ? <HeaderButton onClick={() => window.open(manageUrl, '_blank', 'noopener')}>Manage</HeaderButton>
          : billing.kind === 'free' && ask ? <HeaderButton kind="primary" onClick={() => ask('account')}>See Pro</HeaderButton>
            : null}
      </Row>
    </Group>
  );
}
