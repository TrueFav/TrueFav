import type { NoteLink } from './types';

type Source = { notePath?: string; noteLinks?: readonly NoteLink[] };

// オフラインHTMLにも同じ関数を埋め込む。曖昧なリンクから別のノートへ飛ばない。
export function markdownLinks<
  T extends {
    id: string;
    url: string;
    kind?: string;
    trashedAt?: string;
    deletedAt?: string;
    title?: string;
    notePath?: string;
    noteAliases?: string[];
  },
>(items: readonly T[]) {
  const byId = new Map<string, T>();
  const paths = new Map<string, T | null>();
  const names = new Map<string, T | null>();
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
    if (paths.has(lookup)) return paths.get(lookup) ?? undefined;
    if (kind === 'markdown' && from.notePath) return;
    if (raw.includes('/')) return paths.get(key(raw.replace(/^\//, ''))) ?? undefined;
    return names.get(key(raw)) ?? undefined;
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
    const saved = binding(from.noteLinks, target, kind);
    const note = saved ? byId.get(saved.id) : byName(from, target, kind);
    const anchor = target.indexOf('#');
    const label =
      kind === 'wiki' && saved?.followTitle && note?.title
        ? note.title + (anchor < 0 ? '' : target.slice(anchor))
        : undefined;
    return { note, label, saved };
  }

  function resolve(from: Source, target: string, kind: NoteLink['kind']) {
    return details(from, target, kind).note;
  }
  return Object.assign(resolve, { details });
}
