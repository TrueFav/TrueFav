// オフラインHTMLにも同じ関数を埋め込む。曖昧なリンクから別のノートへ飛ばない。
export function markdownLinks<
  T extends {
    id: string;
    url: string;
    title?: string;
    notePath?: string;
    noteAliases?: string[];
  },
>(items: readonly T[]) {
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
    if (!note.url.startsWith('https://notes.truefav.invalid/')) continue;
    if (note.title) add(names, note.title, note);
    for (const alias of note.noteAliases ?? []) add(names, alias, note);
    if (note.notePath) {
      add(paths, note.notePath, note);
      add(names, note.notePath.split('/').pop()!, note);
    }
  }
  return (from: { notePath?: string }, target: string, kind: 'wiki' | 'markdown'): T | undefined => {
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
  };
}
