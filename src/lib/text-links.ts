import type { Post, TextLink } from './types';
import { normalizeTextLinks, safeUrl } from './validation';

// 文末の記号はリンクから除く。URL の一部として対応している丸括弧は残す。
function labelText(raw: string): string {
  let label = raw.replace(/[,;!?:.]+$/, (tail) => (tail.startsWith('...') ? '...' : ''));
  if (label.endsWith(')')) {
    const extra = label.split(')').length - label.split('(').length;
    if (extra > 0) label = label.replace(/\)+$/, (tail) => tail.slice(extra));
  }
  return label;
}

// X で短縮表示されていたリンクは、保存済みの範囲とリンク先を使う。
// それ以外の文中では、省略されていない URL だけをリンクにする。
function scan(value: string, base: number): TextLink[] {
  const result: TextLink[] = [];
  const pattern = /(?<![\w@.-])https?:\/\/[^\s<>"“”‘’、。！？「」『』【】〈〉《》（）［］，：；…]+…?/gi;

  for (const match of value.matchAll(pattern)) {
    if (result.length >= 100) break;
    if (match[0].length > 8192) continue;

    const label = labelText(match[0]);
    if (/(?:…|\.\.\.)$/.test(label)) continue;
    const url = safeUrl(label);
    const start = base + match.index;
    if (url) result.push({ start, end: start + label.length, url });
  }
  return result;
}

export function inlineLinks(text: string, post?: Pick<Post, 'textLinks'>): TextLink[] {
  const result: TextLink[] = [];
  let cursor = 0;

  for (const link of normalizeTextLinks(post?.textLinks, text)) {
    result.push(...scan(text.slice(cursor, link.start), cursor), link);
    cursor = link.end;
  }
  return result.concat(scan(text.slice(cursor), cursor));
}

// 本文を編集したら、変更範囲に重なるリンクは破棄する。
// 書き換えた文字から編集前の短縮リンク先を開いてしまうのを防ぐため。
export function editPostText(post: Post, text: string) {
  const old = post.text;
  let start = 0,
    suffix = 0;
  const length = Math.min(old.length, text.length);
  while (start < length && old[start] === text[start]) start++;
  while (suffix < length - start && old.at(-1 - suffix) === text.at(-1 - suffix)) suffix++;

  // 末尾の変更されなかった部分は、文字数の増減に合わせてリンクの位置をずらす。
  const shift = text.length - old.length;
  const kept = (post.textLinks ?? []).flatMap((link) => {
    if (link.end <= start) return [link];
    if (link.start >= old.length - suffix)
      return [{ ...link, start: link.start + shift, end: link.end + shift }];
    return [];
  });

  // リンクカードなど、本文に現れない添付リンクは本文を編集した後も残す。
  const original = new Set(inlineLinks(old, post).map((link) => link.url));
  const attachments = post.links.filter((url) => !original.has(url));

  // 新しい本文からリンクを拾い直し、添付リンクと合わせて重複を除く。
  post.text = text;
  if (kept.length) post.textLinks = kept;
  else delete post.textLinks;
  post.links = [...new Set([...inlineLinks(text, post).map((link) => link.url), ...attachments])].slice(
    0,
    100,
  );
}
