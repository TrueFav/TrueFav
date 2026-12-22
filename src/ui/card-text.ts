import { releaseMarkdown } from './markdown-note';
import { uiText } from '../lib/i18n';
import { fold, searchTerms } from '../lib/query';
import { inlineLinks } from '../lib/text-links';
import type { Post } from '../lib/types';

const expanded = new Set<string>();
const onMeasure = new WeakMap<Element, () => void>();
const observer = new ResizeObserver((entries) => {
  for (const entry of entries) onMeasure.get(entry.target)?.();
});

export function releaseCardText(container: HTMLElement, clearExpanded = true) {
  releaseMarkdown(container);
  for (const text of container.querySelectorAll('.post-text, .memo-text')) {
    observer.unobserve(text);
    if (clearExpanded) expanded.delete(text.id.slice('copy-'.length));
  }
}

// 検索には表記をそろえた文字列を使い、画面では元の表記のまま強調する。
function highlightRanges(value: string, query: string) {
  const terms = searchTerms(query).filter((word) => !word.negative);
  if (!terms.length) return [];

  const normalized = fold(value);
  const hits = terms
    .map(({ term }) => ({ start: normalized.indexOf(term), length: term.length }))
    .filter((hit) => hit.start >= 0)
    .sort((a, b) => a.start - b.start || b.length - a.length);
  if (!hits.length) return [];

  // 「㌔」を「キロ」に変換すると文字数が変わる。検索結果の位置を元の文字に戻すための対応表を作る。
  const offsets: number[] = [];
  if (normalized.length !== value.length) {
    for (const { segment, index } of new Intl.Segmenter('ja').segment(value)) {
      const length = fold(segment).length;
      for (let i = 0; i < length; i++) offsets.push(index);
    }
    offsets.push(value.length);
  }

  let cursor = 0;
  const ranges = [];
  for (const { start, length } of hits) {
    const from = offsets[start] ?? start;
    let to = start + length;
    while (to < offsets.length && offsets[to] === offsets[to - 1]) to++;
    const end = offsets[to] ?? to;
    if (from < cursor) continue;
    ranges.push({ start: from, end });
    cursor = end;
  }
  return ranges;
}

