import { currentLanguage, uiText } from '../lib/i18n';
import { button, el, guideLink, icon } from './elements';
import { syncGuidance } from './sync-guidance';

interface EmptyLibraryOptions {
  web: boolean;
  loadFailed: boolean;
  trashCount: number;
  handoff?: HTMLButtonElement;
  addBookmark(): void;
  openTrash(): void;
  openSettings(tab: 'social' | 'data' | 'storage'): void;
}

export function emptyLibrary(options: EmptyLibraryOptions) {
  const { web, loadFailed, trashCount, addBookmark, openTrash, openSettings } = options;
  const empty = el('div', 'empty-state');
  const actions = el('div', 'empty-actions');
  const guide = web && guideLink(uiText('使い方を見る', 'View guide'));

  // 読み込み失敗を初回起動と区別し、再試行と別に保存された復元履歴へ案内する。
  if (loadFailed) {
    actions.append(
      button(uiText('再読み込み', 'Reload'), 'button primary', () => location.reload(), 'refresh'),
      button(uiText('データ管理を開く', 'Open data management'), 'button secondary', () =>
        openSettings('data'),
      ),
    );
    empty.append(
      el('h2', '', uiText('ライブラリを読み込めませんでした', 'Couldn’t open your library')),
      el(
        'p',
        '',
        uiText('ページを再読み込みして、もう一度お試しください。', 'Reload the page and try again.'),
      ),
      actions,
    );
    if (guide) empty.append(guide);
    return empty;
  }

  // 最後のカードを削除した直後は、元に戻せる場所を先に示す。
  if (trashCount) {
    empty.append(
      el('h2', '', uiText('お気に入り一覧は空です', 'Your library is empty')),
      el(
        'p',
        '',
        uiText(
          'ゴミ箱に{0}件あります。完全に削除される前なら復元できます。',
          'You can still restore items from the trash ({0}) before they are permanently deleted.',
          trashCount.toLocaleString(currentLanguage()),
        ),
      ),
    );
    actions.append(button(uiText('ゴミ箱を開く', 'Open trash'), 'button primary', openTrash, 'trash'));
  } else {
    const illustration = el('div', 'empty-illustration');
    illustration.setAttribute('aria-hidden', 'true');
    illustration.append(icon('heart'), el('span', 'floating-tag', uiText('# 好き', '# Favorite')));
    empty.append(
      illustration,
      el('h2', '', uiText('最初の「好き」を集めよう。', 'Save your first favorite')),
      el(
        'p',
        '',
        uiText(
          'お気に入りはこのブラウザに保存されます。同期は任意です。',
          'Your favorites are saved in this browser. Sync is optional.',
        ),
      ),
      el(
        'p',
        '',
        uiText(
          'この端末での保存・検索では、カードやメモの内容、検索語を開発者に送りません。',
          'Saving and searching on this device does not send your cards, notes or search terms to the developer.',
        ),
      ),
      el(
        'p',
        '',
        web
          ? uiText(
              'スマホでは共有メニューかリンクの貼り付けで追加できます。',
              'Choose TrueFav from your phone’s share menu or copy and paste a link.',
            )
          : uiText(
              'ページを右クリックして「このページをTrueFavに保存」も使えます。',
              'You can also right-click a page and choose “Save this page to TrueFav”.',
            ),
      ),
    );
  }

  if (guide) empty.append(guide);
  actions.append(
    button(
      uiText('URLを貼り付ける', 'Paste a URL'),
      trashCount ? 'button secondary' : 'button primary',
      addBookmark,
      'plus',
    ),
  );
  if (!web && !trashCount) {
    actions.append(
      button(
        uiText('SNS連携を設定', 'Set up social sites'),
        'button secondary',
        () => openSettings('social'),
        'link',
      ),
    );
  }
  const backup = button(
    uiText('バックアップを取り込む', 'Import backup'),
    'button secondary',
    () => {
      openSettings('data');
      // データ管理には複数の設定が並ぶ。ファイルを選ぶ操作は利用者に任せる。
      document.querySelector<HTMLInputElement>('dialog[open] .upload-area input')?.focus();
    },
    'upload',
  );
  if (trashCount) actions.append(backup);
  empty.append(actions);

  if (!trashCount) {
    const demo = el('div', 'empty-demo');
    const tour = el(
      'a',
      'demo-link',
      uiText('保存・検索・AI活用を3ステップで試す', 'Try saving, searching and AI in three steps'),
    );
    tour.href = './index.html?demo=1&tour=1&lang=' + currentLanguage();
    tour.append(icon('arrow'));
    demo.append(
      tour,
      el('small', '', uiText('デモでの変更は保存されません。', 'Changes in the demo won’t be saved.')),
    );
    empty.append(demo);

    // 開いた時点ではクラウドに接続しない。引き継ぎ方法は利用者が選ぶ。
    const { recommendation, benefits } = syncGuidance(web);
    const transfer = el('section', 'empty-transfer');
    const choices = el('div', 'empty-actions');
    if (options.handoff) {
      options.handoff.id = 'handoff-open';
      choices.append(options.handoff);
    }
    choices.append(
      button(
        uiText('保存先と同期', 'Storage & sync'),
        'button secondary',
        () => openSettings('storage'),
        'cloud',
      ),
      backup,
    );
    transfer.append(
      el('h3', '', recommendation ?? uiText('すでにTrueFavをお使いですか？', 'Already using TrueFav?')),
    );
    if (recommendation) transfer.append(el('p', '', benefits));
    transfer.append(
      el(
        'p',
        '',
        options.handoff
          ? uiText(
              'このChromeのWeb版を開き、同じ保存先で同期するか、カードを一度だけコピーできます。',
              'Open the web app in this Chrome profile to sync with the same storage or copy your cards once.',
            )
          : uiText(
              'Web版と拡張版は別々に保存します。元の一覧と同じクラウドに接続するか、元の一覧から書き出したJSONLを取り込めます。',
              'The web app and extension store cards separately. Connect to the same cloud storage or import a JSONL backup from your other library.',
            ),
      ),
      choices,
    );
    empty.append(transfer);
  }
  return empty;
}
