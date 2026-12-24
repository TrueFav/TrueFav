import { articles } from '../integrations/articles';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { hasPagePanel } from '../lib/page-panel';
import { addDomainTags, setRevisitSite } from '../lib/client';
import { withDomainTag } from '../lib/domain-tags';
import { action, dialog, panelUpdates, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, web, type LibraryView } from './library-state';
import { artworkCovers } from '../integrations/artwork';
import { chromeIconSetting } from './chrome-icon-settings';
import { quickSearchSettings } from './search-settings';
import { sidePanelPreferences } from './side-panel-settings';
import { switchRow } from './setting-switch';
import { webIconSetting } from './web-icon-settings';

export function showAdvancedSettings(panel: HTMLElement, view: LibraryView) {
  const { refresh, render, renderGrid } = view;

  if (!isDemo && !web) {
    const api = webext();
    if (hasPagePanel(api)) {
      panel.append(el('h3', 'preference-group', uiText('検索とサイドバー', 'Search and sidebar')));
      const stopSidebar = sidePanelPreferences(panel, library.posts, api);
      const stopSearch = quickSearchSettings(panel, api);
      panel.append(el('h3', 'preference-group', uiText('アイコンと画像', 'Icons and images')));
      const stopIcons = chromeIconSetting(panel, api);
      panelUpdates.stopPanelPreferences = () => {
        stopSidebar();
        stopSearch();
        stopIcons();
      };
    }
  }
  if (!isDemo && web)
    panel.append(
      el('h3', 'preference-group', uiText('アイコンと画像', 'Icons and images')),
      webIconSetting(),
    );
  if (!isDemo && artworkCovers) {
    const covers = artworkCovers.setting(renderGrid, toast);
    covers.dataset.setting = 'artworkCovers';
    panel.append(covers);
  }

  panel.append(
    el('h3', 'preference-group', uiText('保存する情報', 'What to save')),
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
              toast(uiText('このサイトの自動更新を停止しました', 'Automatic updates stopped for this site'));
            }),
        ),
      );
      sites.append(row);
    }
    panel.append(sites);
  }
}
