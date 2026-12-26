import type { EmbedTarget } from '../embeds/contract';
import { redditEmbed } from './embed';

export function mountWidget(target: EmbedTarget, host: HTMLElement): void {
  if (target.mode !== 'widget' || target.network !== 'reddit') return;
  const post = redditEmbed(target.url);
  if (post?.mode !== 'widget') return;

  // 公式スクリプトは引用内の最初の投稿リンクを読む。カード本文やタイトルは渡さない。
  const doc = host.ownerDocument;
  const quote = doc.createElement('blockquote');
  quote.className = 'reddit-embed-bq';
  // 隔離画面では高さの通知が届かない場合もあるので公式の初期高を指定する。
  quote.dataset.embedHeight = '500';
  const link = doc.createElement('a');
  link.href = post.url;
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  link.textContent = 'Reddit';
  quote.append(link);
  const script = doc.createElement('script');
  script.async = true;
  script.charset = 'UTF-8';
  script.src = 'https://embed.reddit.com/widgets.js';
  host.append(quote, script);
}
