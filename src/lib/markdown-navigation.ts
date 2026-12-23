import { markdownReferences } from './markdown';
import type { Bookmark } from './types';

// 正規表現や $& を解釈しない。textarea の選択位置と同じ UTF-16 単位で扱う。
export function noteMatches(text: string, query: string) {
  const matches: number[] = [];
  if (!query) return matches;
  for (let i = text.indexOf(query); i !== -1; i = text.indexOf(query, i + query.length)) matches.push(i);
  return matches;
}

export function replaceInNote(text: string, query: string, replacement: string, limit: number) {
  if (!query) return text;
  // 一文字を長文に置換しても、上限を超える文字列自体を生成しない。
  const size = text.length + noteMatches(text, query).length * (replacement.length - query.length);
  if (size <= limit) return text.replaceAll(query, () => replacement);
}

// タイトルが重複するときは、取り込み元のパスや別名で同じメモへ到達できるか確かめる。
export function noteLinkTarget(
  note: Pick<Bookmark, 'id' | 'title' | 'notePath' | 'noteAliases'>,
  resolve: (name: string) => { id: string } | undefined,
) {
  const path = note.notePath;
  for (const name of [note.title, path && '/' + path, ...(note.noteAliases ?? [])]) {
    const target = name?.trim();
    if (target && !/[[\]|#\\\p{Cc}\p{Bidi_Control}]/u.test(target) && resolve(target)?.id === note.id)
      return target;
  }
}

export function noteLinkInsertion(source: string, start: number, end: number, target: string, title: string) {
  const selection = source.slice(start, end);
  if (/[[\]|\r\n]/.test(selection)) return;
  const label = selection || (!/[[\]|\r\n]/.test(title) ? title : '');
  const text = '[[' + target + (label && label !== target ? '|' + label : '') + ']]';
  const next = source.slice(0, start) + text + source.slice(end);
  // コードやコメントの中、画像の ! の直後など、実際にリンクにならない位置には挿入しない。
  if (markdownReferences(next).some((ref) => !ref.image && ref.start === start + 2 && ref.target === target))
    return text;
}
