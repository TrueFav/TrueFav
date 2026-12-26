import { niconicoEmbed } from '../niconico/embed';
import { redditEmbed } from '../reddit/embed';
import { threadsEmbed } from '../threads/embed';

// 隔離ページ側でも同じ判定を使う。URLから外部スクリプトのパスを組み立てない。
export const widgetAdapters = [threadsEmbed, niconicoEmbed, redditEmbed];
