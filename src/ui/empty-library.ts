import { helpLabel, restoreLabel, separateLibraryHint } from '../lib/empty-library-text';
import { transferTitle } from '../lib/local-care-labels';
import { webext } from '../lib/extension';
import { currentLanguage, uiText } from '../lib/i18n';
import { hasPagePanel } from '../lib/page-panel';
import { button, el, guideLink, icon } from './elements';
import { focusMigrationSource } from './migration-picker';
import { syncGuidance } from './sync-guidance';

interface EmptyLibraryOptions {
  additionalSaveActions?(): HTMLButtonElement[];
  web: boolean;
  loadFailed: boolean;
  trashCount: number;
  welcome?: HTMLElement;
  otherLibrary?: HTMLButtonElement | HTMLAnchorElement;
  handoff?: HTMLButtonElement;
  addBookmark(): void;
  addNote(): void;
  transfer(): void;
  openTrash(): void;
  openSettings(tab: 'social' | 'data' | 'storage' | 'advanced'): void;
}

function chromeTips(api: typeof chrome, openSettings: EmptyLibraryOptions['openSettings']) {
  const tips = el('div', 'empty-chrome-tips');
  const shortcut = el('kbd');
  shortcut.hidden = true;
  // ほかの拡張と競合すると推奨キーが使えない。実際の割り当てだけを表示する。
  async function readShortcut() {
    try {
      const commands = await api.commands.getAll();
      const keys = commands.find((item) => item.name === 'quick-search')?.shortcut;
      shortcut.textContent = keys || uiText('ショートカット未設定', 'No keyboard shortcut assigned');
      shortcut.hidden = false;
    } catch {
      shortcut.hidden = true;
    }
  }
  function row(section: string, symbol: 'search' | 'bookmark', label: string, description: string) {
    const line = el('div', 'empty-chrome-tip');
    const link = button(label, 'empty-chrome-link', () => {
      openSettings('advanced');
      const target = document.querySelector<HTMLDetailsElement>('#settings-panel .' + section);
      if (!target) return;
      target.open = true;
      target.querySelector('summary')?.focus();
      // Chromeのショートカット画面から戻り、設定を閉じたときに最新のキーに合わせる。
      target.closest('dialog')?.addEventListener('close', readShortcut, { once: true });
    });
    link.append(icon('chevron'));
    const title = el('div', 'empty-chrome-title');
    title.append(link);
    if (symbol === 'search') title.append(shortcut);
    const text = el('div');
    text.append(title, el('p', '', description));
    line.append(icon(symbol), text);
    tips.append(line);
  }
  row(
    'quick-search-settings',
    'search',
    uiText('クイック検索の設定', 'Quick search settings'),
    uiText(
      'Tabで候補を選び、Enterで開きます。Web検索がオンのときは、候補を選ばずにEnterでWeb検索、Shift+EnterでTrueFav内を検索します。',
      'Press Tab to select a link and Enter to open it. With web search on, press Enter without a selection to search the web or Shift+Enter to search TrueFav.',
    ),
  );
  row(
    'side-panel-preferences',
    'bookmark',
    uiText('サイドバーの設定', 'Sidebar settings'),
    uiText(
      '「ページ内サイドバー」を選ぶと、WebページでTrueFavアイコンを押して開閉できます。自動表示には全サイトへのアクセス許可が必要です。',
      'Choose In-page sidebar, then click the TrueFav icon on a web page to open or close it. Automatic display needs access to all sites.',
    ),
  );
  void readShortcut();
  return tips;
}

function phoneSetup(web: boolean, openSettings: EmptyLibraryOptions['openSettings']) {
  const style = 'button secondary empty-phone-setup';
  if (web)
    return button(
      uiText('スマホの共有メニューを設定', 'Set up phone sharing'),
      style,
      () => openSettings('social'),
      'link',
    );

  // 拡張版の「SNS連携」はスマホの設定ではない。Web版の該当タブを直接開く。
  const setup = el('a', style, uiText('スマホの設定をWeb版で開く', 'Open phone setup in the web app'));
  setup.href = 'https://truefav.github.io/index.html#phone-setup';
  setup.rel = 'noopener noreferrer';
  setup.target = '_blank';
  setup.append(icon('external'));
  return setup;
}

function privacyNotice() {
  const section = el('section', 'empty-privacy');
  section.append(
    el('h3', '', uiText('あなたのお気に入りを、私たちは預かりません。', 'Your favorites stay with you.')),
    el(
      'p',
      '',
      uiText(
        'カードやメモはこのブラウザに保存し、端末内で検索します。内容や検索語を開発者に送らず、TrueFavの公式サーバーにも保存しません。',
        'TrueFav saves your cards and notes in this browser and searches them on this device. Local saves and searches never send your content or search terms to the developer. Our server does not store them.',
      ),
    ),
  );
  const option = (symbol: 'cloud' | 'sparkle', text: string) => {
    const line = el('p', 'empty-privacy-option');
    line.append(icon(symbol), el('span', '', text));
    section.append(line);
  };
  option(
    'cloud',
    uiText(
      '同期を選ぶと、データはご自身のクラウドに直接送られます。',
      'If you turn on sync, your data goes directly to your own cloud storage.',
    ),
  );
  option(
    'sparkle',
    uiText(
      'クラウドAI連携を選んだときだけ、公式サーバーが共有内容を一時的に処理し、接続に必要な認証情報・有効期限・照合情報を保管します。',
      'Our server briefly processes what you share only when you opt in to cloud AI sharing. It keeps credentials, expiry dates and verification data for that connection.',
    ),
  );
  return section;
}

