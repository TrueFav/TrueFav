import { connectionsTitle, connectionsGuide, transferTitle, transferGuide } from './library-guides';
import { webCare, webCareButtons } from './local-care-web';
import { browserPlatform } from './app-platform';
import { settingsSections, type SettingsTab } from './settings-sections';
import { settingsSearch } from './settings-search';
import { version } from '../../package.json';
import { editionLabel } from './edition';
import { articles } from '../integrations/articles';
import { automations } from '../integrations/automation';
import { uiText } from '../lib/i18n';
import { introText } from '../lib/onboarding-text';
import { clearArticleIndex } from '../lib/client';
import { recoveryControls } from './backup-panel';
import { pinDisplaySetting } from './card-pins';
import { issuePreview } from './diagnostics';
import { storageHealth } from './storage-health';
import { storageSizePanel } from './storage-size';
import { protectionPanel } from './protection';
import { action, clearPanelUpdates, dialog, toast } from './dialogs';
import { button, el, guideLink, helpPath, sampleLink } from './elements';
import { officialSite } from '../lib/launcher-protocol';
import { isDemo, library, sampleBodies, web, type LibraryView } from './library-state';
import { languageSelector, policyLinks } from './preferences';
import { showAiSettings } from './settings-ai';
import { socialSettings } from './social-panel';
import { socialFeedsPanel, socialFeedsTitle, revealSocialFeeds } from './social-feeds';
import { browserFeeds } from '../lib/feed-session';
import { webSharing } from './web-sharing';
import { createStoragePanel } from './storage-panel';
import { handoffButton, releaseButton } from './web-handoff';
import { launcherSettings, otherLibraryButton } from './library-launcher';
import { showAdvancedSettings } from './settings-advanced';
import { releaseHistory } from './release-notice';
import type { CloudProvider } from '../lib/cloud-auth';
import { backupControls } from './transfer-panel';
import { inProfile } from '../lib/profile-context';
import { profileButton } from './profile-panel';
import { profileStatusPanel } from './profile-session';

export type { SettingsTab } from './settings-sections';

function guides(startGuide?: LibraryView['startGuide']) {
  const links = el('div', 'settings-guides');
  const start = guideLink(startGuide ? introText.how() : introText.start());
  const examples = guideLink(uiText('目的別の使い方を見る', 'Explore ways to use TrueFav'));
  const reference = guideLink(uiText('詳しい使い方', 'Detailed reference'));
  // Web版は設置先、ガイドを同梱しない拡張版は公式サイトを開く。
  const href = web ? helpPath('guide') : new URL(helpPath('guide'), officialSite).href;
  start.href = href;
  examples.href = href + '#use-cases';
  reference.href = href + '#contents';
  start.classList.add('settings-start');
  reference.classList.add('settings-reference');
  if (startGuide) {
    links.append(
      button(
        introText.start(),
        'button secondary small onboarding-open',
        () => {
          const modal = dialog(introText.start());
          modal.body.append(startGuide());
        },
        'sparkle',
      ),
    );
  }
  links.append(start, examples, reference, sampleLink());
  return links;
}

export function showLibraryGuide(view: LibraryView, kind: 'transfer' | 'connections') {
  if (isDemo || (inProfile() && kind !== 'transfer')) return;
  const modal = dialog(kind === 'transfer' ? transferTitle() : connectionsTitle());
  const sync = () => showSettings(view, 'storage');
  const advanced = () => showSettings(view, 'advanced');
  const backup = () => {
    showSettings(view, 'data');
    const target = document.querySelector<HTMLElement>('#settings-panel .backup-heading');
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
  };
  const content =
    kind === 'transfer'
      ? transferGuide(library.posts.length, { sync: inProfile() ? undefined : sync, backup }, webCare(view))
      : connectionsGuide({
          sync,
          images: advanced,
          search: web ? undefined : advanced,
          ai: () => showSettings(view, 'ai'),
        });
  modal.body.append(content);
}

