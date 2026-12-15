import type { SocialAuthor } from '../lib/social';

export type PublicPost = { author: SocialAuthor; text: string; postedAt?: string };
export const field = (value: unknown, limit = 300) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

// 公開 API にはログイン情報を付けず、転送も許可しない。
// タイムラインや保存一覧、リアクションの履歴は取得しない。
export async function api(url: string, signal: AbortSignal, body?: Record<string, unknown>) {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal,
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });

  if (!response.ok || Number(response.headers.get('content-length')) > 2_000_000) return;
  return response.json();
}