// リンクの途中から本文まで続く一致も、文字の順序とリンク先を保ったまま強調する。
export function fillText(body: HTMLElement, value: string, query: string, post?: Post, sample?: () => void) {
  const hits = highlightRanges(value, query);
  const links = new Map<string, HTMLElement[]>();
  let cursor = 0,
    hitIndex = 0;

  function appendUntil(parent: HTMLElement, end: number) {
    while (cursor < end) {
      const hit = hits[hitIndex];
      if (!hit || cursor < hit.start) {
        const stop = Math.min(end, hit?.start ?? end);
        parent.append(value.slice(cursor, stop));
        cursor = stop;
      } else {
        const stop = Math.min(end, hit.end);
        const mark = document.createElement('mark');
        mark.dataset.offset = String(cursor);
        mark.textContent = value.slice(cursor, stop);
        parent.append(mark);
        cursor = stop;
        if (cursor === hit.end) hitIndex++;
      }
    }
  }

  for (const { start, end, url } of inlineLinks(value, post)) {
    appendUntil(body, start);
    const link = document.createElement(sample ? 'button' : 'a');
    link.className = 'inline-link';
    if (link instanceof HTMLAnchorElement) {
      link.href = url;
      link.title = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else if (sample) {
      link.type = 'button';
      link.addEventListener('click', sample);
    }
    appendUntil(link, end);
    body.append(link);

    if (post) {
      const nodes = links.get(url) ?? [];
      nodes.push(link);
      links.set(url, nodes);
    }
  }

  appendUntil(body, value.length);
  return links;
}

export function searchExcerpt(value: string, query: string, heading: string): HTMLElement {
  const block = document.createElement('div');
  block.className = 'article-excerpt';
  const label = document.createElement('strong');
  label.textContent = heading;
  const excerpt = document.createElement('span');
  fillText(excerpt, value, query);
  block.append(label, excerpt);
  return block;
}

interface CardTextOptions {
  post: Post;
  sample?: () => void;
  preview: (url: string, label: string) => HTMLElement;
}

export function cardText(
  id: string,
  value: string,
  query: string,
  content?: CardTextOptions | { memoEdit: HTMLButtonElement },
  rendered?: HTMLElement,
): HTMLElement {
  const options = content && 'post' in content ? content : undefined;
  const memoEdit = content && 'memoEdit' in content ? content.memoEdit : undefined;

  const block = document.createElement('div');
  block.className = memoEdit ? 'card-memo' : 'card-copy';
  const text = rendered ?? document.createElement('p');
  text.classList.add(memoEdit ? 'memo-text' : 'post-text');
  text.id = 'copy-' + id;

  if (memoEdit) {
    block.append(memoEdit);
    block.addEventListener('click', (event) => {
      if (!(event.target instanceof Element) || event.target.closest('button, a, input, label')) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.containsNode(text, true)) return;
      memoEdit.click();
    });
  }

  const sample = options?.sample;
  const links = rendered
    ? new Map<string, HTMLElement[]>()
    : fillText(text, value, query, options?.post, sample);
  if (rendered && query) {
    // 記法の区切り記号を除いた表示テキストを対象に強調。元のノードとリンクは保つ。
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(text, 4);
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      const hits = highlightRanges(node.data, query);
      if (!hits.length) continue;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      for (const { start, end } of hits) {
        const mark = document.createElement('mark');
        mark.textContent = node.data.slice(start, end);
        fragment.append(node.data.slice(cursor, start), mark);
        cursor = end;
      }
      fragment.append(node.data.slice(cursor));
      node.replaceWith(fragment);
    }
  }
  const hint = document.createElement('div');
  hint.className = 'match-excerpt';
  hint.hidden = true;

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'read-more';
  toggle.setAttribute('aria-controls', text.id);
  block.append(text);
  if (!memoEdit) block.append(hint);
  block.append(toggle);

  // 折りたたみで完全に隠れたリンクだけ、本文の下に一つずつ出す。
  // 同じURLが本文か検索の抜粋から開けるなら、追加のリンクはいらない。
  const previews = new Map<string, HTMLElement>();

  function updatePreviews(bounds?: DOMRect, excerptLink?: Element | null) {
    if (!options || !links.size) return;

    const hidden = new Map<string, string>();
    if (bounds) {
      for (const [url, nodes] of links) {
        const label = nodes[0].textContent?.trim() ?? '';
        if (/^[@#]/.test(label)) continue;

        const visible = nodes.some(
          (node) =>
            node === excerptLink ||
            Array.from(node.getClientRects()).some(
              (rect) =>
                rect.width > 0 &&
                rect.height > 0 &&
                rect.top < bounds.bottom - 1 &&
                rect.bottom > bounds.top &&
                rect.left < bounds.right &&
                rect.right > bounds.left,
            ),
        );
        if (!visible) hidden.set(url, label);
      }
    }

    if (hidden.size === previews.size && [...hidden.keys()].every((url) => previews.has(url))) return;
    for (const row of previews.values()) row.remove();
    previews.clear();

    for (const [url, label] of hidden) {
      const row = options.preview(url, label);
      previews.set(url, row);
      block.append(row);
    }
  }

  function paint() {
    const open = expanded.has(id);
    text.classList.toggle('clamped', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? uiText('折りたたむ', 'Show less') : uiText('もっと見る', 'Show more');
    toggle.hidden = !open;
    hint.hidden = true;
  }

  function measure() {
    if (!text.isConnected) return;

    const clipped = !expanded.has(id) && text.scrollHeight > text.clientHeight + 1;
    toggle.hidden = !expanded.has(id) && !clipped;
    hint.hidden = true;

    if (memoEdit || rendered) {
      // メモは抜粋を増やさず、2行の表示範囲を一致した行まで移動する。
      const hit = clipped ? text.querySelector('mark') : null;
      const line = hit ? parseFloat(getComputedStyle(text).lineHeight) : 0;
      text.scrollTop = hit && line > 0 ? Math.max(0, Math.floor(hit.offsetTop / line) - 1) * line : 0;
      return;
    }

    if (!clipped) {
      updatePreviews();
      return;
    }

    // 本文では、折りたたまれて見えない最初の一致を探し、前後の短い抜粋を表示する。
    const bounds = text.getBoundingClientRect();
    const match = Array.from(text.querySelectorAll('mark')).find((mark) => {
      const rect = mark.getBoundingClientRect();
      return !rect.height || rect.bottom > bounds.bottom + 1;
    });
    const original = match?.closest<HTMLElement>('.inline-link');
    updatePreviews(bounds, original);
    if (!match) return;

    const start = Number(match.dataset.offset),
      end = start + match.textContent!.length;
    const mark = document.createElement('mark');
    mark.textContent = match.textContent;
    const linked = original?.cloneNode(false) as HTMLElement | undefined;
    if (linked) {
      linked.append(mark);
      if (sample) linked.addEventListener('click', sample);
    }

    const before = Array.from(value.slice(Math.max(0, start - 24), start))
      .slice(-8)
      .join('');
    const after = Array.from(value.slice(end, end + 32))
      .slice(0, 12)
      .join('');

    hint.replaceChildren(
      (start > before.length ? '…' : '') + before,
      linked ?? mark,
      after + (end + after.length < value.length ? '…' : ''),
    );
    hint.hidden = false;
  }

  // キーボードで隠れたリンクに移ったら、フォーカスの位置が見えるように本文を開く。
  text.addEventListener('focusin', (event) => {
    const link = event.target;
    if (!(link instanceof HTMLElement) || !link.matches(':focus-visible') || expanded.has(id)) return;

    const rect = link.getBoundingClientRect();
    const bounds = text.getBoundingClientRect();
    if (!rect.height || rect.bottom > bounds.bottom + 1 || rect.top < bounds.top - 1) {
      expanded.add(id);
      paint();
      if (memoEdit) text.scrollTop = 0;
      updatePreviews();
      link.scrollIntoView({ block: 'nearest' });
    }
  });

  toggle.addEventListener('click', () => {
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    paint();
    measure();

    // 段組みではカードの高さが変わると列をまたぐことがある。開いた場所を見失わないようにする。
    if (text.getBoundingClientRect().top < 0 || text.getBoundingClientRect().top > innerHeight - 80) {
      text.scrollIntoView({ block: 'start' });
    }
  });

  paint();
  if (rendered) text.addEventListener('load', measure, true);
  onMeasure.set(text, measure);
  observer.observe(text);
  return block;
}
