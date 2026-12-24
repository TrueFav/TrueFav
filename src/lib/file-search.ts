import { cacheTarget, type FileCache } from './file-cache';
import { fileSize } from './file-card';
import { possibleFileTerm } from './file-terms';
import { journalMode } from './journal-filter';
import { filterPosts, fold, searchTerms, searchText, type SearchCache } from './query';
import type { Bookmark, Favorite, Query } from './types';

const cacheLimit = 4 * 1024 * 1024;
const cacheEntries = 500;

type SearchData = { label: string; terms?: Uint32Array };

// 保存時と同じ条件でクラウドのリンクを確認する。旧カードの端末内の実体は使わない。
export function searchableFile(page: Favorite): page is Bookmark {
  return page.kind === 'bookmark' && !page.deletedAt && !page.trashedAt && !!cacheTarget(page);
}

// ファイルの照合用ハッシュと表紙は検索にも画面の一時保存にも含めない。
function searchData({ name, size, terms }: FileCache): SearchData {
  return { label: fold([name, size, fileSize(size)].join(' ')), terms };
}

type Options = {
  read(page: Bookmark): Promise<FileCache | undefined>;
  cache: SearchCache;
  renderGrid(): void;
};

export function createFileSearch({ read, cache, renderGrid }: Options) {
  const matches = new Map<Bookmark, Set<string>>();
  const saved = new Map<Bookmark, SearchData | null>();
  let bytes = 0;
  let source: Favorite[] | undefined;
  let candidates: Bookmark[] | undefined;
  let scope = '';
  let incomplete = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let queue = Promise.resolve();

  function cancel() {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    scope = '';
    matches.clear();
    incomplete = false;
  }

  // 検索情報だけを削除・変更してもカードの更新日時は変わらない。再読込時は端末の情報を取り直す。
  function reset() {
    cancel();
    source = undefined;
    candidates = undefined;
    saved.clear();
    bytes = 0;
  }

  async function find(pages: Bookmark[], words: ReturnType<typeof searchTerms>, signal: AbortSignal) {
    for (const page of pages) {
      if (signal.aborted) return;
      const summary = searchText(page, cache);
      if (words.some((word) => word.negative && summary.includes(word.term))) continue;
      const needed = words.filter((word) => !summary.includes(word.term));
      if (!needed.length) continue;

      let data = saved.get(page);
      if (data === undefined) {
        try {
          const entry = await read(page);
          if (signal.aborted) return;
          data = entry ? searchData(entry) : null;
        } catch {
          if (signal.aborted) return;
          incomplete = true;
          continue;
        }
        const size = data ? data.label.length * 2 + (data.terms?.byteLength ?? 0) : 0;
        if (saved.size < cacheEntries && bytes + size <= cacheLimit) {
          saved.set(page, data);
          bytes += size;
        }
      }
      if (!data) continue;

      const { label, terms } = data;
      const found = needed.filter(
        ({ term }) => label.includes(term) || (terms && possibleFileTerm(terms, term)),
      );
      if (found.length) matches.set(page, new Set(found.map(({ term }) => term)));
    }
  }

  function waiting(
    posts: Favorite[],
    query: Query,
    enabled: boolean,
    indexes?: ReadonlyMap<string, unknown>,
  ): boolean {
    if (source && (source !== posts || !enabled)) reset();
    if (!enabled) return false;
    source = posts;
    const text = query.text?.trim() ?? '';
    const key = JSON.stringify([
      text,
      query.journal,
      query.tags,
      query.sourceSite,
      query.workTag,
      query.kind,
      query.untagged,
      query.author?.key,
    ]);
    if (scope === key) return !!controller;
    cancel();
    scope = key;

    const words = searchTerms(text);
    if (!words.length || query.workTag || journalMode(query) === 'only') return false;
    // 同じ一覧の間は、入力のたびに全件のURLや拡張子を調べ直さない。
    candidates ??= posts.filter(searchableFile);
    const all = !query.kind || query.kind === 'all' || query.kind === 'files';
    const pages =
      all && !query.tags?.length && !query.sourceSite && !query.untagged && !query.author
        ? candidates
        : filterPosts(candidates, { ...query, text: '' }, undefined, indexes);
    if (!pages.length) return false;

    controller = new AbortController();
    const { signal } = controller;
    // 入力が続く間は処理を始めない。前の検索を中止した後もDBからの読み出しは同時に1件まで。
    timer = setTimeout(() => {
      queue = queue.then(async () => {
        if (signal.aborted) return;
        try {
          await find(pages, words, signal);
        } catch {
          if (signal.aborted) return;
          incomplete = true;
        }
        if (signal.aborted) return;
        controller = undefined;
        renderGrid();
      });
    }, 120);
    return true;
  }

  return {
    waiting,
    matches,
    reset,
    get incomplete() {
      return incomplete;
    },
  };
}
