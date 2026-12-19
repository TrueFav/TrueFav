import { UserError } from './user-error';
import { uiText } from './i18n';
import { inlineLinks } from './text-links';
import { safeUrl } from './validation';

export interface SharedDraft {
  url: string;
  title: string;
  text: string;
}

export function isBareLink(value: string) {
  return /^https?:\/\/[^\s\\]+$/i.test(value) && !/[,;、。，；]https?:\/\//i.test(value);
}

function checkUrl(value: string) {
  const url = isBareLink(value) && safeUrl(value);
  return url && url.length <= 8192 ? url : '';
}

// 本文のリンク表示と同じ規則で、文末の句読点や括弧をURLから外す。
// URLの入力欄に貼った場合も、候補が複数なら勝手に先頭を選ばない。
export function linkInText(text: string) {
  if (!text || text.length > 100000) return;
  // URLだけを渡すアプリでは、検索語の末尾の記号もURLの一部として残す。
  if (isBareLink(text)) {
    const url = checkUrl(text);
    if (url && !/(?:…|\.\.\.)$/.test(text)) return { url, text: '' };
    return;
  }
  const links = inlineLinks(text);
  if (links.length !== 1) return;

  let { start, end } = links[0];
  const url = checkUrl(text.slice(start, end));
  if (!url) return;
  const pair = text.slice(start - 1, start) + text.slice(end, end + 1);
  if (['「」', '『』', '（）', '()', '【】', '〈〉', '“”', '""', '<>'].includes(pair)) {
    start--;
    end++;
  }
  const body = (text.slice(0, start) + text.slice(end)).trim();
  if (/https?:\/\//i.test(body)) return;
  return { url, text: body };
}

export function shareError() {
  return uiText(
    '共有するURLを1件選んでください。HTTPまたはHTTPSのリンクを保存できます。',
    'Share one HTTP or HTTPS link at a time.',
  );
}

// 共有されたリンクは URL の # 以降から取り出し、保存前にリンク先を開かない。
export function sharedDraft(hash: string): SharedDraft | undefined {
  if (!hash.startsWith('#share=')) return;

  const params = new URLSearchParams(hash.slice(1));
  const direct = params.get('share')?.trim() ?? '';
  const text = params.get('text')?.trim() ?? '';
  const title = params.get('title')?.trim() ?? '';

  // URL の指定を優先する。なければ本文中の単独のリンク、最後にタイトルを調べる。
  const link = linkInText(text);
  const url = direct ? checkUrl(direct) : (link?.url ?? checkUrl(title));

  if (!url || params.getAll('share').length !== 1 || title.length > 2048 || text.length > 100000) {
    throw new UserError(shareError());
  }

  // 共有URLと同じリンクだけを省く。先頭部分が似ている別のリンクは壊さない。
  const body = link?.url === url ? link.text : text;
  return { url, title: checkUrl(title) === url ? '' : title, text: body === title ? '' : body };
}

export function shortcutPrefix(page: string, withText = false): string {
  return new URL('./index.html', page).href + (withText ? '#share=&text=' : '#share=');
}

// 保存先が別のサイトになるため、独自ホストやサブディレクトリでは手動作成を案内する。
export function shortcutInstallUrl(page: string, url: string | undefined) {
  if (shortcutPrefix(page, true) !== 'https://truefav.github.io/index.html#share=&text=') return;
  if (url && /^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]{32}$/i.test(url)) return url;
}
