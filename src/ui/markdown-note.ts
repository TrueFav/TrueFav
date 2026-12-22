import type { Favorite } from '../lib/types';
import { uiText } from '../lib/i18n';
import { renderMarkdown, type MarkdownOptions, type MarkdownTable } from '../lib/markdown';
import { serializeMarkdownTable } from '../lib/markdown-table';
import { gridEditor, type Cell } from './markdown-grid';
import { markdownLinks } from '../lib/markdown-links';
import { hasDeferredImages } from '../lib/attachment-summary';
import { imageSrc } from '../lib/attachments';
import { loadAttachments } from '../lib/client';
import { library } from './library-state';
import { button, el } from './elements';
import { dialog } from './dialogs';

// 一覧が入れ替わったら古いメモと索引を解放できるようにする。
const indexes = new WeakMap<Favorite[], ReturnType<typeof markdownLinks<Favorite>>>();
function resolve(from: Favorite | undefined, target: string, kind: 'wiki' | 'markdown') {
  const { posts } = library;
  let findNote = indexes.get(posts);
  if (!findNote) {
    findNote = markdownLinks(posts);
    indexes.set(posts, findNote);
  }
  return findNote(from ?? {}, target, kind);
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

// リンクをたどっても一覧の検索や編集中の下書きを捨てない。
function readLinked(first: Favorite) {
  const modal = dialog(uiText('メモ', 'My note'));
  const history: Favorite[] = [];
  const back = button(uiText('戻る', 'Back'), 'button secondary', () => show(history.pop()!));
  modal.footer.append(back, button(uiText('閉じる', 'Close'), 'button primary', modal.close));
  function show(post: Favorite) {
    releaseMarkdown(modal.body);
    back.disabled = !history.length;
    const title = el('h3', '', post.kind === 'bookmark' ? post.title : '');
    title.tabIndex = -1;
    const content = markdownView(post.memo ?? '', post, undefined, (next) => {
      history.push(post);
      show(next);
    });
    modal.body.replaceChildren(title, content);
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
) {
  const body = renderMarkdown(source, {
    resolveLink(target, kind) {
      const linked = resolve(post, target, kind);
      if (linked) return () => open(linked);
    },
    resolveImage(target) {
      const image = post?.attachments?.images.find((i) => i.source === target);
      if (image) return imageSrc(image);
    },
    onCheck,
    onTable,
  });
  if (post) deferred(body, post);
  return body;
}

export function markdownEditor(input: HTMLTextAreaElement, post?: Favorite) {
  const root = el('div', 'markdown-controls');
  const bar = el('div', 'markdown-bar');
  const preview = el('div', 'markdown-preview');
  const message = el('div', 'markdown-feedback');
  message.setAttribute('role', 'status');
  const history: string[] = [];
  let editing: HTMLInputElement | undefined;
  let writing = false;
  let source = input.value;
  const undo = button(uiText('元に戻す', 'Undo edit'), 'markdown-action', () => {
    if (!history.length || input.readOnly || input.disabled) return;
    const previous = history.pop()!;
    editing = undefined;
    write(previous);
    paint();
  });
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
    undo.hidden = history.length === 0;
    message.textContent = '';
  }
  // セルに入力中はフォーカスと日本語変換を保つため、本文だけを書き換える。
  function replace(start: number, end: number, text: string, field?: HTMLInputElement) {
    if (input.disabled || input.readOnly || input.value !== source) return false;
    if (source.length - end + start + text.length > 100000) {
      tooLarge();
      return false;
    }
    if (!field || field !== editing) {
      history.push(source);
      if (history.length > 20) history.shift();
    }
    editing = field;
    input.setRangeText(text, start, end, 'preserve');
    write(input.value);
    return true;
  }

  function paint(focus?: Cell & { start: number }) {
    const scroll = preview.scrollTop;
    source = input.value;
    releaseMarkdown(preview);
    if (!source.trim()) {
      preview.replaceChildren();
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
      if (/[ xX]/.test(source.charAt(pos))) replace(pos, pos + 1, checked ? 'x' : ' ');
    }
    const body = markdownView(source, post, check, readLinked, (element, info) =>
      tables.push({ element, info, delta: 0 }),
    );
    preview.replaceChildren(body);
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
          else table.delta = text.length - (info.end - info.start);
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
  input.addEventListener('input', () => {
    if (writing) return;
    editing = undefined;
    history.length = 0;
    undo.hidden = true;
    message.textContent = '';
    paint();
  });
  undo.hidden = true;
  bar.append(
    el('span', 'markdown-caption', uiText('プレビュー', 'Preview')),
    undo,
    button(uiText('表を追加', 'Add table'), 'markdown-action markdown-add-table', addTable, 'grid'),
  );
  root.append(bar, message, preview);
  paint();
  return { root, edit: () => input.focus() };
}
