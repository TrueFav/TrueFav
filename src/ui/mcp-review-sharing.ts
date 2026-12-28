import { domainTag, isSiteTag } from '../lib/domain-tags';
import { uiText } from '../lib/i18n';
import type { McpRequest } from '../lib/mcp-request';
import {
  canAddMcpTag,
  excerpt,
  matchesRemoteCard,
  memoFitsIndex,
  requiresFilePermission,
  splitExcerpt,
  type SharingScope,
} from '../lib/mcp-scope';
import { noteUrl } from '../lib/note-url';
import { clipPost } from '../lib/social';
import type { Favorite } from '../lib/types';

type Preview = { message: string; withTag?: string; blocked?: true };

function splitHint(card: string, outsideSearch: boolean, fullMemos: boolean) {
  const search = outsideSearch
    ? uiText(
        '今回の追記は通常検索の対象になる先頭240文字に含まれません。',
        'This addition falls outside the first 240 characters covered by regular search.',
      )
    : card +
      ' ' +
      uiText(
        '通常検索の対象はメモの先頭240文字です。',
        'Regular search covers the first 240 characters of the note.',
      );
  const detail = fullMemos
    ? uiText(
        '更新後、AIはカードの詳細からメモの全文を読めます。',
        'After the update, AI can read the full note in the card details.',
      )
    : uiText(
        '更新後、AIはカードの詳細からメモの先頭2,000文字まで読めます。',
        'After the update, AI can read up to the first 2,000 characters of the note in the card details.',
      );
  return search + ' ' + detail;
}

// 依頼元の共有先だけを説明する。承認とファイルの更新は別の処理。
function included(row: McpRequest, scope: SharingScope, remote: boolean, target?: Favorite) {
  const card = scope.all
    ? uiText(
        '全件共有のため、共有データの更新後にAIの検索対象になります。',
        'All cards are shared. AI can search this card after the shared data updates.',
      )
    : uiText(
        'マイタグ「{0}」があるため、共有データの更新後にAIの検索対象になります。',
        'With the tag “{0}”, AI can search this card after the shared data updates.',
        scope.tag,
      );
  if (row.op === 'tags') {
    if (target && row.tags.some((tag) => isSiteTag(tag, domainTag(target.url))))
      return card + ' ' + uiText('サイト名のタグは除きます。', 'Site tags are excluded.');
    return card;
  }
  const { memo } = row;
  if (!memo) return card;
  if (!scope.memos)
    return row.op === 'append'
      ? uiText(
          'メモの共有がオフのため、追記はAIの検索対象外です。',
          'Note sharing is off. AI cannot search the appended text.',
        )
      : card +
          ' ' +
          uiText('メモの共有がオフのため、メモは除きます。', 'Note sharing is off. The note is excluded.');
  if (!remote) return card;
  const start = row.op === 'append' && target?.memo ? target.memo.length + 2 : 0;
  // クラウドでは改行2つも抜粋に含まれ、末尾で分断されたサロゲートペアは残らない。
  const outside = (limit: number) => start >= limit || (start === limit - 1 && /^[\uD800-\uDBFF]/.test(memo));
  if (!scope.split?.fullMemos && outside(excerpt))
    return uiText(
      '共有するのはメモの先頭2,000文字までです。今回の追記はAIの検索対象外です。',
      'Only the first 2,000 characters of a note are shared. AI cannot search this addition.',
    );
  if (scope.split && start + memo.length > splitExcerpt)
    return splitHint(card, outside(splitExcerpt), scope.split.fullMemos);
  return start + memo.length > excerpt
    ? card +
        ' ' +
        uiText('メモは先頭2,000文字までです。', 'Only the first 2,000 characters of the note are shared.')
    : card;
}

// 既存カードが範囲外・変更済みなら、新しいタグを付けて権限を取り戻すことはできない。
export function reviewSharing(
  row: McpRequest,
  scope: SharingScope,
  remote: boolean,
  target?: Favorite,
): Preview | undefined {
  // 行番号だけの変更は、発行元・版を照合する自動受信でしか適用できない。
  if ('lines' in row) return;
  if (!remote && (scope.all !== undefined || scope.split !== undefined)) return;
  if ('id' in row) {
    if (!target || target.updatedAt !== row.base || !matchesRemoteCard(target, scope)) return;
    if (row.op === 'append' && target.memo && target.memo.length + 2 + row.memo.length > 100_000) return;
    if (row.op === 'replace') {
      if (!scope.memos) return;
      if (remote && !memoFitsIndex(target, scope)) {
        if (!scope.split) return;
        return {
          blocked: true,
          message: uiText(
            '元のメモが通常検索の240文字を超えているため、AIからの置き換え依頼は反映できません。',
            'AI cannot replace this note because the original exceeds the 240 characters covered by regular search.',
          ),
        };
      }
    }
    return { message: included(row, scope, remote, target) };
  }
  // 新規メモにはまだ保存先のIDがない。仮の内部URLで共有判定だけを行う。
  const url = row.op === 'note' ? noteUrl(crypto.randomUUID()) : (clipPost(row.url)?.url ?? row.url);
  const post = { kind: 'bookmark' as const, url, tags: row.tags ?? [] };
  if (matchesRemoteCard(post, scope)) return { message: included(row, scope, remote) };
  if (row.op === 'note' && !scope.memos)
    return {
      message: uiText(
        'メモの共有がオフのため、このメモはAIの検索対象外です。',
        'Note sharing is off. AI cannot search this note.',
      ),
    };
  if (requiresFilePermission(post) && !scope.files)
    return {
      message: uiText(
        'ファイルの共有がオフのため、このリンクはAIの検索対象外です。',
        'File sharing is off. AI cannot search this link.',
      ),
    };
  if (isSiteTag(scope.tag, domainTag(url)))
    return {
      message: uiText(
        '「{0}」はこのURLのサイト名なので、共有用マイタグには使えません。AIの検索対象外です。',
        '“{0}” is the site name for this URL. It does not count as a sharing tag. AI cannot search this card.',
        scope.tag,
      ),
    };
  const message = uiText(
    'マイタグ「{0}」がないため、このまま反映するとAIの検索対象外です。',
    'Without the tag “{0}”, AI cannot search this card.',
    scope.tag,
  );
  if (post.tags.length >= 32)
    return { message: message + ' ' + uiText('タグは1件につき32個までです。', 'Up to 32 tags per item.') };
  if (canAddMcpTag(post, scope, scope.tag)) return { message, withTag: included(row, scope, remote) };
  return { message };
}
