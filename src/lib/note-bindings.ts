import { markdownReferences } from './markdown';
import type { Favorite, NoteLink } from './types';

type Reference = Pick<NoteLink, 'kind' | 'target'>;
const key = ({ kind, target }: Reference) => kind + ':' + target;

// 同じ参照先にいくつの表示名を付けても記録は一つ。コード、外部URL、画像は扱わない。
export function noteReferences(memo?: string, options: { includeCards?: boolean } = {}) {
  const refs = new Map<string, Reference>();
  if (!memo?.includes('[')) return refs;
  for (const { kind, target, image } of markdownReferences(memo)) {
    if (image) continue;
    // 明示したカード参照は本文だけで解決できる。保存時の全件走査や別のIDへの再束縛を避ける。
    if (!options.includeCards && target.startsWith('truefav-card:')) continue;
    const ref = { kind, target };
    refs.set(key(ref), ref);
  }
  return refs;
}

// 同期・復元時に本文にない参照や任意のURLを持ち込ませない。古い版にはこの欄がない。
export function readNoteLinks(raw: unknown, memo?: string): NoteLink[] | undefined {
  if (!Array.isArray(raw) || !raw.length || !memo || raw.length > memo.length / 5) return;
  const refs = noteReferences(memo);
  const links: NoteLink[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const { kind, target, id, followTitle } = entry;
    if (
      (kind !== 'wiki' && kind !== 'markdown') ||
      typeof target !== 'string' ||
      target.length > 8192 ||
      typeof id !== 'string' ||
      !/^web-[a-f0-9]{64}$/.test(id) ||
      !refs.delete(key({ kind, target }))
    )
      continue;
    links.push({ kind, target, id, ...(kind === 'wiki' && followTitle === true && { followTitle }) });
  }
  return links.length ? links : undefined;
}

export type NoteTarget = Pick<Favorite, 'id' | 'url' | 'notePath' | 'noteAliases'> & { title: string };
type Resolve = (
  from: { notePath?: string },
  target: string,
  kind: Reference['kind'],
) => NoteTarget | undefined;

// 既に結び付けた名前は、参照先の削除後も別のメモに付け替えない。
// 本文から消した参照は次回の保存に持ち越さない。
export function bindReferences(
  source: Pick<Favorite, 'notePath' | 'noteLinks'>,
  refs: Map<string, Reference>,
  resolve?: Resolve,
  onlyId?: string,
) {
  const existing = new Map(source.noteLinks?.map((link) => [key(link), link]));
  const links: NoteLink[] = [];
  for (const [name, ref] of refs) {
    const bound = existing.get(name);
    if (bound) {
      links.push(bound);
      continue;
    }
    const note = resolve?.({ notePath: source.notePath }, ref.target, ref.kind);
    if (!note || (onlyId && note.id !== onlyId)) continue;
    const title = ref.target.split('#', 1)[0].trim();
    const followTitle = ref.kind === 'wiki' && title === note.title;
    links.push({ ...ref, id: note.id, ...(followTitle && { followTitle: true as const }) });
  }
  return links;
}
