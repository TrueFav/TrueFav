import { appendQuote, invalidQuote, quoteAction } from '../lib/quote';
import { userErrorMessage } from '../lib/user-error';
import { safeUrl } from '../lib/validation';
import { button } from './elements';

export interface QuoteFields {
  url: HTMLInputElement;
  title: HTMLInputElement | HTMLTextAreaElement;
  desc: HTMLTextAreaElement;
  memo: HTMLTextAreaElement;
}

export function readQuote({ url, title, desc }: QuoteFields) {
  return { text: desc.value, title: title.value, url: url.value.trim() };
}

export function insertQuotedMemo(memo: HTMLTextAreaElement, value: string) {
  memo.value = value;
  memo.dispatchEvent(new Event('input', { bubbles: true }));
  memo.focus();
  memo.setSelectionRange(value.length, value.length);
  memo.scrollTop = memo.scrollHeight;
}

// 共有・貼り付け・手入力で同じ操作。引用先を検証してから、未保存の概要だけを移す。
export function quoteButton(
  fields: QuoteFields,
  saved: (url: string) => boolean,
  fail: (message: string) => void,
) {
  const { url, desc, memo } = fields;
  const control = button(quoteAction(false), 'button secondary small move-quote', () => {
    try {
      const source = readQuote(fields);
      if (saved(source.url)) throw invalidQuote();
      const next = appendQuote(memo.value, source);
      desc.value = '';
      desc.dispatchEvent(new Event('input', { bubbles: true }));
      insertQuotedMemo(memo, next);
    } catch (error) {
      fail(userErrorMessage(error, invalidQuote().message));
    }
  });
  // 概要の入力中に一覧全体を毎回調べない。押したときは最新の一覧を再確認する。
  let checked: string | undefined;
  let duplicate = false;
  const refresh = () => {
    const href = safeUrl(url.value.trim());
    if (!href || !desc.value.trim()) {
      control.hidden = true;
      checked = undefined;
      return;
    }
    if (href !== checked) {
      checked = href;
      duplicate = saved(href);
    }
    control.hidden = duplicate;
  };
  url.addEventListener('input', refresh);
  desc.addEventListener('input', refresh);
  refresh();
  return control;
}
