// Android: where Apple and Google sign-in come back to the app. Usually on
// screen only for a moment; it stays only to explain a sign-in that failed.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { finishOAuth, isConfirming } from '@/data/oauth';
import { Button, Loading, Notice, Page, Title } from '@/ui/kit';

import { oauthMessage } from './oauthMessage';

export function CallbackPage() {
  const router = useRouter();
  const { code, error, error_code, error_description } = useLocalSearchParams<Record<string, string>>();
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    // Apple confirming a deletion: Settings, underneath, is waiting for it.
    if (isConfirming()) {
      if (router.canGoBack()) router.back(); else router.replace('/');
      return;
    }
    let live = true;
    void finishOAuth({
      code: code ?? null,
      error: error ? { code: error_code ?? error, description: error_description ?? '' } : null,
    }).then((e) => {
      if (!live) return;
      const message = oauthMessage(e);
      if (message) setFailed(message); else router.replace('/');
    });
    return () => { live = false; };
  }, [code, error, error_code, error_description, router]);

  if (!failed) return <Loading />;
  return (
    <Page width={440}>
      <Title>Sign-in didn&apos;t finish</Title>
      <Notice kind="error">{failed}</Notice>
      <Button title="Back to sign in" onPress={() => router.replace('/')} />
    </Page>
  );
}
