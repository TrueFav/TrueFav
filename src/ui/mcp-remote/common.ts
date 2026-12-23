import { uiText } from '../../lib/i18n';
import type { ShareDays } from '../../lib/mcp-duration';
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
  recordCount(result?: RequestCount): void;
}

export const hint = (message: string) => el('p', 'field-hint', message);
export const interval = (days: ShareDays = 7) =>
  uiText(
    '一覧を開いたときと変更時に更新を確認します。AIが検索できるのは最終更新から{0}日間です。AI側で再認証が必要になる場合があります。',
    'Updates are checked when the library opens or changes. Search expires {0} days after the last update. Your AI app may need to reconnect sooner.',
    days,
  );
export const remoteWarning = () =>
  uiText(
    'クラウドのMCP共有を更新できません。古い内容が残っている可能性があります。AI連携で確認してください。',
    'Cloud MCP sharing could not update. Older content may still be available. Check AI settings.',
  );

export function field(title: string, id: string) {
  const label = el('label', 'field-label', title);
  const input = el('input', 'text-input');
  input.id = label.htmlFor = 'remote-' + id;
  input.autocomplete = 'off';
  input.spellcheck = false;
  return { label, input };
}

export const splitLabel = () => uiText('検索用データを分割保存', 'Split search data into files');
export const fullMemoLabel = () => uiText('メモ全文を詳細に含める', 'Include full notes in details');
export const articleLabel = () =>
  uiText('取得済みの記事本文を詳細に含める', 'Include captured article text in details');
