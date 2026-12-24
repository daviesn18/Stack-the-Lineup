// Browser features the shared code relies on that Android's JavaScript engine
// doesn't have. Imported first by supabase.ts, before anything uses them:
//
//   * localStorage: the open lineup per team, and a waiting invite.
//   * crypto.randomUUID: ids for new teams and players.
//   * crypto.getRandomValues / subtle.digest: the one-time sign-in code
//     (PKCE), and hashing the coach's id for analytics.

import 'expo-sqlite/localStorage/install';

import * as ExpoCrypto from 'expo-crypto';

const existing = globalThis.crypto as Partial<Crypto> | undefined;

const ALGORITHMS: Record<string, ExpoCrypto.CryptoDigestAlgorithm> = {
  'SHA-256': ExpoCrypto.CryptoDigestAlgorithm.SHA256,
};

const subtle = {
  digest(algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> {
    const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
    const known = ALGORITHMS[name.toUpperCase()];
    if (!known) return Promise.reject(new Error(`${name} isn't supported here`));
    return ExpoCrypto.digest(known, data);
  },
};

Object.defineProperty(globalThis, 'crypto', {
  configurable: true,
  value: {
    getRandomValues: existing?.getRandomValues?.bind(existing) ?? ExpoCrypto.getRandomValues,
    randomUUID: existing?.randomUUID?.bind(existing) ?? ExpoCrypto.randomUUID,
    subtle: existing?.subtle ?? subtle,
  },
});
