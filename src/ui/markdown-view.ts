import { uiText } from '../lib/i18n';
import { imageSrc, type Attachments } from '../lib/attachments';
import { renderMarkdown, type MarkdownOptions } from '../lib/markdown';
import { markdownLinks } from '../lib/markdown-links';
import type { Favorite } from '../lib/types';

type Cards = readonly Favorite[];

// 一覧の入れ替え時に、以前のメモと索引をまとめて解放する。
const indexes = new WeakMap<Cards, ReturnType<typeof markdownLinks<Favorite>>>();
export function noteIndex(cards: Cards) {
  let find = indexes.get(cards);
  if (!find) {
    find = markdownLinks(cards);
    indexes.set(cards, find);
  }
  return find;
}

export type PreviewEvents = Pick<MarkdownOptions, 'onCheck' | 'onTable' | 'onHeading'>;

// リンク先の照合は本文・プレビュー・一覧とも同じ。画像は呼び出し側で取得したものだけを表示する。
export function renderNote(
  source: string,
  cards: Cards,
  post: Favorite | undefined,
  options: PreviewEvents & {
    open?: (note: Favorite) => void;
    images?: Attachments['images'];
    onImage?: (target: string, index: number) => void;
    openExternal?: MarkdownOptions['openExternal'];
  } = {},
) {
  return renderMarkdown(source, {
    resolveLink(target, kind) {
      const { note, label, card } = noteIndex(cards).details(post ?? {}, target, kind);
      if (note) {
        // 参照先の本文や内部キーをリンクの表示名として漏らさない。
        return { label: card && !label ? uiText('メモ', 'Note') : label, open: () => options.open?.(note) };
      }
    },
    resolveImage(target) {
      if (!options.images) return;
      const index = options.images.findIndex((image) => image.source === target);
      if (index < 0) return;
      options.onImage?.(target, index);
      return imageSrc(options.images[index]);
    },
    openExternal: options.openExternal,
    onCheck: options.onCheck,
    onTable: options.onTable,
    onHeading: options.onHeading,
  });
}
