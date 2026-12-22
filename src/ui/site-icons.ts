import { el } from './elements';

// 一覧とサイドバーで同じ任意権限を使う。設定値やカードに許可状態を複製しない。
export function watchSiteIcons(api: typeof chrome, update: (enabled: boolean) => void) {
  let revision = 0;
  let enabled = false;
  async function refresh(changes?: chrome.permissions.Permissions) {
    if (changes && !changes.permissions?.includes('favicon')) return;
    const current = ++revision;
    const granted = await api.permissions.contains({ permissions: ['favicon'] }).catch(() => false);
    if (current !== revision || granted === enabled) return;
    enabled = granted;
    update(enabled);
  }
  api.permissions.onAdded.addListener(refresh);
  api.permissions.onRemoved.addListener(refresh);
  void refresh();
}

// Chromeの内部URLだけを使う。見つからなくてもリンク先に問い合わせない。
export function chromeSiteIcon(api: typeof chrome, href: string, size: number) {
  const src = new URL(api.runtime.getURL('/_favicon/'));
  src.searchParams.set('pageUrl', href);
  src.searchParams.set('size', String(size));
  const image = el('img');
  image.alt = '';
  image.width = image.height = size;
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  image.onerror = () => image.remove();
  image.src = src.href;
  return image;
}
