import { UserError } from './user-error';
import { uiText } from './i18n';
import { safeUrl } from './validation';

export interface SharedDraft {
  url: string;
  title: string;
  text: string;
}

// 共有されたリンクは URL の # 以降から取り出し、保存前にリンク先を開かない。
export function sharedDraft(hash: string): SharedDraft | undefined {
  if (!hash.startsWith('#share=')) return;

  const params = new URLSearchParams(hash.slice(1));
  const direct = params.get('share')?.trim() ?? '';
  const text = params.get('text')?.trim() ?? '';
  const title = params.get('title')?.trim() ?? '';

  // URL の指定を優先する。なければ本文中の単独のリンク、最後にタイトルを調べる。
  const check = (s: string) => (/^https?:\/\/[^\s\\]+$/i.test(s) && safeUrl(s)) || '';
  const matches = text.match(/https?:\/\/[^\s<>"「」]+/gi) ?? [];
  const target = direct || (matches.length === 1 ? matches[0] : check(title));
  const url = check(target);

  if (!url || params.getAll('share').length !== 1 || title.length > 2048 || text.length > 100000) {
    throw new UserError(
      uiText(
        '共有するURLを1件選んでください。HTTPまたはHTTPSのリンクを保存できます。',
        'Share one HTTP or HTTPS link at a time.',
      ),
    );
  }

  // URL やタイトルが本文にも入っていたら、下書きでは重複を省く。
  const body = text.replace(target, '').trim();
  return { url, title: check(title) === url ? '' : title, text: body === title ? '' : body };
}

export function shortcutPrefix(page: string): string {
  return new URL('./index.html', page).href + '#share=';
}
