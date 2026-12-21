import { version } from '../../package.json';
import { editionLabel } from './edition';
import { articles } from '../integrations/articles';
import { automations } from '../integrations/automation';
import { uiText } from '../lib/i18n';
import { addDomainTags, clearArticleIndex, setRevisitSite } from '../lib/client';
import { withDomainTag } from '../lib/domain-tags';
import { recoveryControls } from './backup-panel';
import { issuePreview } from './diagnostics';
import { storageHealth } from './storage-health';
import { storageSizePanel } from './storage-size';
import { protectionPanel } from './protection';
import { action, clearPanelUpdates, dialog, toast } from './dialogs';
import { button, el, sampleLink } from './elements';
import { isDemo, library, sampleBodies, web, type LibraryView } from './library-state';
import { languageSelector, policyLinks } from './preferences';
import { showAiSettings } from './settings-ai';
import { socialSettings, switchRow, webSharing } from './social-panel';
import { createStoragePanel } from './storage-panel';
import { handoffButton, releaseButton } from './web-handoff';
import { launcherSettings } from './library-launcher';
import { sidePanelPreferences } from './side-panel-settings';
import { releaseHistory } from './release-notice';
import type { CloudProvider } from '../lib/cloud-auth';
import { backupControls } from './transfer-panel';
import { phixivCoverSetting } from './phixiv-covers';

export type SettingsTab = 'general' | 'social' | 'storage' | 'ai' | 'data';

