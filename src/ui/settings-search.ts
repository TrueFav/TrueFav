import { matchesSetting, normalizeSetting as normalize } from '../lib/settings-terms';
import { providerOptions } from '../integrations/cloud';
import { localLabel } from '../lib/local-care-labels';
import { migrationCatalog } from '../integrations/migrations';
import { articles } from '../integrations/articles';
import { artworkCovers } from '../integrations/artwork';
import { automations } from '../integrations/automation';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { hasPagePanel } from '../lib/page-panel';
import { pendingMigration } from '../lib/sync';
import { socialInfo } from '../lib/social';
import { el, button } from './elements';
import { isDemo, web, providerNames, library } from './library-state';
import { availableCaptureServices } from './social-options';
import { feedbackLabel } from './diagnostics';
import { guideResults, guideSearchLabel, noSettingsOrHelp, settingsHeading } from './guide-results';
import type { SettingsTab } from './settings';

type Section = readonly [SettingsTab, string, string];
type Entry = { tab: SettingsTab; label: string; selector?: string; terms?: string };

// 未表示のタブを描画すると認証状態の照会や初回案内の消去が走る。
// 検索対象は機能名だけで、アカウント・プロファイル名や入力欄の値は含めない。
function catalog() {
  const items: Entry[] = [];
  const add = (tab: SettingsTab, label: string, selector: string, terms = '') =>
    items.push({ tab, label, selector, terms });
  add('general', uiText('表示言語 / Language', 'Language / 表示言語'), '.language-selector');
  if (!isDemo) {
    add('data', localLabel.drafts(), '.open-drafts', '下書き 復元 期限 drafts');
    add('data', localLabel.offline(), '.open-offline', 'オフライン 保存容量 控え 読書 offline');
    add('data', localLabel.check(), '.guide-transfer', '引き継ぎ 機種変更 同期待ち transfer');
    add(
      'general',
      uiText('ピン留めしたカードを一覧の先頭に表示', 'Show pinned cards first'),
      '.pin-display',
      '固定 表示 ピン 並べ替え pins',
    );
    if (library.sync.summary || library.sync.lastFailure)
      add(
        'storage',
        uiText('前回の同期の詳細', 'Last sync details'),
        '.sync-summary',
        '送信 受信 省略 エラー 時間 sent received error',
      );
    const review = library.sync.needsReconnect ? undefined : pendingMigration();
    if (review?.size)
      add(
        'storage',
        uiText('クラウドの2つの版を比較（{0}件）', 'Compare cloud copies ({0})', String(review.size)),
        '.migration-review',
        '競合 解決 復旧 conflict',
      );
    for (const provider of providerOptions) {
      add('storage', providerNames[provider], '#provider-tab-' + provider, provider);
    }
    add(
      'general',
      uiText('プロファイル', 'Profiles'),
      '.profile-menu',
      uiText('ロックと暗号化', 'Lock and encrypt') +
        ' ' +
        uiText('端末認証を設定', 'Set up device unlock') +
        ' PIN Windows Hello パスワード 指紋 password',
    );
    add('general', uiText('更新履歴', 'Update history'), '.release-open', 'バージョン version');
    add(
      'general',
      uiText('はじめての使い方', 'Getting started'),
      '.settings-start',
      uiText('ヘルプ・使い方', 'User guide'),
    );
    add('general', uiText('詳しい使い方', 'Detailed reference'), '.settings-reference', 'ガイド help');
    if (web || hasPagePanel(webext()))
      add(
        'advanced',
        uiText('サイトのアイコンを表示', 'Show site icons'),
        '[data-setting=siteIcons]',
        'favicon ファビコン',
      );
    if (!web && hasPagePanel(webext())) {
      add(
        'advanced',
        uiText('サイドバー', 'Sidebar'),
        '.side-panel-preferences',
        'パネル 表示 幅 自動 panel',
      );
      add(
        'advanced',
        uiText('クイック検索', 'Quick search'),
        '.quick-search-settings',
        uiText('開いているタブを候補に表示', 'Suggest open tabs') +
          ' ' +
          uiText('Web検索と統合', 'Include web search') +
          ' ' +
          uiText('ショートカットを変更', 'Change shortcut') +
          ' Alt Shift F New Tab',
      );
    }
    if (artworkCovers) add('advanced', 'phixiv', '[data-setting=artworkCovers]', 'pixiv 画像');
    add(
      'data',
      uiText('保存容量の内訳', 'Storage breakdown'),
      '.storage-size',
      '空き容量 サイズ 使用量 size',
    );
    add(
      'data',
      uiText('データの保護状況', 'Data protection'),
      '.protection',
      '未保護 最終保存 バックアップ 経過日数 last copy backup',
    );
    if (automations.backups)
      add('data', uiText('自動バックアップ', 'Automatic backups'), '.recovery-panel', '復旧 履歴');
    if (navigator.locks)
      add(
        'ai',
        uiText('クラウドでAIと共有（MCP）', 'Share with AI via cloud storage (MCP)'),
        '.mcp-remote',
        'ChatGPT Claude Codex 接続コード',
      );
    if (automations.mcp)
      add('ai', uiText('AIの変更履歴', 'AI change history'), '.mcp-inbox', 'MCP 承認 受信箱 inbox');
  }
  add(
    'advanced',
    uiText('保存元サイトを自動で記録', 'Record source sites'),
    '[data-setting=domainTags]',
    'ドメイン domain',
  );
  if (!web && articles.capture)
    add(
      'advanced',
      uiText('記事の保存時に本文も取得する', 'Save searchable article text'),
      '[data-setting=indexArticles]',
      '再訪',
    );
  if (web) {
    add(
      'social',
      uiText('iPhone・iPad', 'iPhone and iPad'),
      '.shortcut-guide',
      'ショートカット iOS Safari shortcut 共有',
    );
    add(
      'social',
      uiText('Android・PC', 'Android and desktop'),
      '.sharing-guide:not(.shortcut-guide)',
      'PWA インストール 共有 テスター Google Play test 테스트 测试 測試',
    );
  } else {
    add(
      'social',
      uiText('保存前に内容を確認', 'Review before saving'),
      '[data-setting=confirmBeforeSave]',
      '右クリック マイタグ',
    );
    add(
      'social',
      uiText('即時保存後に編集欄を表示', 'Show editor after saving'),
      '[data-setting=tagPromptEnabled]',
    );
    for (const network of availableCaptureServices())
      add(
        'social',
        socialInfo[network].name,
        '[data-network="' + CSS.escape(network) + '"]',
        network + ' いいね ブックマーク',
      );
  }
  add(
    'data',
    uiText('コレクションのバックアップ', 'Library backup'),
    '.backup-heading',
    '暗号化 書き出し JSONL HTML Markdown tfbackup export',
  );
  add(
    'data',
    uiText('データを取り込む', 'Import data'),
    '.import-heading',
    'インポート 移行 復元 ブックマーク JSONL tfbackup restore ' +
      migrationCatalog.map((item) => item.name + ' ' + item.format).join(' '),
  );
  return items;
}

