// Firefox の chrome API はコールバックが必要な場合がある。
// ページ内のスクリプトでも、Promise を返す browser API があればそちらを使う。
export function webext(): typeof chrome {
  const env = globalThis as typeof globalThis & { browser?: typeof chrome };
  return env.browser?.runtime?.id ? env.browser : env.chrome;
}
