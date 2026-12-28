// 表示専用の照合番号。結果の取得や認可には必ず完全な requestId を使う。
export function receiptNumber(requestId: string): string {
  return requestId.slice(0, 8).toLowerCase();
}
