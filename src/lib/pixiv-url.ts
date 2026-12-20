export const pixivPath = (url: URL) =>
  url.pathname.replace(/^\/(?:en|ja|ko|zh|zh-tw|zh-cn)(?=\/)/i, '').replace(/\/$/, '');
export const artworkPath = /^\/artworks\/([1-9]\d{0,19})$/;

// 共有リンクや貼り付けた URL も作品として認識する。自動保存の対象は別に判定する。
export function pixivArtworkId(href: string): string | undefined {
  if (!/^https?:\/\/(?:(?:www|m)\.)?pixiv\.net\//i.test(href)) return;
  const url = new URL(href);
  const path = pixivPath(url);

  if (path === '/member_illust.php') {
    const ids = url.searchParams.getAll('illust_id');
    return ids.length === 1 && /^[1-9]\d{0,19}$/.test(ids[0]) ? ids[0] : undefined;
  }
  return artworkPath.exec(path)?.[1] ?? /^\/i\/([1-9]\d{0,19})$/.exec(path)?.[1];
}
