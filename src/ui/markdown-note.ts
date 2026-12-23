import type { Favorite } from '../lib/types';
import { uiText } from '../lib/i18n';
import { renderMarkdown, type MarkdownOptions, type MarkdownTable } from '../lib/markdown';
import { serializeMarkdownTable } from '../lib/markdown-table';
import { gridEditor, type Cell } from './markdown-grid';
import { expandMarkdown } from './markdown-workspace';
import { markdownHistory } from './markdown-history';
import { markdownTools } from './markdown-tools';
import { markdownNavigation } from './markdown-navigation';
import { markdownLinks } from '../lib/markdown-links';
import { noteBacklinks } from '../lib/note-backlinks';
import { isNoteUrl } from '../lib/note-url';
import { hasDeferredImages } from '../lib/attachment-summary';
import { imageSrc } from '../lib/attachments';
import { loadAttachments, MemoConflictError, updateMemo } from '../lib/client';
import { isDemo, library, type LibraryView } from './library-state';
import { button, el, iconButton } from './elements';
import { action, dialog } from './dialogs';

// 一覧が入れ替わったら古いメモと索引を解放できるようにする。
const indexes = new WeakMap<Favorite[], ReturnType<typeof markdownLinks<Favorite>>>();
const incoming = new WeakMap<Favorite[], ReturnType<typeof noteBacklinks>>();
function noteIndex() {
  const { posts } = library;
  let findNote = indexes.get(posts);
  if (!findNote) {
    findNote = markdownLinks(posts);
    indexes.set(posts, findNote);
  }
  return findNote;
}