// 同じChrome内でも保存場所は別。利用できる場合だけ、元の一覧と引き継ぎの入口を出す。
function currentLocation({ web, otherLibrary, handoff }: EmptyLibraryOptions) {
  if (!otherLibrary && !handoff) return el('p', 'empty-location', separateLibraryHint(web));

  const existing = el('section', 'empty-existing');
  const links = el('div', 'empty-actions');
  if (otherLibrary) links.append(otherLibrary);
  if (handoff) {
    handoff.id = 'handoff-open';
    links.append(handoff);
  }
  existing.append(
    el(
      'h3',
      '',
      web
        ? uiText('拡張版で保存しましたか？', 'Saved something in the extension?')
        : uiText('Web版で保存しましたか？', 'Saved something in the web app?'),
    ),
    el(
      'p',
      '',
      uiText(
        '元の一覧を開くだけなら、コピーも同期も不要です。',
        'You can open the original library without copying or syncing.',
      ),
    ),
    links,
  );
  return existing;
}

function disclosure(name: string, label: string, symbol: 'cloud' | 'play') {
  const section = el('details', 'empty-more ' + name);
  const summary = el('summary');
  summary.append(icon(symbol), el('span', '', label), icon('chevron'));
  section.append(summary);
  return section;
}

function transferOptions(options: EmptyLibraryOptions, backup: HTMLButtonElement) {
  const more = disclosure('empty-restore', restoreLabel(), 'cloud');
  const transfer = el('section', 'empty-transfer');
  const { recommendation, benefits } = syncGuidance(options.web);
  const actions = el('div', 'empty-actions');
  actions.append(
    button(
      uiText('保存先と同期', 'Storage & sync'),
      'button secondary',
      () => options.openSettings('storage'),
      'cloud',
    ),
    button(transferTitle(), 'button secondary guide-transfer', options.transfer, 'arrow'),
  );
  const choices = el('div', 'empty-actions');
  choices.append(
    backup,
    button(
      uiText('ほかのサービスから移行', 'Import from another service'),
      'button secondary empty-migrate',
      () => {
        options.openSettings('data');
        focusMigrationSource();
      },
      'upload',
    ),
  );

  if (recommendation) transfer.append(el('h3', '', recommendation), el('p', '', benefits));
  transfer.append(
    actions,
    el(
      'p',
      'empty-import-note',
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
  more.append(transfer);
  return more;
}

function helpOptions({ web, openSettings }: EmptyLibraryOptions, guide: HTMLAnchorElement | false) {
  const more = disclosure('empty-help', helpLabel(), 'play');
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
  if (guide) demo.append(guide);
  more.append(demo, phoneSetup(web, openSettings));
  if (!web && hasPagePanel(webext())) more.append(chromeTips(webext(), openSettings));
  more.append(privacyNotice());
  return more;
}

// SNS保存を選んだときは、初回設定が残っていれば同じパネルへ案内する。
// 別の設定画面から開き直して選択途中の内容を破棄しない。
function openSocial(openSettings: EmptyLibraryOptions['openSettings']) {
  const initial = document.querySelector<HTMLButtonElement>('#social-start .initial-options-toggle');
  if (!initial) return openSettings('social');
  if (initial.getAttribute('aria-expanded') === 'false') initial.click();
  initial.focus();
}

export function emptyLibrary(options: EmptyLibraryOptions) {
  const { web, loadFailed, trashCount, addBookmark, openTrash, openSettings, welcome } = options;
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
    if (guide) empty.append(guide);
    actions.append(
      button(uiText('URLを貼り付ける', 'Paste a URL'), 'button secondary', addBookmark, 'plus'),
      backup,
    );
    empty.append(actions);
    return empty;
  }

  if (welcome) {
    welcome.classList.add('empty-welcome');
    empty.append(welcome);
  } else {
    empty.append(
      el('h2', '', uiText('最初の「好き」を集めよう。', 'Save your first favorite')),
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
  actions.classList.add('empty-start', 'heading-actions');
  actions.append(
    button(uiText('URLを貼り付ける', 'Paste a URL'), 'button primary first-url', addBookmark, 'plus'),
    button(uiText('メモを追加', 'Add note'), 'button secondary first-note add-note', options.addNote, 'memo'),
  );
  if (!web)
    actions.append(
      button(
        uiText('SNS連携を設定', 'Set up social sites'),
        'button secondary empty-social-setup',
        () => openSocial(openSettings),
        'link',
      ),
    );
  if (options.additionalSaveActions) {
    const more = el('div', 'empty-other-actions');
    more.append(...options.additionalSaveActions());
    actions.append(more);
  }
  empty.append(
    actions,
    currentLocation(options),
    transferOptions(options, backup),
    helpOptions(options, guide),
  );
  return empty;
}
