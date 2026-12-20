import { currentLanguage, uiText } from '../lib/i18n';
import type { Difference } from '../lib/handoff-cleanup';
import { button, el } from './elements';

export type HandoffTarget = 'storage' | 'data' | 'ai';

export function aiHandoffHelp(open: boolean) {
  const help = el('details', 'handoff-help');
  help.id = 'handoff-ai-guide';
  help.open = open;
  const steps = el('ol');
  steps.append(
    el(
      'li',
      '',
      uiText(
        'Web版の「AI連携」で共有範囲と権限を控え、未処理の依頼を確認します。変更を承認したら、もう一度同期またはコピーを済ませてください。',
        'In AI integration in the web app, note the sharing scope and permissions and review pending requests. Sync or copy again after approving changes.',
      ),
    ),
    el(
      'li',
      '',
      uiText(
        '移行するときは、Web版でクラウドの「接続を解除」またはPCの「自動更新を停止」を選びます。以前の検索用データは削除または空になることがあります。',
        'When ready to switch, choose Disconnect for cloud sharing or Stop automatic updates for a local file in the web app. The old search data may be deleted or cleared.',
      ),
    ),
    el(
      'li',
      '',
      uiText(
        '拡張版の「AI連携」で共有範囲と権限を選び直します。クラウドは新しいコードでAIを再接続し、PCでは出力先とAIが読むファイルを合わせます。',
        'In the extension, set the scope and permissions again. For cloud sharing, reconnect the AI with a new code. For local sharing, point the AI to the new export file.',
      ),
    ),
    el(
      'li',
      '',
      uiText(
        'AIから共有対象のカードを検索できたら、Web版の容量を解放できます。確認が済むまでWeb版のカードは残してください。',
        'Keep the web app cards until the AI can find a shared card. Then you can free up web app storage.',
      ),
    ),
  );
  help.append(
    el('summary', '', uiText('AI連携（MCP）を引き継ぐには', 'Moving AI integration (MCP) to the extension')),
    steps,
  );
  return help;
}

export function backupWarning(leave: (target: HandoffTarget) => void) {
  const warning = el('aside', 'handoff-warning');
  warning.id = 'cleanup-backup-warning';
  const sync = button(
    uiText('拡張版の同期を確認', 'Check sync in the extension'),
    'button secondary small',
    () => leave('storage'),
  );
  const backup = button(
    uiText('バックアップの設定を開く', 'Open backup settings'),
    'button secondary small',
    () => leave('data'),
  );
  sync.id = 'cleanup-sync';
  backup.id = 'cleanup-backup';
  warning.append(
    el(
      'strong',
      '',
      uiText('拡張版の同期完了を確認できません', 'Sync in the extension could not be confirmed'),
    ),
    el(
      'div',
      '',
      uiText(
        '拡張版にしかカードが残らない場合、拡張を削除すると復元できなくなるおそれがあります。先に同期を完了するか、JSONLを別の場所に保存してください。',
        'If the extension holds your only copy, uninstalling it could cost you your cards. Finish syncing or save a JSONL backup elsewhere before removing the web copy.',
      ),
    ),
    sync,
    backup,
  );
  return warning;
}

export type CardDifference = { label: string; reasons?: Difference[] };

// 表示は利用者が開いたときだけ。タイトルやメモはこのタブの保存内容から作ったテキストで描画する。
export function differenceList(cards: CardDifference[]) {
  const names: Record<Difference, string> = {
    missing: uiText('拡張版の一覧にありません', 'Not in the extension library'),
    memo: uiText('メモ', 'Note text'),
    tags: uiText('マイタグ', 'My tags'),
    images: uiText('画像・動画', 'Images and videos'),
    text: uiText('タイトル・投稿文・概要', 'Title, post or summary'),
    article: uiText('記事本文', 'Article text'),
    time: uiText('保存・更新日時', 'Saved or updated time'),
    other: uiText('その他のカード情報', 'Other card details'),
  };
  const format = new Intl.ListFormat(currentLanguage(), { type: 'unit' });
  const details = el('details', 'handoff-help');
  details.id = 'cleanup-differences';
  const summary = el(
    'summary',
    '',
    uiText(
      '一致しなかったWeb版のカードを確認（{0}件）',
      'Review unmatched web app cards ({0})',
      cards.length.toLocaleString(currentLanguage()),
    ),
  );
  const list = el('ol');
  const more = button(uiText('さらに表示', 'Show more'), 'button secondary small', show);
  const limit = 10;
  let results = cards;
  let offset = 0;
  function show() {
    for (const { label, reasons } of results.slice(offset, offset + limit)) {
      const item = el('li', '', label);
      if (reasons) {
        const row = el('div', 'cleanup-reasons');
        if (reasons[0] === 'missing') row.append(el('strong', '', names.missing));
        else {
          row.append(
            el('strong', '', uiText('異なる項目', 'Fields that differ')),
            el('span', '', format.format(reasons.map((key) => names[key]))),
          );
        }
        item.append(row);
      }
      list.append(item);
    }
    offset += limit;
    more.hidden = offset >= results.length;
  }
  details.append(summary);
  if (cards.length > limit) {
    const query = el('input', 'cleanup-filter');
    query.type = 'search';
    query.autocomplete = 'off';
    query.spellcheck = false;
    query.placeholder = uiText('見出しで絞り込む', 'Filter by card heading');
    query.setAttribute('aria-label', query.placeholder);
    const count = el('span');
    count.setAttribute('aria-live', 'polite');
    query.addEventListener('input', () => {
      const text = query.value.trim().toLowerCase();
      results = text ? cards.filter(({ label }) => label.toLowerCase().includes(text)) : cards;
      count.textContent = text
        ? uiText(
            '該当するカード {0}件',
            'Matching cards: {0}',
            results.length.toLocaleString(currentLanguage()),
          )
        : '';
      list.replaceChildren();
      list.scrollTop = offset = 0;
      show();
    });
    details.append(query, count);
  }
  details.addEventListener('toggle', () => {
    if (details.open && !offset) show();
  });
  details.append(list, more);
  return details;
}
