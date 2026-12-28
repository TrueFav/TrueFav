import { uiText } from '../../lib/i18n';
import type { ShareDays } from '../../lib/mcp-duration';
import type { ShareSource } from '../../lib/mcp-publisher';
import type { remoteState } from '../../lib/mcp-remote';
import { el } from '../elements';

export type Remote = NonNullable<Awaited<ReturnType<typeof remoteState>>>;
export type RequestCount = { key: string; count: number; time: number };

// 非同期操作の開始と完了、エラー表示は親パネルに集約する。
export interface PanelActions {
  task(title: string, work: () => Promise<void>, primary?: boolean): HTMLButtonElement;
  tell(message: string, error?: boolean): void;
  draw(): Promise<void>;
}

export interface ReviewActions extends PanelActions {
  status: HTMLElement;
  editSettings?(): void;
  recordCount(result?: RequestCount): void;
}

export const editSettingsLabel = () => uiText('共有設定を変更', 'Edit sharing settings');
export const hint = (message: string) => el('p', 'field-hint', message);

export function sourceNotice(source: ShareSource) {
  const name = { web: 'Web', chrome: 'Chrome', android: 'Android', ios: 'iOS' }[source];
  return uiText(
    '接続したAIには、共有元の種類（{0}）と共有の更新日時、有効期限も伝わります。',
    'Connected AI apps can also see the source app ({0}), when sharing was updated and when it expires.',
    name,
  );
}

export function remoteOption(parent: HTMLElement, title: string, id: string) {
  const checkbox = el('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'remote-' + id;
  checkbox.autocomplete = 'off';
  const row = el('label');
  row.append(checkbox, el('span', '', title));
  parent.append(row);
  return checkbox;
}

export const interval = (days: ShareDays = 7) =>
  uiText(
    '一覧を開いたときと変更時に更新を確認します。AIが検索できるのは最終更新から{0}日間です。AI側で再認証が必要になる場合があります。',
    'Updates are checked when the library opens or changes. Search expires {0} days after the last update. Your AI app may need to reconnect sooner.',
    days,
  );
export function remoteWarning(state?: Remote) {
  if (state?.suspensionConfirmed)
    return uiText(
      '更新に失敗したため、前回の共有を一時停止しました。「今すぐ更新」で再開できます。',
      'The update failed. Previous sharing was paused. Select Update now to resume.',
    );
  return uiText(
    'クラウドのMCP共有を更新できません。古い内容が残っている可能性があります。AI連携で確認してください。',
    'Cloud MCP sharing could not update. Older content may still be available. Check AI settings.',
  );
}

export function field(title: string, id: string) {
  const label = el('label', 'field-label', title);
  const input = el('input', 'text-input');
  input.id = label.htmlFor = 'remote-' + id;
  input.autocomplete = 'off';
  input.spellcheck = false;
  return { label, input };
}

export const splitLabel = () => uiText('検索用データを分割保存', 'Split search data into files');
export const splitSearchHint = () =>
  uiText(
    '通常検索では投稿・概要と許可したメモの各先頭240文字を探します。対応サーバーでは、投稿・概要、メモ、記事本文のどれを探すかAIに伝えると、その項目を共有した範囲の最後まで検索できます。',
    'Regular search covers the first 240 characters of each post, summary and permitted note. On supported servers, ask AI to search one field at a time (post or summary, note, or article text). It can search the entire shared portion of that field.',
  );
export const singleSearchHint = () =>
  uiText(
    '投稿・概要と許可したメモは各先頭2,000文字まで検索できます。記事本文は対象外です。',
    'Search covers the first 2,000 characters of each post, summary and permitted note. Article text is excluded.',
  );
export const fullMemoLabel = () => uiText('メモ全文を詳細に含める', 'Include full notes in details');
export const articleLabel = () =>
  uiText('取得済みの記事本文を詳細に含める', 'Include captured article text in details');
