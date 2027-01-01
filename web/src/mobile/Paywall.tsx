// Android: the Pro paywall, over whatever screen opened it, and the one place
// that keeps Google Play billing set up for the signed-in coach. Same features,
// words and signals as the iPhone and the web.

import { BookUser, ClipboardList, History, Layers, Star, Target, Users, Zap, type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { setAnalyticsTier, signal } from '@/data/analytics';
import { useAuth, useIsPro } from '@/data/auth';
import { offerWords } from '@/data/billing';
import { buyPro, loadPlayOffer, playAvailable, restorePro, startBilling, type PlayOffer, type PlayResult } from '@/data/playBilling';
import { recheckProOnReturn } from '@/data/proChanges';
import { Button, Notice, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';
import { PAYWALL_GROUPS, type ProFeature } from '@/workbench/proGate';

import { openLink, policyUrl } from './appLinks';
import { Form, Line, Section } from './parts';
import { setPaywall, usePaywall } from './paywallStore';

const ICONS: Record<string, LucideIcon> = {
  autofill: Zap, player_preferences: Star, lineup_template: Layers, pdf_export: BookUser,
  shared_teams: Users, game_history: History, pitch_tracking: Target,
};

export function Paywall() {
  const { session, mustSetPassword } = useAuth();
  const userId = session?.user.id;
  const isPro = useIsPro();
  const source = usePaywall();

  useEffect(() => { if (userId && playAvailable) startBilling(userId); }, [userId]);
  useEffect(() => { setAnalyticsTier(isPro === undefined ? null : isPro ? 'pro' : 'free'); }, [isPro]);
  // Not for a coach who already has Pro: there's nothing for them to come back with.
  useEffect(() => (userId && !isPro ? recheckProOnReturn() : undefined), [userId, isPro]);
  // Turning Pro closes it, and so does signing out.
  useEffect(() => { if (source && (isPro || !userId)) setPaywall(null); }, [source, isPro, userId]);

  if (!source || !userId || isPro || mustSetPassword) return null;
  return <Page key={userId} source={source} userId={userId} />;
}

type Busy = 'buying' | 'restoring' | null;

function Page({ source, userId }: { source: ProFeature; userId: string }) {
  const c = usePalette();
  // undefined while loading, null when there's nothing to sell.
  const [offer, setOffer] = useState<PlayOffer | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const lead = PAYWALL_GROUPS.flatMap((g) => g.features).find((f) => f.id === source);

  useEffect(() => { signal('paywall.shown', { source }); }, [source]);
  useEffect(() => {
    let live = true;
    loadPlayOffer(userId).then((o) => { if (live) setOffer(o); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [userId, attempt]);

  const close = () => {
    if (busy) return;
    signal('paywall.dismissed', { source });
    setPaywall(null);
  };
  const say = (r: PlayResult) => {
    if (r.kind === 'pending') setNotice({ kind: 'info', text: 'Your payment is waiting for approval. Pro turns on by itself once it goes through.' });
    else if (r.kind === 'nothing') setNotice({ kind: 'info', text: 'No Pro purchase found for this Google account or this Stack the Lineup account.' });
    else if (r.kind === 'failed') setNotice({ kind: 'error', text: r.message });
  };
  const run = async (what: Exclude<Busy, null>, work: () => Promise<PlayResult>) => {
    setBusy(what); setNotice(null);
    const r = await work();
    setBusy(null);
    say(r);
    return r;
  };
  const buy = async (o: PlayOffer) => {
    signal('purchase.started', { source });
    const r = await run('buying', () => buyPro(userId, o));
    signal(r.kind === 'pro' ? 'purchase.completed' : r.kind === 'cancelled' ? 'purchase.cancelled' : r.kind === 'pending' ? 'purchase.pending' : 'purchase.failed', { source });
  };

  const words = offer && offerWords(offer, 'play');
  return (
    <Form title="Stack the Lineup Pro" dirty={false} onClose={close}>
      {lead && <Text style={{ color: c.ink, fontSize: 20, fontWeight: '700', textAlign: 'center' }}>{lead.title} is part of Pro</Text>}

      <View style={{ gap: 10 }}>
        {failed ? (
          <>
            <Notice kind="error">Couldn&apos;t load the price. Check your connection and that you&apos;re signed in to the Play Store.</Notice>
            <Button title="Try again" onPress={() => { setFailed(false); setOffer(undefined); setAttempt((n) => n + 1); }} />
          </>
        ) : offer === null ? <Notice>Pro can&apos;t be bought here right now. Please try again later.</Notice> : (
          <>
            <Button title={words?.button ?? 'Loading…'} busy={busy === 'buying'} disabled={!offer || !!busy} onPress={() => { if (offer) void buy(offer); }} />
            {words && <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{words.line}</Text>}
          </>
        )}
        {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}
      </View>

      {PAYWALL_GROUPS.map((g) => (
        <Section key={g.title} title={g.title}>
          {g.features.map((f, i) => {
            const Icon = ICONS[f.id] ?? ClipboardList;
            return (
              <Line key={f.id} first={i === 0}>
                <Icon size={22} color={c.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>{f.title}</Text>
                  <Text style={{ color: c.muted, fontSize: 14, lineHeight: 19 }}>{f.text.replace('one click', 'one tap')}</Text>
                </View>
              </Line>
            );
          })}
        </Section>
      ))}

      <Section>
        <Line first onPress={busy ? undefined : () => void run('restoring', () => restorePro(userId))}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.accent, fontSize: 16 }}>{busy === 'restoring' ? 'Checking…' : 'Restore purchase'}</Text>
            <Text style={{ color: c.muted, fontSize: 14, lineHeight: 19 }}>Already Pro on an iPhone or iPad? Open the app there and sign in with this account once, then tap here.</Text>
          </View>
        </Line>
      </Section>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24 }}>
        {([['Terms of use', 'terms'], ['Privacy policy', 'privacy']] as const).map(([title, page]) => (
          <Pressable key={page} accessibilityRole="link" hitSlop={12} onPress={() => openLink(policyUrl(page))}>
            <Text style={{ color: c.accent, fontSize: 14 }}>{title}</Text>
          </Pressable>
        ))}
      </View>
    </Form>
  );
}
