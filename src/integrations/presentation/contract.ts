import type { Bookmark } from '../../lib/types';
import type { PreviewLink, RetainedCovers } from '../../ui/card-preview';
import type { dialog } from '../../ui/dialogs';

// 表示だけを担当する。保存形式・権限・編集結果の反映は共通処理に残す。
// 一覧と関連カードで同じ部品を使う。関連カードでは表紙の編集はできない。
export interface SitePresentation {
  editorHelp?(): string;
  authorHint?(url: string): string | undefined;
  card?(post: Readonly<Bookmark>): CardPresentation | undefined;
}

export interface PreviewActions {
  demo: boolean;
  showSample?(): void;
  dialog: typeof dialog;
}

interface CardPresentation {
  sourceName?: string;
  bookmarkLabel?: string;
  originalLabel?: string;
  hideTitle?: boolean;
  afterTitle?(actions: PreviewActions): HTMLElement;
  sampleImage?(): HTMLElement;
  styleCover?(images: HTMLElement, count: number): void;
  cover?(options: {
    title: string;
    demo: boolean;
    sample: boolean;
    attached: boolean;
    editCover?: () => void;
    showSample: () => void;
    previewLink: PreviewLink;
    retained?: RetainedCovers;
  }): Node | undefined;
}
