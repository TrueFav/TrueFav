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
let mobilePublisher: Publisher | undefined;

export function attachMobilePublisher(publish: Publisher) {
  mobilePublisher = publish;
}

export function hasMobilePublisher() {
  return !!mobilePublisher;
}

export async function publishRequest(origin: string, request: PublisherRequest) {
  if (origin === officialServer && mobilePublisher) {
    const response = await mobilePublisher(request);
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