// 既存の設定一覧から、説明に対応する箇所を探す。版にない項目の説明はタブまで。
function guideSelector(key: string) {
  switch (key) {
    case 'storage-size':
      return '.storage-size';
    case 'local-care':
      return '.guide-transfer';
    case 'storage-restore':
    case 'migration':
      return '.import-heading';
    case 'backup':
      return '.backup-heading';
    case 'profiles':
      return '.profile-menu';
    case 'side-panel':
      return '.side-panel-preferences';
    case 'quick-search':
    case 'new-tab':
      return '.quick-search-settings';
    case 'iphone':
      return '.shortcut-guide';
    case 'cloud-mcp':
      return '.mcp-remote';
    case 'pin-order':
      return '.pin-display';
    case 'pixiv-covers':
      return '[data-setting=artworkCovers]';
    case 'advanced':
      return '[data-setting=domainTags]';
  }
}
export function settingsSearch(
  options: readonly Section[],
  panel: HTMLElement,
  select: (index: number) => void,
  showFeedback?: () => void,
) {
  const container = el('div', 'settings-find');
  const field = el('input', 'text-input');
  field.type = 'search';
  field.autocomplete = 'off';
  field.placeholder = guideSearchLabel();
  field.spellcheck = false;
  field.autocomplete = 'off';
  field.setAttribute('aria-label', field.placeholder);
  const list = el('div', 'settings-matches');
  const empty = el('p', 'field-hint', noSettingsOrHelp());
  empty.setAttribute('role', 'status');

  // 設定項目と説明文中のリンクは同じ経路で移動する。値や権限は変えない。
  function reveal(index: number, tab: SettingsTab, selector?: string) {
    field.value = '';
    render();
    select(index);
    if (!selector) return;
    const target = panel.querySelector<HTMLElement>(selector);
    if (!target) return;
    // 接続ボタンを押さず、選択したサービスの説明タブだけを表示する。
    if (tab === 'storage' && target.matches('.provider-card[role=tab]')) target.click();
    for (let node: HTMLElement | null = target; node && node !== panel; node = node.parentElement)
      if (node instanceof HTMLDetailsElement) node.open = true;
    if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
    target.classList.add('settings-found');
    setTimeout(() => target.classList.remove('settings-found'), 2600);
  }

  const help = guideResults(web ? 'web' : 'extension', (tab, entry, target) => {
    const index = options.findIndex(([id]) => id === tab);
    if (index < 0 || (isDemo && (tab === 'storage' || tab === 'ai'))) return;
    const selector = guideSelector(target) ?? guideSelector(entry.anchor) ?? guideSelector(entry.section);
    const topic = selector && catalog().find((item) => item.tab === tab && item.selector === selector);
    return {
      textContent: topic ? topic.label : options[index][1],
      click: () => reveal(index, tab, topic ? topic.selector : undefined),
    };
  });
  container.append(field, list);
  function render() {
    list.replaceChildren();
    list.scrollTop = 0;
    const query = normalize(field.value);
    const count = help.update(query);
    if (!query) return;
    const words = query.split(/\s+/);
    // 報告・提案はどのタブからでも開ける。入力途中の設定や接続画面は維持する。
    if (showFeedback) {
      const label = feedbackLabel();
      const terms = normalize(
        [
          label,
          uiText('不具合の報告', 'Report a bug'),
          uiText('GitHubで改善を提案', 'Suggest an improvement on GitHub'),
          uiText('不具合報告用の診断情報', 'Diagnostics for bug reports'),
          'feedback フィードバック リクエスト',
        ].join(' '),
      );
      if (words.every((word) => terms.includes(word))) {
        list.append(
          button(label, 'settings-match', () => {
            field.value = '';
            render();
            showFeedback();
          }),
        );
      }
    }
    // 同じ設定画面を開いたままでも同期結果や比較待ちの有無が変わる。
    const entries: Entry[] = [
      ...options.map(([tab, label]) => ({ tab, label, terms: tab === 'storage' ? 'クラウド sync' : '' })),
      ...catalog(),
    ];
    const sorted = [...entries].sort(
      (a, b) => Number(normalize(b.label) === query) - Number(normalize(a.label) === query),
    );
    for (const { tab, label, selector, terms } of sorted) {
      const index = options.findIndex(([id]) => id === tab);
      if (index < 0) continue;
      const group = options[index][1];
      const topic = normalize([label, terms].join(' '));
      // 「バックアップ」だけで同じタブの全項目が候補になるのを避ける。
      const section = normalize(group);
      if (!matchesSetting(words, topic, section)) continue;
      const entry = button(label, 'settings-match', () => reveal(index, tab, selector));
      if (selector) entry.append(el('small', '', group));
      list.append(entry);
    }
    if (list.childElementCount) list.prepend(el('h3', 'guide-group-title', settingsHeading()));
    if (count) list.append(help.panel);
    if (!list.childElementCount) list.append(empty);
  }
  field.addEventListener('input', render);
  container.addEventListener('keydown', (event) => {
    if (event.isComposing || !field.value) return;
    const buttons = [...list.querySelectorAll('button')].filter((btn) => !btn.closest('[hidden]'));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      field.value = '';
      render();
      field.focus();
    } else if (event.key === 'Enter' && i === -1) {
      event.preventDefault();
      buttons[0]?.click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      (buttons[i + (event.key === 'ArrowDown' ? 1 : -1)] ?? field).focus();
    }
  });
  return container;
}
