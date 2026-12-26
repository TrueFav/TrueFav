import type { EmbedTarget } from '../embeds/contract';
import { niconicoEmbed } from './embed';

export function mountWidget(target: EmbedTarget, host: HTMLElement): void {
  if (target.mode !== 'widget' || target.network !== 'niconico') return;
  const post = niconicoEmbed(target.url);
  if (!post) return;

  // 公式スクリプトが自分の親要素にプレーヤーを追加する。
  const id = post.url.slice(post.url.lastIndexOf('/') + 1);
  const script = host.ownerDocument.createElement('script');
  script.src = 'https://embed.nicovideo.jp/watch/' + id + '/script?w=640&h=360';
  host.append(script);
}