export function showSettings(view: LibraryView, tab: SettingsTab, suggested?: CloudProvider) {
  const { refresh, render, renderGrid } = view;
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

  const options = [
    ['general', uiText('基本設定', 'General'), 'heart'],
    ['social', web ? uiText('スマホから保存', 'Save from phone') : uiText('SNS連携', 'Social sites'), 'link'],
    ['storage', uiText('保存先と同期', 'Storage & sync'), 'cloud'],
    ['ai', uiText('AI連携', 'AI integration'), 'sparkle'],
    ['data', uiText('バックアップとデータ管理', 'Backups & data'), 'download'],
  ] as const;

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
      case 'social':
        web ? webSharing(panel) : socialSettings(panel);
        break;
      case 'storage': {
        const transfer = handoffButton(view, (provider) => showSettings(view, 'storage', provider));
        const cleanup = releaseButton(view);
        if (transfer && cleanup) {
          const actions = el('div', 'handoff-actions');
          actions.append(transfer, cleanup);
          panel.append(actions);
        }
        showStorage(panel);
        break;
      }
      case 'ai':
        showAiSettings(panel);
        break;
      case 'data':
        showData();
        break;
    }
  }

  function showGeneral() {
    panel.append(languageSelector());
    launcherSettings(panel);
    if (!isDemo && !web) sidePanelPreferences(panel, library.posts);
    if (!isDemo)
      panel.append(
        storageHealth(
          !!automations.backups,
          () => select(options.findIndex(([id]) => id === 'data')),
          () => select(options.findIndex(([id]) => id === 'storage')),
        ),
      );
    if (!isDemo)
      panel.append(
        sampleLink(),
        releaseHistory((tab) => select(options.findIndex(([id]) => id === tab))),
      );

    panel.append(
      switchRow(
        uiText('保存元サイトを自動で記録', 'Record source sites'),
        uiText(
          '新しく保存したURLのドメイン名で絞り込めます。保存元サイトはマイタグやその候補には表示されません。',
          'Filter new items by domain. Sources stay separate from personal tags and suggestions.',
        ),
        'domainTags',
      ),
    );

    // withDomainTag は追加できない場合に元の配列を返す。変更があるカードだけを数える。
    const missing = library.posts.filter((p) => withDomainTag(p.url, p.tags) !== p.tags);
    if (missing.length)
      panel.append(
        button(
          uiText('保存済みの', 'Also add to ') +
            missing.length.toLocaleString() +
            uiText('件にも追加', ' saved items'),
          'button secondary small domain-backfill',
          () => {
            const confirm = dialog(
              uiText('保存済みの項目にドメイン名を追加しますか？', 'Add domains to existing items?'),
              uiText(
                '手動で外した保存元サイトも再び付きます。マイタグと保存日は変わりません。同期中はほかの端末にも反映されます。',
                'This adds back sources you removed. Personal tags and save dates stay the same. Changes will sync if connected.',
              ),
            );

            const apply = button(
              uiText('追加する', 'Add'),
              'button primary',
              () =>
                void action(async () => {
                  apply.disabled = true;
                  try {
                    let count = missing.length;
                    if (isDemo) {
                      library.posts = library.posts.map((p) => ({
                        ...p,
                        tags: withDomainTag(p.url, p.tags),
                      }));
                      render();
                    } else {
                      count = await addDomainTags();
                      await refresh();
                    }

                    confirm.close();
                    toast(count.toLocaleString() + uiText('件にドメイン名を追加しました', ' items updated'));
                  } finally {
                    apply.disabled = false;
                  }
                }),
            );

            confirm.footer.append(
              button(uiText('キャンセル', 'Cancel'), 'button secondary', confirm.close),
              apply,
            );
          },
        ),
      );

    if (!isDemo) panel.append(phixivCoverSetting(renderGrid));

    // Web版では、拡張で取得した本文の利用方法を案内する。
    if (web && articles.search) {
      panel.append(
        el(
          'p',
          'panel-description',
          uiText(
            'このブラウザに保存します。Chrome拡張で取り込んだ記事本文は、同じ保存先と同期するか、JSONLを取り込むと検索できます。',
            'Saved in this browser. Sync or import a JSONL backup to search articles captured by the extension.',
          ),
        ),
      );
    } else if (!web && articles.capture)
      panel.append(
        switchRow(
          uiText('記事の保存時に本文も取得する', 'Save searchable article text'),
          !articles.search
            ? uiText(
                '記事ごとに最大5万字を取り込みます。オフにすると再訪時の更新も止まります。取得済みの本文は同期されます。',
                'Capture up to 50,000 characters per article. Turning this off also stops automatic updates. Saved text still syncs.',
              )
            : uiText(
                '記事ごとに最大5万字を取り込みます。オフにすると再訪時の更新も止まります。取得済みの本文の検索と同期は続きます。',
                'Capture up to 50,000 characters per article. Turning this off also stops automatic updates. Previously captured articles remain searchable and synced.',
              ),
          'indexArticles',
        ),
      );

    // 再訪の処理を外した版でも、以前のサイトごとの設定を解除できる。
    if (!isDemo && !web && (articles.capture || library.revisitSites.length)) {
      const sites = el('div', 'revisit-sites');
      sites.append(
        el('strong', '', uiText('記事を開いたときに本文を更新', 'Update articles when reopened')),
        el(
          'p',
          'field-hint',
          !articles.capture
            ? uiText(
                'この版では再訪時に更新しません。以前の設定はここで解除できます。',
                'This build skips updates on revisit. Remove previous site settings here.',
              )
            : uiText(
                'カードの鉛筆ボタンからサイトごとに設定できます。保存したURLと一致するときだけ確認します。',
                'Set this per site using the pencil on a card. Only exact URL matches are checked.',
              ),
        ),
      );

      for (const site of library.revisitSites) {
        const row = el('div', 'revisit-site');
        row.append(
          el('span', '', site),
          button(
            uiText('停止', 'Stop'),
            'button secondary small',
            () =>
              void action(async () => {
                await setRevisitSite(site, false);
                library.revisitSites = library.revisitSites.filter((s) => s !== site);
                row.remove();
                toast(
                  uiText('このサイトの自動更新を停止しました', 'Automatic updates stopped for this site'),
                );
              }),
          ),
        );
        sites.append(row);
      }
      panel.append(sites);
    }

    panel.append(
      button(
        web
          ? uiText('スマホから保存', 'Save from phone')
          : uiText('SNSの連携を設定する', 'Set up social sites'),
        'button secondary small settings-social-link',
        () => select(options.findIndex(([id]) => id === 'social')),
        'link',
      ),
    );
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
    // 取得や検索を外しても、保存済みの本文は確認・削除できる。
    if (articles.search || articles.capture || library.indexes.size) showSavedArticles();
    if (!isDemo) recoveryControls(panel, view, automations.backups);
    backupControls(panel, view);
  }

  renderTab(tab);
  modal.body.append(tabs, panel);
  if (report) modal.body.append(report.section);
  modal.footer.append(
    ...(report ? [report.trigger] : []),
    button(uiText('閉じる', 'Close'), 'button secondary', modal.close),
  );
}
