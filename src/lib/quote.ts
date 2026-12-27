import { translator } from './i18n';
import { UserError } from './user-error';
import { normalizeMemo, safeUrl } from './validation';
import { isBareLink, linkInText } from './web-share';

const t = translator({
  'Save selection as a quote': [
    '선택한 텍스트를 인용문으로 저장',
    '将选中文字保存为引用',
    '將選取的文字儲存為引用',
  ],
  'Move description to note as a quote': [
    '설명을 메모로 옮겨 인용',
    '将描述移至笔记并作为引用',
    '將說明移至筆記並作為引用',
  ],
  'Add quote to saved card': [
    '저장된 카드에 인용문 추가',
    '将引用添加到已保存的卡片',
    '將引用加入已儲存的卡片',
  ],
  'Add quote carries over the description, source and note. Other edits here will be discarded.': [
    '인용문을 추가하면 설명, 출처와 메모를 옮깁니다. 여기에서 수정한 다른 내용은 버립니다.',
    '添加引用会保留描述、来源和笔记。此处的其他编辑将被舍弃。',
    '加入引用會保留說明、來源和筆記。此處的其他編輯將會捨棄。',
  ],
  'Check the selected text and source.': [
    '선택한 텍스트와 출처를 확인하세요.',
    '请检查选中的文字和来源。',
    '請檢查選取的文字和來源。',
  ],
  'The quote would exceed the 100,000 character note limit.': [
    '인용문을 추가하면 메모가 10만 자를 초과합니다.',
    '添加引用后，笔记会超过 10 万字符的上限。',
    '加入引用後，筆記會超過 10 萬字元的上限。',
  ],
});

export const quoteMenu = () => t('選択した文章を引用として保存', 'Save selection as a quote');
export const quoteAction = (existing: boolean) =>
  existing
    ? t('保存済みカードに引用を追加', 'Add quote to saved card')
    : t('概要をメモに引用として移す', 'Move description to note as a quote');
export const invalidQuote = () =>
  new UserError(t('選択した文章と出典を確認してください。', 'Check the selected text and source.'));
export const quoteTransferHint = () =>
  t(
    '「引用を追加」では、概要・出典・メモを引き継ぎます。この画面で入力したほかの内容は破棄されます。',
    'Add quote carries over the description, source and note. Other edits here will be discarded.',
  );

export interface Quote {
  text: string;
  url?: string;
  title?: string;
}

// 外部の文章を内部リンク・チェック欄・タグ・非表示コメントなどとして解釈させない。
function literal(line: string) {
  return line
    .replace(/[\\[\]#_*~\x60<]|%(?=%)|=(?==)/g, '\\$&')
    .replace(
      /^([ \t]*)([-+]|[0-9]{1,9}[.)])(?=[ \t]|$)/,
      (_, indent, marker: string) => indent + marker.slice(0, -1) + '\\' + marker.slice(-1),
    );
}

// 元のメモの空白・改行は変えない。再送や同じ選択で同じ引用を重ねない。
export function appendQuote(memo: string | undefined, { text, url, title }: Quote, comment?: string) {
  const source = url === undefined ? '' : safeUrl(url);
  if (
    !text.trim() ||
    text.includes('\0') ||
    text.length > 100000 ||
    (url !== undefined && (!source || source.length > 8192 || !isBareLink(url)))
  )
    throw invalidQuote();
  const body = text
    .trim()
    .split(/\r\n?|\n/)
    .map((line) => '> ' + literal(line))
    .join('\n');
  const label = title?.replace(/\s+/g, ' ').trim();
  const credit = source
    ? '\n\n— ' + (label && label !== source ? literal(label) + ' ' : '') + '<' + source + '>'
    : '';
  const block = body + credit;
  let value = memo ?? '';
  for (const part of [block, comment]) {
    if (!part?.trim() || ('\n\n' + value + '\n\n').includes('\n\n' + part + '\n\n')) continue;
    value += (value ? '\n\n' : '') + part;
  }
  if (value.length > 100000)
    throw new UserError(
      t(
        '引用を追加すると、メモが10万文字を超えます。',
        'The quote would exceed the 100,000 character note limit.',
      ),
    );
  return normalizeMemo(value)!;
}

// Androidの共有画面で案内した最終行のURLだけを出典にする。文中のURLや題名から推定しない。
export function sharedQuote(text: string, title: string): Quote {
  const lines = text.trim().split(/\r\n?|\n/);
  const last = lines.at(-1)!.trim();
  const url = lines.length > 1 && isBareLink(last) && linkInText(last)?.url;
  return url ? { text: lines.slice(0, -1).join('\n'), title, url } : { text, title };
}
