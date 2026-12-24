import type { NoteLink } from './types';

type Source = { notePath?: string; noteLinks?: readonly NoteLink[] };
type Identity = { id: string; savedAt?: string; trashedAt?: string; deletedAt?: string };

// オフラインHTMLにも同じ関数を埋め込む。曖昧なリンクから別のノートへ飛ばない。
export function markdownLinks<
  T extends Identity & {
    url: string;
    kind?: string;
    title?: string;
    authorOverride?: string;
    author?: { name: string; handle: string };
    notePath?: string;
    noteAliases?: string[];
  },
>(items: readonly T[]) {
  const byId = new Map<string, T>();
  const paths = new Map<string, T | null>();
  const names = new Map<string, T | null>();

  // 同じURLを削除後に保存し直しても、古い参照を付け替えない。クリップボードには
  // URL、投稿ID、保存日時そのものを含めず、照合用の短いキーだけを入れる。
  function cardTarget(card: Identity) {
    if (!card.id || !card.savedAt || card.trashedAt || card.deletedAt) return '';
    const value = card.id + '/' + card.savedAt;
    let left = 0x811c9dc5;
    let right = left;
    for (let i = 0; i < value.length; i++) {
      left = Math.imul(left ^ value.charCodeAt(i), 0x01000193);
      right = Math.imul(right ^ value.charCodeAt(value.length - i - 1), 0x01000193);
    }
    const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
    return 'truefav-card:' + hex(left) + hex(right);
  }
  function cardLink(card: Identity) {
    const target = cardTarget(card);
    return target ? '[[' + target + ']]' : '';
  }

  // 名前によるリンクの対象は従来どおり単独メモのみ。全カードの索引は明示的な
  // カード参照を初めて読んだ時だけ作り、衝突時にはどちらのカードにも移動しない。
  let cards: Map<string, T | null> | undefined;
  function explicitCard(target: string) {
    if (!cards) {
      cards = new Map();
      for (const item of items) {
        const ref = cardTarget(item);
        if (ref) cards.set(ref, cards.has(ref) ? null : item);
      }
    }
    return cards.get(target);
  }
  const key = (raw: string) =>
    raw
      .trim()
      .normalize('NFC')
      .toLowerCase()
      .replace(/\.(?:markdown|md)$/i, '');
  function add(map: Map<string, T | null>, text: string, item: T) {
    const k = key(text);
    if (!k) return;
    if (!map.has(k)) map.set(k, item);
    else if (map.get(k)?.id !== item.id) map.set(k, null);
  }
  for (const note of items) {
    if (note.deletedAt || note.trashedAt || note.kind === 'post') continue;
    if (!note.url.startsWith('https://notes.truefav.invalid/')) continue;
    byId.set(note.id, note);
    if (note.title) add(names, note.title, note);
    for (const alias of note.noteAliases ?? []) add(names, alias, note);
    if (note.notePath) {
      add(paths, note.notePath, note);
      add(names, note.notePath.split('/').pop()!, note);
    }
  }
  function byName(from: Source, target: string, kind: NoteLink['kind']) {
    let raw = target.split('#', 1)[0].trim();
    if (kind === 'markdown') {
      try {
        raw = decodeURIComponent(raw);
      } catch {
        return;
      }
    }
    if (!raw || raw.length > 2048 || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw) || /[\\\p{Cc}]/u.test(raw))
      return;
    const relative = from.notePath?.split('/').slice(0, -1) ?? [];
    const dir = raw.startsWith('/') ? [] : relative;
    for (const part of raw.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!dir.length) return;
        dir.pop();
      } else dir.push(part);
    }
    const lookup = key(dir.join('/'));
    if (paths.has(lookup)) return paths.get(lookup);
    if (kind === 'markdown' && from.notePath) return;
    if (raw.includes('/')) return paths.get(key(raw.replace(/^\//, '')));
    return names.get(key(raw));
  }

  // 多数のリンクがあるメモでも、参照ごとにリストを先頭から検索しない。
  const bindings = new WeakMap<readonly NoteLink[], Map<string, NoteLink>>();
  function binding(links: readonly NoteLink[] | undefined, target: string, kind: NoteLink['kind']) {
    if (!links?.length) return;
    let index = bindings.get(links);
    if (!index) {
      index = new Map(links.map((link) => [link.kind + ':' + link.target, link]));
      bindings.set(links, index);
    }
    return index.get(kind + ':' + target);
  }

  // 保存済みのIDを優先する。削除後に同じ名前の別メモができても結び直さない。
  function details(from: Source, target: string, kind: NoteLink['kind']) {
    if (kind === 'wiki' && target.startsWith('truefav-card:')) {
      const match = explicitCard(target);
      const note = match ?? undefined;
      const label = note?.title || note?.authorOverride || note?.author?.name || note?.author?.handle;
      return { note, label, saved: undefined, ambiguous: match === null, card: true };
    }
    const saved = binding(from.noteLinks, target, kind);
    const match = saved ? byId.get(saved.id) : byName(from, target, kind);
    const note = match ?? undefined;
    const anchor = target.indexOf('#');
    const label =
      kind === 'wiki' && saved?.followTitle && note?.title
        ? note.title + (anchor < 0 ? '' : target.slice(anchor))
        : undefined;
    return { note, label, saved, ambiguous: match === null, card: false };
  }

  function resolve(from: Source, target: string, kind: NoteLink['kind']) {
    return details(from, target, kind).note;
  }
  return Object.assign(resolve, { details, cardLink });
}

// オフラインHTMLに埋め込む照合処理と同じキーを生成する。
export const { cardLink } = markdownLinks([]);
