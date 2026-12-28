import { webext } from './extension';
import type { ShareSource } from './mcp-remote-index';

export type { ShareSource };

// WebViewの保存先は変えず、公式サーバーの共有操作だけをアプリの通信経路に渡す。
// 共有範囲、コード検証、失敗時の停止処理はすべて mcp-remote.ts が担当する。
export const officialServer = 'https://truefav-mcp.truefav.workers.dev';
export interface PublisherRequest {
  action: string;
  body: string;
  token?: string;
  upload?: string;
  reuse: boolean;
}
type Publisher = (request: PublisherRequest) => Promise<{ status: number; body: string }>;
let mobilePublisher: { post: Publisher; returnTo?: 'android' } | undefined;

export function attachMobilePublisher(post: Publisher, returnTo?: 'android') {
  mobilePublisher = { post, returnTo };
}

export function hasMobilePublisher() {
  return !!mobilePublisher;
}

// アプリからの接続でも、独自サーバーには端末の情報を伝えない。
export function pairingReturnTarget(origin: string) {
  return origin === officialServer ? mobilePublisher?.returnTo : undefined;
}

// 接続元の種類だけを区別する。拡張ID、機種や端末ごとの識別子は送らない。
export function publisherSource(origin: string): ShareSource | undefined {
  if (origin !== officialServer) return;
  if (mobilePublisher) return mobilePublisher.returnTo === 'android' ? 'android' : 'ios';
  return webext()?.runtime?.id ? 'chrome' : 'web';
}

export async function publishRequest(origin: string, request: PublisherRequest) {
  if (origin === officialServer && mobilePublisher) {
    const response = await mobilePublisher.post(request);
    return new Response(response.body, { status: response.status });
  }

  const { action, body, token, upload, reuse } = request;
  return fetch(origin + '/publisher/' + action, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(40_000),
    headers: {
      'Content-Type': 'application/json',
      ...(token !== undefined && { Authorization: 'Bearer ' + token }),
      ...(upload !== undefined && { 'X-TrueFav-Upload': upload }),
      ...(reuse && { 'X-TrueFav-Reuse': '1' }),
    },
    body,
  });
}
