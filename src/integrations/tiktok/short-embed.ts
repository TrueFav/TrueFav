import { tiktokShortRequest } from '../../lib/short-link';
import type { ShortEmbedPlugin } from '../embeds/contract';
import { tiktokPlayer } from './player';
import { tiktokShortLinks } from './short-link';

export const tiktokShortEmbed: ShortEmbedPlugin = {
  service: 'tiktok',
  reuseMs: 30_000,
  hosts: ['vt.tiktok.com', 'vm.tiktok.com', 'www.tiktok.com', 'tiktok.com'],
  example: 'https://www.tiktok.com/@…/video/…',
  request: tiktokShortRequest,
  destination(href) {
    if (!/^https:\/\/(?:(?:www|m)\.)?tiktok\.com\//.test(href)) return;
    return tiktokPlayer(href.replace('https://m.tiktok.com/', 'https://www.tiktok.com/'))?.url;
  },
  resolve: (url, redirect, active) => tiktokShortLinks(redirect).resolve(url, active),
};
