import type { Favorite } from '../lib/types';
import { uiText } from '../lib/i18n';
import type { MarkdownOptions } from '../lib/markdown';
import { createMarkdownEditor } from './markdown-editor';
import { renderNote } from './markdown-view';
import { expandMarkdown } from './markdown-workspace';
import './styles/markdown-tools.css';
import './styles/markdown-navigation.css';
import './styles/memo-revisions.css';
import { attachRevisions } from './memo-revisions';
import { incomingCards } from './card-detail-relations';
import { hasDeferredImages } from '../lib/attachment-summary';
import { imageSrc } from '../lib/attachments';
import { loadAttachments, MemoConflictError, updateMemo } from '../lib/client';
import { isDemo, library, type LibraryView } from './library-state';
import { button, el } from './elements';
import { action } from './dialogs';
import { revisionPreview } from '../lib/memo-revisions';

export function sourceTitle(post: Favorite) {
  return (
    (post.kind === 'bookmark' && post.title) ||
    post.memo?.trim().split('\n', 1)[0].slice(0, 90) ||
    uiText('メモ', 'My note')
  );
}

export function appendBacklinks(
  parent: HTMLElement,
  post: Favorite,
  view: LibraryView | undefined,
  open = (source: Favorite) => readLinked(source),
) {
  const sources = incomingCards(post, library.posts);
  if (!sources?.length) return;
  const details = el('details', 'note-backlinks');
  details.append(
    el('summary', '', uiText('このメモへのリンク（{0}件）', 'Links to this note ({0})', sources.length)),
  );
  // 長い参照元一覧は開いたときだけ生成し、カードを閉じている間の描画負担を抑える。
  details.addEventListener('toggle', () => {
    if (!details.open || details.childElementCount > 1) return;
    for (const source of sources) {
      const label = source.kind === 'bookmark' && source.notePath ? source.notePath : sourceTitle(source);
      details.append(button(label, 'note-backlink', () => open(source), 'link'));
    }
  });
  parent.append(details);
}

// 添付画像を持つ一覧用の軽量レコードは、表示されたときだけ元画像を読み出す。
const pending = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;
export function releaseMarkdown(root: HTMLElement) {
  if (!observer) return;
  for (const node of root.querySelectorAll('.markdown-body')) {
    observer.unobserve(node);
    pending.delete(node);
  }
}
function deferred(body: HTMLElement, post: Favorite) {
  const images = Array.from(body.querySelectorAll<HTMLElement>('span[data-markdown-image]'));
  if (!images.length || !hasDeferredImages(post)) return;
  const load = async () => {
    const stored = await loadAttachments(post).catch(() => undefined);
    if (!body.isConnected || !stored) return;
    for (const slot of images) {
      const image = stored.images.find((i) => i.source === slot.dataset.markdownImage);
      if (!image) continue;
      const img = el('img');
      img.alt = slot.textContent ?? '';
      if (slot.dataset.width) img.width = Number(slot.dataset.width);
      if (slot.dataset.height) img.height = Number(slot.dataset.height);
      img.decoding = 'async';
      img.src = imageSrc(image);
      slot.replaceWith(img);
    }
  };
  if (typeof IntersectionObserver === 'undefined') {
    void load();
    return;
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries)
      if (entry.isIntersecting) {
        observer?.unobserve(entry.target);
        pending.get(entry.target)?.();
        pending.delete(entry.target);
      }
  });
  pending.set(body, () => void load());
  observer.observe(body);
}

// エディタも同じ入口を使う。表示・保存の依存先は一覧の起動時に渡す。
export type LinkOrigin = { input: HTMLTextAreaElement; id?: string };
let openLinked: (target: Favorite, origin?: LinkOrigin) => void;

export function installLinkReader(open: typeof openLinked) {
  openLinked = open;
}

export function readLinked(first: Favorite) {
  openLinked(first);
}

export function markdownView(
  source: string,
  post?: Favorite,
  onCheck?: (offset: number, checked: boolean) => void,
  open = readLinked,
  onTable?: MarkdownOptions['onTable'],
  onHeading?: MarkdownOptions['onHeading'],
) {
  const body = renderNote(source, library.posts, post, {
    open,
    images: post?.attachments?.images,
    onCheck,
    onTable,
    onHeading,
  });
  if (post) deferred(body, post);
  return body;
}

// 保存済みのカードではチェック記号だけを差し替える。エディタのプレビューは通常の下書きに留める。
export function savedMarkdown(
  post: Favorite,
  view: LibraryView,
  open = (next: Favorite) => readLinked(next),
) {
  let saved = post.memo ?? '';
  let pending = saved;
  let writing = false;
  const body = markdownView(saved, post, check, open);

  function check(index: number, checked: boolean) {
    pending = pending.slice(0, index) + (checked ? 'x' : ' ') + pending.slice(index + 1);
    if (writing) return;
    writing = true;
    void action(async () => {
      try {
        // 連続操作中も直前に保存した本文を比較元にして、別タブの変更を上書きしない。
        while (saved !== pending) {
          const next = pending;
          if (isDemo) {
            const current = library.posts.find((item) => item.id === post.id);
            if (current?.memo !== saved) throw new MemoConflictError(current?.memo ?? '');
            library.posts = library.posts.map((item) => (item === current ? { ...item, memo: next } : item));
            library.searched = '';
          } else await updateMemo(post.id, next, saved);
          saved = next;
        }
      } catch (error) {
        // 関連カードやリンク先の表示は、一覧が更新されても開いたまま残る。
        pending = saved;
        for (const box of body.querySelectorAll<HTMLInputElement>('input[data-task-offset]')) {
          box.checked = saved[Number(box.dataset.taskOffset)] !== ' ';
        }
        throw error;
      } finally {
        writing = false;
        if (isDemo) view.render();
        else await view.refresh();
      }
    });
  }
  return body;
}

export function markdownEditor(
  input: HTMLTextAreaElement,
  save: HTMLButtonElement,
  post?: Favorite,
  open?: (next: Favorite) => void,
) {
  const root = el('div', 'markdown-controls');
  const bar = el('div', 'markdown-bar');
  const preview = el('div', 'markdown-preview');
  const message = el('div', 'markdown-feedback');
  message.setAttribute('role', 'status');
  const toolbar = el('div', 'markdown-tool-row');
  let previewPost = post;
  const editor = createMarkdownEditor(input, {
    toolbar,
    preview,
    links: { cards: () => library.posts, from: () => previewPost },
    feedback: (text) => {
      message.textContent = text;
    },
    render(source, events, revision) {
      releaseMarkdown(preview);
      previewPost = revisionPreview(post, source, revision);
      return markdownView(
        source,
        previewPost,
        events.onCheck,
        open ?? ((next) => openLinked(next, { input, id: post?.id })),
        events.onTable,
        events.onHeading,
      );
    },
  });
  toolbar.prepend(editor.tools);
  if (post && !isDemo) attachRevisions(input, editor, post);
  const expand = button(
    uiText('広く編集', 'Expand editor'),
    'markdown-action markdown-expand',
    () => expandMarkdown(input, root, toolbar, save, editor.dismiss),
    'external',
  );
  expand.setAttribute('aria-haspopup', 'dialog');
  bar.append(el('span', 'markdown-caption', uiText('プレビュー', 'Preview')));
  if (!open) bar.append(expand);
  root.append(toolbar, bar, message, preview);
  return {
    root,
    edit: () => input.focus(),
    revision: editor.revision,
    resumeLinks: editor.resumeLinks,
    repaint: editor.paint,
    dismiss: editor.dismiss,
  };
}
