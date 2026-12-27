import { cardHeading } from '../lib/card-heading';
import { currentLanguage, uiText } from '../lib/i18n';
import type { PendingMemoConflict } from '../lib/sync-merge';
import type { Favorite } from '../lib/types';
import { el } from './elements';

// 比較対象は同期担当から渡された本文と日時。手元の一覧はカードを見分ける見出しだけに使う。
// 保存操作や選択方法は画面に任せ、本文はリンクやチェック欄を動かさず原文で比べる。
export function memoComparison(conflict: PendingMemoConflict, cards: readonly Favorite[], textClass: string) {
  const card = cards.find((post) => post.id === conflict.id);
  const title = card?.kind === 'bookmark' ? cardHeading(card).title : card?.text.slice(0, 80);

  function side(label: string, memo: string, updatedAt: string) {
    const time = el('small', '', new Date(updatedAt).toLocaleString(currentLanguage()));
    const text = el('p', textClass, memo || uiText('（メモはありません）', '(No note)'));
    text.tabIndex = 0;
    return { label, time, text };
  }

  return {
    title: title || card?.url || conflict.id,
    local: side(uiText('この端末', 'This device'), conflict.localMemo, conflict.localUpdatedAt),
    remote: side(uiText('クラウド', 'Cloud'), conflict.remoteMemo, conflict.remoteUpdatedAt),
  };
}

// 小さい画面や追加プロファイルでは、1組ずつ端末・クラウドの順に縦に並べる。
export function appendMemoChoices(
  host: HTMLElement,
  notes: ReturnType<typeof memoComparison>,
  control: (choice: 'local' | 'remote', label: string) => HTMLElement,
) {
  host.append(el('h4', '', notes.title));
  for (const choice of ['local', 'remote'] as const) {
    const { label, time, text } = notes[choice];
    time.prepend(label + ' · ');
    host.append(time, text, control(choice, label));
  }
}
