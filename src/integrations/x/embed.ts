import { currentLanguage } from '../../lib/i18n';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

// 投稿の公開可否は公式表示に委ねる。DM・プロフィール・検索結果などは送らない。
export function xEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const { hostname, pathname } = new URL(href);
  if (!/^(?:(?:www|mobile)\.)?(?:twitter|x)\.com$/.test(hostname)) return;
  const post = /^\/([a-z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{0,19})(?:\/(?:photo|video)\/[1-4])?\/?$/i.exec(
    pathname,
  );
  if (!post || /^(?:messages|settings|intent|search|explore|home|notifications)$/i.test(post[1])) return;
  const account = post[1].toLowerCase() === 'i/web' ? 'i' : post[1];
  // 不透明な生成元の内側にもう一段フレームを置くと、X自身の通信も Origin: null になる。
  // Xが配信する表示用文書だけを別オリジンで開き、投稿データにはアクセスしない。
  return {
    network: 'x',
    mode: 'frame',
    url: 'https://x.com/' + account + '/status/' + post[2],
    src:
      'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=' +
      post[2] +
      '&lang=' +
      currentLanguage().toLowerCase(),
  };
}