function sourceTitle(post: Favorite) {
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
  open = (source: Favorite) => readLinked(source, view),
) {
  if (!isNoteUrl(post.url)) return;
  const { posts } = library;
  let links = incoming.get(posts);
  if (!links) {
    links = noteBacklinks(posts, noteIndex());
    incoming.set(posts, links);
  }
  const sources = links.get(post.id);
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

// 通常の dialog() は前の画面を閉じる。編集中のプレビューから読むときはその上に重ねる。
function linkedReader() {
  const title = uiText('メモ', 'My note');
  if (!document.querySelector('dialog[open]')) return dialog(title);
  const box = el('dialog', 'dialog markdown-reader');
  box.setAttribute('aria-label', title);
  const close = () => box.close();
  const head = el('div', 'dialog-heading');
  head.append(el('h2', '', title), iconButton(uiText('閉じる', 'Close'), 'close', close));
  const body = el('div', 'dialog-body');
  const footer = el('div', 'dialog-footer');
  box.append(head, body, footer);
  document.body.append(box);
  box.addEventListener('close', () => box.remove(), { once: true });
  box.showModal();
  return { box, body, footer, close };
}

function readLinked(first: Favorite, view?: LibraryView) {
  const modal = linkedReader();
  const history: Favorite[] = [];
  const back = button(uiText('戻る', 'Back'), 'button secondary', () => show(history.pop()!));
  modal.footer.append(back, button(uiText('閉じる', 'Close'), 'button primary', modal.close));
  function show(post: Favorite) {
    releaseMarkdown(modal.body);
    back.disabled = !history.length;
    post = library.posts.find((item) => item.id === post.id) ?? post;
    const title = el('h3', '', sourceTitle(post));
    title.tabIndex = -1;
    const open = (next: Favorite) => {
      history.push(post);
      show(next);
    };
    const content = view
      ? savedMarkdown(post, view, open)
      : markdownView(post.memo ?? '', post, undefined, open);
    modal.body.replaceChildren(title, content);
    appendBacklinks(modal.body, post, view, open);
    modal.body.scrollTop = 0;
    title.focus();
  }
  modal.box.addEventListener('close', () => releaseMarkdown(modal.body), { once: true });
  show(first);
}

export function markdownView(
  source: string,
  post?: Favorite,
  onCheck?: (offset: number, checked: boolean) => void,
  open = readLinked,
  onTable?: MarkdownOptions['onTable'],
  onHeading?: MarkdownOptions['onHeading'],
) {
  const body = renderMarkdown(source, {
    resolveLink(target, kind) {
      const { note, label } = noteIndex().details(post ?? {}, target, kind);
      if (note) return { label, open: () => open(note) };
    },
    resolveImage(target) {
      const image = post?.attachments?.images.find((i) => i.source === target);
      if (image) return imageSrc(image);
    },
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
  open = (next: Favorite) => readLinked(next, view),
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

export function markdownEditor(input: HTMLTextAreaElement, save: HTMLButtonElement, post?: Favorite) {
  const root = el('div', 'markdown-controls');
  const bar = el('div', 'markdown-bar');
  const preview = el('div', 'markdown-preview');
  preview.dataset.empty = uiText(
    '本文を入力すると、ここに表示されます。',
    'Start typing to see your preview.',
  );
  const message = el('div', 'markdown-feedback');
  message.setAttribute('role', 'status');
  let writing = false;
  let source = input.value;
  const toolbar = el('div', 'markdown-tool-row');
  toolbar.append(markdownTools(input, addTable));
  const history = markdownHistory(input, preview, toolbar, (text) => {
    write(text);
    paint();
  });
  const navigation = markdownNavigation(
    input,
    preview,
    toolbar,
    post?.id,
    (name) => noteIndex()(post ?? {}, name, 'wiki'),
    (start, end, text) => {
      if (!replace(start, end, text)) return false;
      paint();
      return true;
    },
  );
  function tooLarge() {
    message.textContent = uiText(
      '表の編集は1,000セルまで、メモ全体は10万文字までです。',
      'Edit up to 1,000 cells per table and 100,000 characters per note.',
    );
  }
  function write(text: string) {
    source = text;
    writing = true;
    try {
      if (input.value !== text) input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      writing = false;
    }
    message.textContent = '';
  }
  // セルに入力中はフォーカスと日本語変換を保つため、本文だけを書き換える。
  function replace(start: number, end: number, text: string, field?: HTMLInputElement) {
    if (input.disabled || input.readOnly || input.value !== source) return false;
    if (source.length - end + start + text.length > 100000) {
      tooLarge();
      return false;
    }
    history.capture();
    input.setRangeText(text, start, end, 'preserve');
    history.record(source, field);
    write(input.value);
    return true;
  }

  function paint(focus?: Cell & { start: number }) {
    const scroll = preview.scrollTop;
    source = input.value;
    releaseMarkdown(preview);
    if (!source.trim()) {
      preview.replaceChildren();
      navigation.setHeadings([]);
      return;
    }
    // 表のサイズを変更すると後続の表やチェックボックスの位置も変わる。
    const tables: { element: HTMLTableElement; info: MarkdownTable; delta: number }[] = [];
    function position(offset: number) {
      let result = offset;
      for (const t of tables) if (t.info.end <= offset) result += t.delta;
      return result;
    }
    function check(offset: number, checked: boolean) {
      const pos = position(offset);
      if (/[ xX]/.test(source.charAt(pos)) && replace(pos, pos + 1, checked ? 'x' : ' '))
        navigation.refresh();
    }
    const headings: { node: HTMLHeadingElement; offset: number }[] = [];
    const body = markdownView(
      source,
      post,
      check,
      readLinked,
      (element, info) => tables.push({ element, info, delta: 0 }),
      (node, offset) => headings.push({ node, offset }),
    );
    preview.replaceChildren(body);
    navigation.setHeadings(headings, position);
    let select: ((cell: Cell) => void) | undefined;
    for (const table of tables) {
      const { element, info } = table;
      const controller = gridEditor(
        element,
        info,
        (next, target, field) => {
          const start = position(info.start);
          const end = position(info.end);
          const text = serializeMarkdownTable(next, source.slice(start, end));
          if (!replace(start, end, text, field)) return false;
          if (target) paint({ start, ...target });
          else {
            table.delta = text.length - (info.end - info.start);
            navigation.refresh();
          }
          return true;
        },
        tooLarge,
      );
      if (focus?.start === info.start) select = controller;
    }
    preview.scrollTop = scroll;
    if (focus) select?.(focus);
  }
  function addTable() {
    // 本文や既存の表を途中で分断しない。選択中の文章も残す。
    const end = source.length;
    const gap = !end || source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n';
    const table = serializeMarkdownTable({
      rows: [
        ['', ''],
        ['', ''],
      ],
      align: ['left', 'left'],
    });
    if (replace(end, end, gap + table)) paint({ start: end + gap.length, row: 0, column: 0 });
  }
  input.addEventListener('input', (event) => {
    if (writing) return;
    history.record(source, event instanceof InputEvent ? event.inputType : undefined);
    message.textContent = '';
    paint();
  });
  const expand = button(
    uiText('広く編集', 'Expand editor'),
    'markdown-action markdown-expand',
    () => expandMarkdown(input, root, toolbar, save, navigation.dismiss),
    'external',
  );
  expand.setAttribute('aria-haspopup', 'dialog');
  bar.append(el('span', 'markdown-caption', uiText('プレビュー', 'Preview')), expand);
  root.append(toolbar, bar, message, preview);
  paint();
  return { root, edit: () => input.focus() };
}