export function showSettings(
  view: LibraryView,
  tab: SettingsTab,
  suggested?: CloudProvider,
  fromNotice?: 'history' | 'review' | 'ai' | 'backup',
) {
  if (inProfile()) {
    if (tab !== 'data') return profileStatusPanel();
    const transfer = dialog(uiText('バックアップとデータ管理', 'Backups & data'));
    const jumps = el('nav', 'settings-jumps');
    jumps.append(
      button(transferTitle(), 'guide-transfer', () => showLibraryGuide(view, 'transfer'), 'arrow'),
      ...webCareButtons(view),
    );
    transfer.body.append(jumps);
    backupControls(transfer.body, view);
    recoveryControls(transfer.body, view, automations.backups);
    return;
  }
  const { refresh, renderGrid } = view;
  const modal = dialog(uiText('TrueFavの設定', 'TrueFav settings'), editionLabel());
  modal.box.classList.add('settings-dialog');

  const showStorage = createStoragePanel(modal.box, () => renderTab('storage'), suggested);
  const report = isDemo ? undefined : issuePreview(version, !!automations.backups);

  const tabs = el('div', 'settings-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-labelledby', 'dialog-title');
  const panel = el('div', 'settings-panel');
  panel.id = 'settings-panel';
  panel.setAttribute('role', 'tabpanel');
  panel.tabIndex = 0;

  const platform = browserPlatform();
  const options = settingsSections(platform);

  // 選択中のタブを押し直しても、入力や確認中の内容を消さない。
  function select(index: number) {
    if (buttons[index].tabIndex === -1) renderTab(options[index][0]);
    buttons[index].focus();
  }

  const buttons = options.map(([id, label, name], index) => {
    const btn = button(label, 'settings-tab', () => select(index), name);
    btn.id = `settings-tab-${id}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-controls', panel.id);
    btn.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const count = options.length;
      let next: number;
      switch (event.key) {
        case 'ArrowRight':
          next = (index + 1) % count;
          break;
        case 'ArrowLeft':
          next = (index + count - 1) % count;
          break;
        case 'ArrowUp':
        case 'ArrowDown':
          // タブは2段。上下キーで同じ列のもう一方へ移る。
          next = (index + count / 2) % count;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = count - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      select(next);
    });
    return btn;
  });
  tabs.append(...buttons);

  function renderTab(active: SettingsTab) {
    // 前のタブに届く同期やバックアップの通知を外してから、表示を入れ替える。
    clearPanelUpdates();
    report?.close();
    panel.replaceChildren();
    buttons.forEach((btn, index) => {
      const selected = options[index][0] === active;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', `settings-tab-${active}`);

    if (isDemo)
      panel.append(
        el(
          'div',
          'notice',
          uiText(
            'デモ表示中です。変更は保存されず、ストレージへの接続も行いません。',
            'Demo mode. Changes are temporary and storage connections are disabled.',
          ),
        ),
      );

    switch (active) {
      case 'general':
        showGeneral();
        break;
      case 'advanced':
        showAdvancedSettings(panel, view);
        break;
      case 'social':
        platform.supports('browserSharing') ? webSharing(panel) : socialSettings(panel);
        if (platform.supports('socialFeeds')) panel.prepend(socialFeedsPanel(browserFeeds, refresh));
        break;
      case 'storage': {
        const transfer = handoffButton(view, (provider) => showSettings(view, 'storage', provider));
        const cleanup = releaseButton(view);
        const other = otherLibraryButton();
        if (other || transfer) {
          const actions = el('div', 'handoff-actions');
          if (other) actions.append(other);
          if (transfer) actions.append(transfer);
          if (cleanup) actions.append(cleanup);
          panel.append(actions);
        }
        showStorage(panel);
        break;
      }
      case 'ai':
        showAiSettings(panel, fromNotice === 'review');
        break;
      case 'data':
        showData();
        break;
    }
  }

  function showGeneral() {
    panel.append(languageSelector());
    if (!isDemo) panel.append(profileButton());
    launcherSettings(panel);
    if (!isDemo) panel.append(pinDisplaySetting(renderGrid));
    if (!isDemo)
      panel.append(
        storageHealth(
          !!automations.backups,
          () => select(options.findIndex(([id]) => id === 'data')),
          () => select(options.findIndex(([id]) => id === 'storage')),
        ),
      );
    const actions = el('div', 'settings-shortcuts');
    if (!web)
      actions.append(
        button(
          uiText('SNSの連携を設定する', 'Set up social sites'),
          'button secondary small settings-social-link',
          () => select(options.findIndex(([id]) => id === 'social')),
          'link',
        ),
      );
    if (!isDemo) actions.append(releaseHistory((tab) => select(options.findIndex(([id]) => id === tab))));
    if (actions.childElementCount) panel.append(actions);
    if (!isDemo) panel.append(guides(view.startGuide));
    panel.append(
      el('h3', 'settings-data-title', uiText('データの保存先', 'Where your data is stored')),
      el(
        'p',
        'field-hint',
        uiText(
          '保存と検索はブラウザ内で行います。同期を使うと、選んだクラウドに直接送ります。公式のクラウドAI連携では、TrueFavのサーバーが共有内容を一時的に読み取ります。カードやメモの内容はサーバーに保存せず、接続に必要な認証情報や有効期限、ファイルの照合情報などを保管します。',
          'Cards and notes are stored and searched in your browser. Sync sends them directly to your chosen cloud. The official TrueFav AI server processes shared content temporarily. It keeps credentials, expiry dates and file verification data. It does not store your cards or notes.',
        ),
      ),
      policyLinks(),
    );
    if (!isDemo)
      panel.append(
        button(
          connectionsTitle(),
          'button secondary small guide-connections',
          () => showLibraryGuide(view, 'connections'),
          'lock',
        ),
      );
  }

  function showSavedArticles() {
    const bytes = [...library.indexes.values()].reduce((total, entry) => total + entry.bytes, 0);
    const size =
      bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB';

    panel.append(
      el(
        'h3',
        'panel-title',
        articles.search ? uiText('記事の全文検索', 'Full-text search') : uiText('記事本文', 'Article text'),
      ),
      el(
        'p',
        'panel-description',
        uiText('この端末の本文と索引は', 'Articles indexed locally: ') +
          library.indexes.size.toLocaleString() +
          uiText('件、約', ' · About ') +
          size +
          uiText(
            'です。本文は同期とJSONLバックアップの対象です。索引は端末ごとに作成します。',
            '. Article text is synced and included in JSONL backups. Indexes are built on each device.',
          ),
      ),
    );

    // 本文だけを消してカードとメモは残す。同期先からも消えるため、実行前に確認する。
    if (library.indexes.size)
      panel.append(
        button(
          uiText('検索用の本文をすべて削除', 'Remove all article text'),
          'button danger-quiet small',
          () => {
            const confirm = dialog(
              uiText('検索用の本文をすべて削除しますか？', 'Remove all searchable article text?'),
              (isDemo
                ? ''
                : uiText(
                    'この端末にある本文の削除は、同期先とほかの端末にも反映されます。',
                    'This also removes article text from cloud storage and other devices. ',
                  )) +
                (!articles.capture || web
                  ? uiText(
                      'ブックマーク、概要、タグ、メモとゴミ箱内の本文は残ります。',
                      'Bookmarks, summaries, tags, notes and article text in the trash remain.',
                    )
                  : uiText(
                      'ブックマーク、概要、タグ、メモとゴミ箱内の本文は残ります。本文を再取得するには各ページを開いて再保存してください。',
                      'Bookmarks, summaries, tags, notes and article text in the trash remain. Save the original pages again to recapture their text.',
                    )),
            );

            confirm.footer.append(
              button(uiText('キャンセル', 'Cancel'), 'button secondary', confirm.close),
              button(
                uiText('本文を削除する', 'Remove text'),
                'button danger',
                () =>
                  void action(async () => {
                    if (isDemo) {
                      for (const p of library.posts) {
                        library.indexes.delete(p.id);
                        sampleBodies.delete(p.id);
                      }
                      renderGrid();
                    } else {
                      await clearArticleIndex();
                      await refresh();
                    }

                    confirm.close();
                    toast(uiText('検索用の本文を削除しました', 'Article text removed'));
                  }),
                'trash',
              ),
            );
          },
          'trash',
        ),
      );

    panel.append(el('hr', 'section-divider'));
  }

  function showData() {
    if (!isDemo)
      panel.append(
        protectionPanel(() => select(options.findIndex(([id]) => id === 'storage'))),
        storageSizePanel(),
      );
    // 項目の多いデータ管理では、迷いやすい操作に直接移動できるようにする。
    const jumps = el('nav', 'settings-jumps');
    jumps.setAttribute('aria-label', uiText('バックアップとデータ管理', 'Backups & data'));
    function jump(label: string, selector: string) {
      const target = panel.querySelector<HTMLElement>(selector);
      if (!target) return;
      jumps.append(
        button(label, 'text-button', () => {
          if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.tabIndex = -1;
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'start' });
        }),
      );
    }
    // 取得や検索を外しても、保存済みの本文は確認・削除できる。
    if (articles.search || articles.capture || library.indexes.size) showSavedArticles();
    if (!isDemo) recoveryControls(panel, view, automations.backups);
    backupControls(panel, view);
    if (platform.supports('socialFeeds'))
      jumps.append(
        button(socialFeedsTitle(), 'text-button', () => {
          renderTab('social');
          revealSocialFeeds();
        }),
      );
    jump(uiText('自動バックアップ', 'Automatic backups'), '.recovery-panel');
    jump(uiText('コレクションのバックアップ', 'Library backup'), '.backup-heading');
    jump(uiText('データを取り込む', 'Import data'), '.import-heading');
    if (!isDemo)
      jumps.prepend(
        button(transferTitle(), 'guide-transfer', () => showLibraryGuide(view, 'transfer'), 'arrow'),
        ...webCareButtons(view),
      );
    if (jumps.childElementCount) panel.prepend(jumps);
  }

  renderTab(tab);
  modal.body.append(settingsSearch(options, panel, select, report?.show), tabs, panel);
  if (fromNotice) {
    // 直接開くのは通知を選んだ最初の1回だけ。タブ切り替えでは未反映の内容を取りに行かない。
    const selector =
      fromNotice === 'backup' ? '.backup-heading' : fromNotice === 'history' ? '.mcp-inbox' : '.mcp-remote';
    fromNotice = undefined;
    const target = panel.querySelector<HTMLElement>(selector);
    if (target) {
      if (target instanceof HTMLDetailsElement) target.open = true;
      const focus = target.querySelector('summary') ?? target;
      if (focus === target) focus.tabIndex = -1;
      focus.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
  }
  if (report) modal.body.append(report.section);
  modal.footer.append(
    ...(report ? [report.trigger] : []),
    button(uiText('閉じる', 'Close'), 'button secondary', modal.close),
  );
}
