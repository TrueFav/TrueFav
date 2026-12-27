import { xEmbed } from './embed';
import type { ShortEmbedPlugin } from '../embeds/contract';

// t.co には一般サイトへのリンクも多い。転送先を開かず、Xの投稿だと判別できたものだけ使う。
export function xShortRequest(href: string) {
  const path = href.split(/[?#]/, 1)[0];
  if (/^https:\/\/t\.co\/[A-Za-z0-9]{1,64}\/?$/.test(path)) return path;
}

export function xShortDestination(href: string) {
  return xEmbed(href)?.url;
}

export const xShortEmbed: ShortEmbedPlugin = {
  service: 'x',
  hosts: ['t.co'],
  example: 'https://x.com/…/status/…',
  request: xShortRequest,
  destination: xShortDestination,
  resolve: (url, redirect) => redirect(url),
};
