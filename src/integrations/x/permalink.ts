// 投稿のリンクに明記されたアカウントだけを読む。本文やクエリにある別人のIDは使わない。
// アカウントを含まない /i/status/… や /i/web/status/… は推測しない。
export function xPermalinkHandle(value: string): string | undefined {
  const match =
    /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/status\/[1-9]\d{0,24}(?:\/(?:photo|video)\/[1-4])?\/?(?:[?#][^\s\\]*)?$/i.exec(
      value,
    );
  const handle = match?.[1];
  if (handle && handle.toLowerCase() !== 'i') return handle;
}
