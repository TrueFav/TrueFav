import { uiText } from './i18n';

// 試験用のサイトの保存形式。ページを開かず、URLだけで投稿を特定する。
export const exampleFormat = {
  origin: 'https://social.example',
  name: 'Example',
  labels: { like: uiText('いいね', 'Like'), bookmark: uiText('保存', 'Save') },
  canonical(url: URL): string | undefined {
    if (url.origin !== 'https://social.example') return;
    const id = /^\/posts\/([1-9]\d{0,19})\/?$/.exec(url.pathname)?.[1];
    if (id) return url.origin + '/posts/' + id;
  },
};
