import type { EmbedTarget } from '../embeds/contract';
import { threadsEmbed } from './embed';

export function mountWidget(target: EmbedTarget, host: HTMLElement): void {
  if (target.mode !== 'widget' || target.network !== 'threads') return;
  const post = threadsEmbed(target.url);
  if (!post) return;

  const doc = host.ownerDocument;
  const quote = doc.createElement('blockquote');
  quote.className = 'text-post-media';
  quote.dataset.textPostPermalink = post.url + '/';
  quote.dataset.textPostVersion = '0';
  // 公式スクリプトは引用のスタイルを初期高0のiframeに引き継ぐ。
  // 隔離画面で高さの通知が届かなくても、プレーヤーを表示できる高さを確保する。
  quote.style.minHeight = '100vh';
  const script = doc.createElement('script');
  script.async = true;
  script.src = 'https://www.threads.com/embed.js';
  host.append(quote, script);
}
