import { phixivAvailable } from '../lib/phixiv';
import { revealSocialFeeds } from './social-feeds';
import { webext } from '../lib/extension';
import { applicationName, uiText } from '../lib/i18n';
import { hasPagePanel } from '../lib/page-panel';
import { dismissedKey, noticeVersion, releaseNoticeState, updatedKey } from '../lib/release-notice';
import { socialStartKey } from '../lib/social-sites';
import { browserPlatform } from './app-platform';
import { button, el, icon, iconButton } from './elements';
import { isDemo, library, web } from './library-state';
import { packedSyncGuidance } from './storage-packed';
import './styles/release-notice.css';

type Open = (tab: 'general' | 'advanced' | 'data' | 'storage' | 'social') => void;
const heading = (version: string) => uiText('{0}の更新内容', 'What’s new in {0}', version);
function supportsSidebar() {
  return !web && !isDemo && hasPagePanel(webext());
}

function dataButton(open: Open) {
  return button(
    uiText('バックアップとデータ管理', 'Backups & data'),
    'button secondary small release-data',
    () => open('data'),
    'download',
  );
}

function socialButton(open: Open) {
  return button(
    uiText('SNS連携を確認', 'Review social sites'),
    'button secondary small release-social',
    () => open('social'),
    'link',
  );
}

function storageButton(open: Open) {
  return button(
    uiText('保存先と同期', 'Storage & sync'),
    'button secondary small release-storage',
    () => open('storage'),
    'cloud',
  );
}

function syncDetails(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  actions.append(storageButton(open));
  body.append(
    el(
      'p',
      '',
      uiText(
        '起動時にGoogle DriveやDropboxと照合するとき、前回と同じ版だと確認できたカードは再ダウンロードを省きます。初回や変更があったときは、保存先から内容を読み込みます。',
        'At startup, TrueFav skips downloading cards that match the version it last verified on Google Drive or Dropbox. It still downloads cards on the first check or when they change.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '「起動時の全件照合中」は、変更のないカードも確認待ちの件数に含みます。「保存先と同期」を開いたまま残りの件数を確認できます。カードと記事本文の同期が終わるまでは、前回の完了時刻を表示します。',
        'The startup check includes unchanged cards. Open Storage & sync to watch the remaining count. The time shown is for the last completed sync until both cards and article text finish syncing.',
      ),
    ),
    actions,
  );
  return body;
}

function searchButton(open: Open) {
  return button(
    uiText('クイック検索の設定', 'Quick search settings'),
    'button secondary small release-search',
    () => {
      open('advanced');
      const section = document.querySelector<HTMLDetailsElement>('.quick-search-settings');
      if (section) {
        section.open = true;
        section.tabIndex = -1;
        section.focus();
      }
    },
    'search',
  );
}

function searchDetails(open: Open) {
  const body = el('div', 'release-details');
  body.append(
    el(
      'p',
      '',
      uiText(
        'Chrome拡張を新しくインストールすると、Web検索とTrueFav New Tabへの保存済みリンクの候補表示がオンになります。更新した場合はこれまでの設定を引き継ぎます。',
        'New installations of TrueFav for Chrome enable web search and saved link suggestions in TrueFav New Tab. Upgrading keeps your existing settings.',
      ),
    ),
  );
  if (supportsSidebar()) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'Web検索がオンの場合、クイック検索や新しいタブで候補を選ばずにEnterを押すと、URLを開くか、検索語をChromeの既定の検索エンジンに送ります。Shift+EnterならTrueFav内だけを検索します。',
          'With web search on, press Enter without choosing a suggestion in Quick search or a new tab to open a URL or send your query to Chrome’s default search engine. Shift+Enter searches only TrueFav.',
        ),
      ),
    );
    const actions = el('div', 'release-actions');
    actions.append(searchButton(open));
    body.append(actions);
  } else {
    body.append(
      el(
        'p',
        '',
        uiText(
          'この一覧の検索は、これまでどおり端末内で行います。',
          'Searches in this library still run on your device.',
        ),
      ),
    );
  }
  return body;
}

function progressDetails(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  actions.append(storageButton(open));
  body.append(
    el(
      'p',
      '',
      uiText(
        'ほかのサービスからの移行にGoogle Keepを追加しました。バックアップは復元せずに検査できます。',
        'Import from Google Keep and check a backup without restoring it.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '同期の進み具合がしばらく変わらないときは、「保存先と同期」で状況と次の操作を確認できます。',
        'If sync progress stalls, open Storage & sync to see what to do next.',
      ),
    ),
  );
  if (phixivAvailable)
    body.append(
      el(
        'p',
        '',
        uiText(
          'phixivを任意のプラグインにしました。「詳細設定」の表紙と、新しいAI連携の閲覧用リンクはそれぞれ初期オフです。以前の設定は引き継ぎます。',
          'The phixiv plugin is optional. Covers in Advanced and viewing links for new AI connections start off independently. Existing settings are kept.',
        ),
      ),
    );
  if (web)
    body.append(
      el(
        'p',
        '',
        uiText(
          'スマホでは画面下から検索、タグの編集、URLの追加ができます。',
          'On a phone, search, edit tags or add a URL from the bottom of the screen.',
        ),
      ),
    );
  if (supportsSidebar()) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'よく使う絞り込みに名前を付けてサイドバーに保存できます。クイック検索では、読み方や入力が少し違う場合にも候補が出ます。',
          'Save named filters in the sidebar. Quick search can suggest matches for some alternate readings and minor typos.',
        ),
      ),
    );
    actions.append(searchButton(open));
  }
  actions.append(dataButton(open));
  body.append(actions);
  return body;
}
function priorProgressDetails(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  actions.append(storageButton(open));
  body.append(
    el(
      'p',
      '',
      uiText(
        '「保存先と同期」で、カードや記事本文の照合・受信・送信の進み具合を確認できます。表示する件数は処理ごとに切り替わります。',
        'Open Storage & sync to see whether TrueFav is checking, receiving or sending cards and article text. The count refers to the current step.',
      ),
    ),
  );
  if (web && !isDemo && document.querySelector('meta[name="truefav-ios-shortcut"][data-qr]')) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'PCで「スマホから保存」を開くと、QRコードからiPhone・iPadのショートカットを追加できます。',
          'To install the iPhone or iPad shortcut from a computer, open Save from phone on the official web app and scan the QR code.',
        ),
      ),
    );
  }
  if (supportsSidebar()) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'サイドバーでタグを複数選ぶと、すべてのタグが付いたカードを探せます。検索語を組み合わせたり、除外したい語の前に半角の「-」を付けたりできます。',
          'In the sidebar, select several tags to find cards that have them all. Refine the results with keywords or exclude a word with a minus sign.',
        ),
      ),
      el(
        'p',
        '',
        uiText(
          '「詳細設定」の「クイック検索」で、よく開くリンクや最近開いたリンクを優先できます。初期設定はオフです。オンにすると、この端末で開いた保存済みリンクの記録を使います。',
          'In Advanced → Quick search, you can give priority to saved links you open often or have opened recently. This option is off by default and uses activity recorded on this device.',
        ),
      ),
    );
    actions.append(searchButton(open));
  }
  body.append(actions);
  return body;
}

function sidebarDetails(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  actions.append(advancedButton(open, 'sidebar'), searchButton(open));
  body.append(
    el(
      'p',
      '',
      uiText(
        '通常のWebページでツールバーのTrueFavアイコンを押すと、初期設定では「ページ内サイドバー」が開きます。「詳細設定」→「サイドバー」で一覧を開くようにも変更できます。「サイトのアイコンを表示」を許可すると、Chrome内のアイコンでリンクを見分けられます。',
        'On a web page, the TrueFav toolbar icon now opens the In-page sidebar by default. To open your library instead, go to Advanced → Sidebar. Enable “Show site icons” to use icons from Chrome with your permission.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '左端をドラッグして幅を調整できます。アイコンか「×」を押すと、すべてのタブでサイドバーが閉じます。タイマーで自動的に隠す場合は、そのタブだけが対象です。「全サイトでサイドバーを自動で開く」には、Chromeで全サイトへのアクセス許可が必要です。',
        'Drag the left edge to resize the sidebar. The toolbar icon or × closes it in all tabs. The auto-hide timer affects only the current tab. “Open the sidebar automatically on all sites” requires access to all sites in Chrome.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '保存元サイトの記録、記事本文の取得・更新、pixivの表紙の設定も「詳細設定」に移りました。',
        'Settings for recording source sites, saving and refreshing article text, and showing pixiv covers have also moved to Advanced.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'Alt+Shift+F またはアドレスバーの tf → Tab で保存したリンクを探せます。「詳細設定」→「クイック検索」で、Web検索と新しいタブの候補表示を個別にオンにできます。候補表示には TrueFav New Tab 1.1.0 以降が必要です。',
        'Find saved links with Alt+Shift+F or type tf and press Tab in the address bar. In Advanced → Quick search, enable web search and new tab suggestions separately. Suggestions require TrueFav New Tab 1.1.0 or later.',
      ),
    ),
    actions,
  );
  return body;
}

function sharedDetails(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  if (supportsSidebar()) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'Chromeのサイドパネルに、リンクの固定、タグの編集、保存結果の確認を追加しました。',
          'The Chrome side panel added support for pinning links, editing tags and checking save results.',
        ),
      ),
    );
  }
  body.append(
    el(
      'p',
      '',
      uiText(
        'YouTubeの短縮URLなども保存済みか確認します。一覧の左メニューでは、タグアイコンでマイタグを上にまとめられます。',
        'TrueFav checks for saved links, including shortened YouTube links. Use the tag icon in the library to put tags first.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'はてなブックマークのHTMLとNotionのデータベースCSVからリンクを選べます。NotionのページはZIPを展開し、Markdown（.md）を選ぶとメモになります。添付ファイルは除きます。',
        'Select links from Hatena Bookmark HTML and Notion database CSVs. To import Notion pages as notes, unzip your export and choose the Markdown files (.md). Attachments are excluded.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '選んで取り込んだ直後に取り消すと、今回追加したカードのうち、変更のないものだけをゴミ箱に移せます。',
        'After a selective import, you can undo it to move only newly added, unchanged cards to Trash.',
      ),
    ),
  );
  actions.append(dataButton(open));
  if (!web) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'SNSの自動保存に失敗したときは、投稿を特定できれば警告からリンクを確認して保存できます。',
          'If automatic saving fails and the post can be identified, open the warning to review the link before saving.',
        ),
      ),
    );
    actions.append(socialButton(open));
  }
  body.append(actions);
  return body;
}
function advancedButton(go: Open, target: 'sidebar' | 'phixiv') {
  const sidebar = target === 'sidebar';
  return button(
    sidebar
      ? uiText('サイドバーの設定', 'Sidebar settings')
      : uiText('pixivの表紙設定', 'pixiv cover settings'),
    'button secondary small release-advanced',
    () => {
      go('advanced');
      // 履歴から開くと設定タブの中身が入れ替わる。項目へ移動するだけでスイッチは変更しない。
      if (!sidebar) return document.getElementById('phixiv-covers')?.focus();
      const section = document.querySelector<HTMLDetailsElement>('.side-panel-preferences');
      if (section) {
        section.open = true;
        section.tabIndex = -1;
        section.focus();
      }
    },
    'settings',
  );
}

function panelDetails(open: Open) {
  const history = el('details', 'release-panel');
  history.append(el('summary', '', heading('0.19.9')), panelHistory(open));
  return history;
}
function panelHistory(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  if (supportsSidebar()) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'ページを見ながら保存済みのリンクを検索できるChromeのサイドパネルを追加しました。0.20.1からはページ内サイドバーを使います。',
          'The Chrome side panel let you search saved links while browsing. In 0.20.1, use the in-page sidebar instead.',
        ),
      ),
    );
    body.append(
      el(
        'p',
        '',
        uiText(
          '最初はブックマークだけを表示します。SNSだけ、または両方に切り替えたり、マイタグで絞り込んだりできます。',
          'The panel shows bookmarks by default. Switch to social posts or both, and filter by your tags.',
        ),
      ),
    );
    actions.append(advancedButton(open, 'sidebar'));
  }
  body.append(
    el(
      'p',
      '',
      uiText(
        '書き出し済みのCSVから、Raindrop.ioはコレクション別、Pocketはタグ別にリンクを選んで取り込めます。',
        'Import links from a CSV export by choosing collections from Raindrop.io or tags from Pocket.',
      ),
    ),
  );
  body.append(
    el(
      'p',
      '',
      web
        ? uiText(
            '拡張版で保存したYouTubeやニコニコ動画のサムネイルを、同期後にWeb版でも表示できます。',
            'After syncing, the web app can show YouTube and Niconico Video thumbnails saved by the extension.',
          )
        : uiText(
            'YouTubeやニコニコ動画を保存すると、動画ページから取得できたサムネイルを表示します。',
            'When you save a YouTube or Niconico video, TrueFav shows the thumbnail if the video page provides one.',
          ),
    ),
    el(
      'p',
      '',
      uiText(
        '画像の表示時は配信元に接続します。サムネイルはカードの編集画面で外せます。',
        'Displaying a thumbnail contacts the image provider. You can remove it by editing the card.',
      ),
    ),
  );
  actions.append(dataButton(open));
  if (!web) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'SNS連携が有効なサイトでは、保存済みの動画を再び開いたときもサムネイルを補います。自分で外した画像は戻りません。',
          'On connected sites, reopening a saved video can fill in a missing thumbnail. Thumbnails you removed stay off.',
        ),
      ),
    );
    actions.append(socialButton(open));
  }
  body.append(actions);
  return body;
}

// 過去の版は更新履歴で必要な項目だけを開く。
function previousDetails(open: Open) {
  const body = el('details', 'release-previous');
  const actions = el('div', 'release-actions');
  body.append(
    el('summary', '', heading('0.19.8')),
    el(
      'p',
      '',
      uiText(
        'ブックマークはフォルダー別、Evernoteのノートはタグ別に選んで取り込めます。ObsidianなどのMarkdownファイルもメモにできます。',
        'Import bookmarks by folder or Evernote notes by tag. You can also turn Markdown files from Obsidian or other apps into notes.',
      ),
    ),
  );
  body.append(
    el(
      'p',
      '',
      uiText(
        '取り込み前に件数と内容の例を確認できます。Markdownの画像や添付ファイルは取り込みません。',
        'Preview the count and a few examples before importing. Markdown imports exclude images and attachments.',
      ),
    ),
  );
  if (phixivAvailable) {
    body.append(
      el(
        'p',
        '',
        uiText(
          '「詳細設定」で外部サービスのphixivを選ぶと、対応するpixiv作品の表紙を切り抜かずに表示できます。',
          'In Advanced, you can use the external service phixiv to show uncropped covers for supported pixiv works.',
        ),
      ),
      el(
        'p',
        '',
        uiText(
          '0.20.4からは新しいAI連携でpixiv作品の閲覧用リンクを渡す場合にだけ、接続前にチェックを入れます。',
          'Starting with 0.20.4, opt in before connecting if you want to share pixiv viewing links with a new AI connection.',
        ),
      ),
    );
    body.append(
      el(
        'p',
        '',
        uiText(
          '表紙の表示とAIへのリンク共有は別々に設定できます。AIがリンクを開くと、phixivに作品IDが伝わります。既存の接続設定は変わりません。',
          'Cover display and sharing links with AI are separate settings. When AI opens a link, phixiv receives the artwork ID. Existing connections are unchanged.',
        ),
      ),
    );
  }
  actions.append(dataButton(open));
  if (phixivAvailable) actions.append(advancedButton(open, 'phixiv'));
  if (!web) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'SNSの画面変更で自動保存に失敗した可能性を検知すると、その場でお知らせします。',
          'TrueFav warns you on the social site if it detects that a layout change may have prevented an automatic save.',
        ),
      ),
    );
    body.append(
      el(
        'p',
        '',
        uiText(
          '一覧に投稿がなければ、「URLを追加」に投稿のリンクを貼り付けてください。',
          'If the post is missing from your list, paste its link in Add URL.',
        ),
      ),
    );
    actions.append(socialButton(open));
  }
  body.append(actions);
  return body;
}

function importDetails(open: Open) {
  const body = el('details', 'release-import');
  const actions = el('div', 'release-actions');
  body.append(
    el('summary', '', heading('0.19.7')),
    el(
      'p',
      '',
      uiText(
        'Evernoteのノート（ENEX）やブラウザのブックマーク（HTML）を、件数を確認してから取り込めます。',
        'Preview and import Evernote notes (ENEX) or browser bookmarks (HTML).',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'タグやフォルダー名をマイタグにするか選べます。Evernoteの添付ファイルと暗号化部分は除きます。',
        'Choose whether to import tags and folder names as tags. Evernote attachments and encrypted text are excluded.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'TrueFavのオフライン閲覧用HTMLから直接カードを復元できます。',
        'Restore your cards directly from a TrueFav offline HTML file.',
      ),
    ),
  );
  actions.append(dataButton(open));
  if (!web) {
    body.append(
      el(
        'p',
        '',
        uiText(
          'Xの「いいね」と「ブックマーク」を、より多くの画面で検出できるようになりました。',
          'TrueFav now detects likes and bookmarks in more views on X.',
        ),
      ),
    );
    actions.append(socialButton(open));
  }
  body.append(actions);
  return body;
}

function olderDetails(open: Open) {
  const body = el('details', 'release-older');
  const actions = el('div', 'release-actions');
  body.append(
    el('summary', '', heading('0.19.6')),
    el(
      'p',
      '',
      uiText(
        'カードの保護状況を確認して、オフラインで読めるHTMLを保存できます。',
        'Check your backup and sync status and save an HTML file to read offline.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '複数のカードを選び、タグの追加・解除を確認してからまとめて反映できます。',
        'Select several cards and preview the tags to add or remove before applying changes.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '保存した検索条件とタグのピン留めは、選んだときだけバックアップやWeb版からのコピーに含められます。',
        'Choose whether to include saved searches and pinned tags when backing up or copying from the web app. They are excluded by default.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '変更のないカードの再同期を速くし、同期中に記事本文だけを変更すると送信されないことがある問題を修正しました。',
        'Unchanged cards sync faster. We fixed an issue that could leave edits to article text unsent during sync.',
      ),
    ),
  );
  actions.append(dataButton(open), storageButton(open));
  body.append(actions);
  return body;
}

function earlierDetails(open: Open) {
  const version = '0.19.5';
  const body = el('details', 'release-earlier');
  body.append(el('summary', '', heading(version)));
  const actions = el('div', 'release-actions');
  if (!web) {
    const editor = !library.settings.confirmBeforeSave && library.settings.tagPromptEnabled;
    body.append(
      el(
        'p',
        '',
        editor
          ? uiText(
              '保存後に通知だけを表示するには、SNS連携で「即時保存後に編集欄を表示」をオフにできます。',
              'To see only a notification after saving, turn off the editor for instant saves in Social sites.',
            )
          : uiText(
              '保存できるサイトと、再読み込みが必要なタブがわかるようになりました。保存の設定はこれまでどおりです。',
              'See which sites can save and which tabs need a reload. Your save settings are unchanged.',
            ),
      ),
    );
    actions.append(socialButton(open));
    body.append(
      el(
        'p',
        '',
        uiText(
          '引き継ぎ後の容量解放で、Web版と拡張版のどの項目が違うかを確認できます。両方を{0}以降に更新してください。',
          'Before freeing up space after a transfer, you can now see which fields differ between the web app and extension. Update both to {0} or later.',
          version,
        ),
      ),
    );
  }
  body.append(
    el(
      'p',
      '',
      uiText(
        'この端末がオフラインの間に別の端末で復元したカードを、同期後も残せるようにしました。',
        'Sync now keeps cards restored on another device while this device was offline.',
      ),
    ),
  );
  actions.append(storageButton(open));
  body.append(actions);
  return body;
}

function profileDetails(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  actions.append(
    button(
      uiText('基本設定', 'General'),
      'button secondary small release-general',
      () => open('general'),
      'settings',
    ),
  );
  body.append(
    el(
      'p',
      '',
      uiText(
        '仕事の資料と趣味のメモを分けて保存・検索できます。一覧右上の「プロファイル」から作成してください。これまでのカードはメインに残ります。',
        'Keep work resources and personal notes in separate libraries. Select Profiles at the top right to get started. Your existing cards stay in the main library.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'この端末だけに保存するか、Google DriveやDropboxで同期するかを選べます。同じアカウントで複数のプロファイルを使い、端末ごとに同期するものを選べます。',
        'Keep a profile on this device or sync it with Google Drive or Dropbox. You can use one account for several profiles and choose which ones to sync on each device.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '追加プロファイルの「ロックと暗号化」は作成時に選びます。パスワードは日本語の単語を組み合わせて12文字以上にできます。入力した文字も表示して確認できます。',
        'Choose Lock and encrypt when creating a profile. You can combine unrelated words into a password of at least 12 characters and show what you typed to check it.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '対応環境では「端末認証を設定」で、次回から顔・指紋・PINなどでも開けます。他の端末ではパスワードが必要です。忘れたパスワードは復旧できません。',
        'On supported devices, select Set up device unlock to open a profile with your face, fingerprint or PIN. Keep your password for other devices. TrueFav cannot recover it.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '手動で書き出すファイルにパスワードを設定するには「暗号化してバックアップ」を選びます。通常のJSONLや閲覧用HTMLは暗号化されません。',
        'Select Create encrypted backup to protect a manual backup with a password. Standard JSONL and offline HTML files remain unencrypted.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '「自動バックアップを暗号化」では、履歴と今後の自動バックアップを専用のパスワードで保護できます。開き直したらパスワードを入力して再開します。',
        'Choose Encrypt automatic backups to protect your backup history and future automatic backups with a separate password. Enter it again when you reopen TrueFav to resume backups.',
      ),
    ),
    actions,
  );
  return body;
}

function releaseContents(open: Open) {
  const history = el('article', 'release-history');
  const search = el('details', 'release-web-search');
  search.append(el('summary', '', heading('0.20.5')), searchDetails(open));
  const notes = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  actions.append(dataButton(open));
  notes.append(
    el(
      'p',
      '',
      uiText(
        'すべてのメモをMarkdownで表示します。原文はそのままです。プレビューでチェックリストに印を付けたり、ツールバーの「表を追加」からセルを編集したり、Excelのデータを貼り付けたりできます。',
        'All notes now use Markdown. The original text stays intact. Check off tasks in the preview. Select “Add table” in the toolbar to edit cells and paste data from Excel.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'Obsidianのフォルダから、メモや内部リンク、添付画像を取り込めます。マイタグの取り込みは任意です。メモはMarkdownのZIPでも書き出せます。',
        'Import an Obsidian folder with internal links and images. Importing tags is optional. Export your notes as a ZIP of Markdown files.',
      ),
    ),
    actions,
  );
  const markdown = el('details', 'release-markdown');
  markdown.append(el('summary', '', heading('0.20.6')), notes);
  const migration = el('details', 'release-migration');
  migration.append(el('summary', '', heading('0.20.4')), progressDetails(open));
  const prior = el('details', 'release-progress');
  prior.append(el('summary', '', heading('0.20.3')), priorProgressDetails(open));
  const sync = el('details', 'release-sync');
  sync.append(el('summary', '', heading('0.20.2')), syncDetails(open));
  const profiles = el('details', 'release-profiles');
  profiles.append(el('summary', '', heading('0.21.0')), profileDetails(open));
  const noteLinks = el('details', 'release-note-links');
  const noteDetails = el('div', 'release-details');
  noteDetails.append(
    el(
      'p',
      '',
      uiText(
        'メインのGoogle DriveとDropboxで「まとめて同期」を導入しました。0.21.1では、旧形式の個別ファイルも保存先に残していました。',
        'TrueFav 0.21.1 introduced grouped sync for Google Drive and Dropbox in Main and kept the original individual files.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '選択したカードを別のプロファイルにコピー・移動できます。バックアップ日と同期容量も確認できます。',
        'Copy or move selected cards between profiles. Check backup dates and sync space under Profiles.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'Markdownで検索・置換、見出しへの移動、メモ同士のリンクが使えます。リンク先から参照元のメモもたどれます。',
        'Find and replace text, jump to headings and link notes in Markdown. Open a linked note to see which notes refer to it.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '設定を横断して検索できます。SNSや右クリックからの保存先はメインです。',
        'Search across settings. Social actions and right-clicks save to Main.',
      ),
    ),
    button(
      uiText('基本設定', 'General'),
      'button secondary small release-general',
      () => open('general'),
      'settings',
    ),
  );
  noteLinks.append(el('summary', '', heading('0.21.1')), noteDetails);
  const current = el('div', 'release-details');
  current.append(
    el(
      'p',
      '',
      uiText(
        'メインでは、TikTokやYouTubeなどの投稿を一覧と詳細で自動表示するか、サイトごとに選べます。タイトルや自動取得した投稿者名・ID、投稿日だけでも表示できます。本文や画像を保存した場合や投稿情報を手動で修正・削除した場合は、保存内容を優先します。表示中もタイトル、メモ、マイタグは残ります。',
        'In Main, choose sites such as TikTok or YouTube to preview automatically in lists and details. A title, an automatically detected author name or handle, and a post date still allow previews. Saved text or images and manual edits or deletions take priority over previews. Titles, notes and tags stay visible.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '対応するAndroid端末とChrome拡張では、対象のカードが画面に入ったときに、XやTikTokの短縮リンクの転送先を自動で確認して表示できます。通常の自動表示とは別で、サイトごとに初期オフです。Androidの共有メニューから新しく受け取ったTikTokの短縮リンクは、これまでどおりメインを開くと確認します。',
        'On supported Android devices and in the Chrome extension, choose whether to check and preview X or TikTok short links automatically when cards come into view. These switches are separate from ordinary previews and are off by default. On Android, new TikTok links from the share menu are still checked when you open Main.',
      ),
    ),
    el('h3', '', heading('0.25.4')),
    el(
      'p',
      '',
      uiText(
        'Chromeで一覧が空のときに、もう一方の一覧を開けます。SNS連携や同期は後回しにして、まずリンクやメモを保存できます。設定画面から、設定項目とガイドの説明をまとめて検索できます。ガイドには目的別の使い方も追加しました。',
        'Open your other library from an empty list in Chrome. Save a link or note before setting up social sites or sync. Search settings and help together in Settings. The guide also includes examples for different tasks.',
      ),
    ),
    el('h3', '', heading('0.25.3')),
    el(
      'p',
      '',
      uiText(
        '「AI連携」で自動反映を許可した変更を、通常の同期時にも取り込みます。URLやタグの追加にも対応しました。本文の書き換えや競合は「変更を確認」で判断し、反映した内容は「AIの変更履歴」で確認できます。',
        'Regular sync now applies the AI changes you allow, including new URLs and tags. Use Review changes for text replacements or conflicts. See AI change history for applied changes.',
      ),
    ),
    el('h3', '', heading('0.25.2')),
    el(
      'p',
      '',
      uiText(
        '「AI連携」で、クラウド経由のメモの追加・追記・Markdownのチェック変更を個別に自動反映できます。初期設定はすべてオフです。チェック以外の本文の書き換えは毎回確認します。',
        'In AI integration, you can automatically apply new notes, additions to notes and Markdown checkbox changes from connected AI apps. Each option is off by default. Other text replacements always need your approval.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'Google DriveやDropboxを公式MCPに接続した後、画面のボタンでワンタイムコードをコピーできます。接続を始めたTrueFavに戻って貼り付けてください。',
        'After connecting Google Drive or Dropbox to the official MCP server, use the button to copy the one-time code. Paste it back into TrueFav where you started the connection.',
      ),
    ),
    el('h3', '', heading('0.25.1')),
    el(
      'p',
      '',
      uiText(
        '「今日のメモ」からすぐに書き始められます。書きかけを残したまま「ボード」に移ると、未完了や再表示など8項目の件数を確認できます。',
        'Start writing in Daily note. Switch to the Board to check counts for eight sections, including open tasks and reminders, without losing your draft.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '本文がURLだけなら、一覧から直接開けます。元のURLだけをコピーしたり、TikTokやInstagramの投稿を選んで表示したりできます。',
        'Open a link directly when it is the entire text. Copy just the original URL or choose a TikTok or Instagram post to preview.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '別のタブに移るときも、未送信の変更があれば同期を始めます。同期が終わるまで一覧は閉じないでください。',
        'Pending changes start syncing when you switch tabs. Keep the library open until sync finishes.',
      ),
    ),
    el('h3', '', heading('0.25.0')),
    el(
      'p',
      '',
      uiText(
        'Bluesky、Mastodon、Misskeyで「いいね」やブックマークなどをした投稿を選んで、メインに保存できます。SNSごとに付けるマイタグも設定できます。',
        'Choose posts you liked or bookmarked on Bluesky, Mastodon or Misskey and save them to Main. You can set default tags for each site.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '自動取り込みをオンにすると、TrueFavの一覧を表示している間に新しい項目を確認します。保存済みのカードやメモは上書きしません。',
        'Turn on automatic imports to check for new items while your TrueFav library is visible. Existing cards and notes stay unchanged.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'YouTubeの高評価動画や再生リストはプレビューできます。リンクを保存するときはGoogle Takeoutの再生リストCSVから動画を選んでください。',
        'Preview liked videos and playlists from YouTube. To save links, choose videos from a Google Takeout playlist CSV.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'モバイル版0.14.0では、共有したリンクから公開投稿の情報を補うかどうかを選べます。Androidでは、ニコニコの動画や静画のサムネイル取得も設定できます。',
        'TrueFav Mobile 0.14.0 can optionally fetch public post details for shared links. On Android, you can also enable thumbnails for Niconico videos and illustrations.',
      ),
    ),
  );
  if (browserPlatform().supports('socialFeeds'))
    current.append(
      button(
        uiText('SNSの取り込み設定を開く', 'Open social import settings'),
        'button secondary small release-feeds',
        () => {
          open('social');
          revealSocialFeeds();
        },
        'link',
      ),
    );
  current.append(
    el('h3', '', heading('0.24.1')),
    el(
      'p',
      '',
      uiText(
        '正式名称を「{0}」に変更しました。保存済みのカードやメモ、同期設定はそのまま使えます。',
        'Our new name is “{0}”. Your saved cards, notes and sync settings stay the same.',
        applicationName(),
      ),
    ),
    el('h3', '', heading('0.24.0')),
    el(
      'p',
      '',
      uiText(
        '「今日」で同じ日のメモに追記したり、複数のメモの未完了項目をチェックしたりできます。カードの詳細で「あとで見る」「続きから」や再表示する日を設定できます。同期する端末はすべて更新してください。',
        'Open Today to add to your daily note and check off tasks across notes. In card details, choose For later, Continue or a date for reminders. Update all devices you sync.',
      ),
    ),
  );
  if (!web)
    current.append(
      el(
        'p',
        '',
        uiText(
          'TrueFav New Tab 1.2.0では、詳細設定でホームに表示する項目と並び順を選べます。新しい項目は初期設定でオフです。',
          'With TrueFav New Tab 1.2.0, select and arrange home sections in Advanced settings. New sections are off by default.',
        ),
      ),
    );
  current.append(
    el('h3', '', heading('0.23.3')),
    el(
      'p',
      '',
      uiText(
        'タイトルなしでメモを保存できます。一覧と詳細では、本文やチェックリストから表示します。既存のタイトルは、編集画面で消して保存すると外せます。',
        'Save a note without a title. The library and card details start with the text or checklist. To remove an existing title, clear it in the editor and save.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '旧版で保存や復元をすると、空のタイトルが再び補われることがあります。同期しているほかの端末でもTrueFavを更新してください。',
        'Older versions may add a title when saving or restoring a note. Update TrueFav on your other synced devices too.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'メインの同期先がDropboxの場合、「ファイルを追加」から原本をDropboxにアップロードできます。共有リンクは作成せず、公開範囲も変えません。',
        'If your main profile syncs with Dropbox, choose Add file to upload an original file to Dropbox. TrueFav keeps the existing access settings and creates no sharing link.',
      ),
    ),
    el('h3', '', heading('0.23.2')),
    el(
      'p',
      '',
      uiText(
        '端末内の下書きとオフライン用の控えを整理できます。検索結果を順番に開いたり、検索語がどこに一致したかを確認したりできます。',
        'Manage drafts and offline copies on this device. Browse matching cards in order and see where your search terms matched.',
      ),
    ),
    el('h3', '', heading('0.23.1')),
  );
  current.append(
    el(
      'p',
      '',
      uiText(
        '選んだカードを一括でピン留めできます。メモから全種類のカードを参照でき、オフライン用の控えも残せます。新規保存は直後の通知から取り消せます。',
        'Pin selected cards together, link to any saved card from a note, and keep a copy for offline reading. You can undo a new save from the confirmation message.',
      ),
    ),
  );
  current.append(el('h3', '', heading('0.23.0')));
  current.append(
    el(
      'p',
      '',
      uiText(
        '一覧や内部リンクからカードの詳細を開けます。リンク先のメモを編集・保存してから「戻る」を押すと、元の下書きの続きを書けます。',
        'Open card details from your library or an internal link. Edit and save a linked note, then go back to resume your draft.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '「内部リンクをコピー」で記事や投稿、ファイルもメモから参照できます。リンク先は同じプロファイルのカードです。',
        'Use Copy internal link to reference articles, posts and files in a note. Links open cards in the same profile.',
      ),
    ),
  );
  if (!web && supportsSidebar())
    current.append(
      el(
        'p',
        '',
        uiText(
          'サイドバーとクイック検索の候補からも詳細を開けます。新しいタブへのピン留め表示は設定を一つにまとめました。リンクだけを許可していた場合はオフになります。',
          'Open details from sidebar or quick search results. New tab pins now use a single switch. Display is off if you previously allowed only links.',
        ),
      ),
    );
  current.append(el('h3', '', heading('0.22.4')));
  const syncActions = el('div', 'release-actions');
  syncActions.append(dataButton(open), storageButton(open));
  const destinations = el('details', 'release-destinations');
  destinations.append(
    el('summary', '', heading('0.21.3')),
    el(
      'p',
      'panel-description',
      uiText(
        '追加プロファイルに自動バックアップを設定できます。拡張版ではSNS・右クリックの保存先を選べます。',
        'Set up automatic backups per profile. In the extension, choose where to save social posts and right-click captures.',
      ),
    ),
  );
  const revisions = el('details', 'release-revisions');
  revisions.append(
    el('summary', '', heading('0.21.4')),
    el(
      'p',
      '',
      uiText(
        'メモの変更履歴から過去の本文を戻せます。「メモのリンク」では、リンク切れや参照関係を確認できます。',
        'Restore earlier text from note history. Review broken links and references under Note links.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '同期の詳細とバックアップの経過日数を確認できます。旧形式と新形式の編集が食い違った場合は、保存する内容を比較して選べます。',
        'Check sync details and backup age. Compare edits before resolving differences between older and newer sync formats.',
      ),
    ),
    ...(!web && supportsSidebar()
      ? [
          el(
            'p',
            '',
            uiText(
              'クイック検索とサイドバーで、開いているプロファイルを選べます。',
              'Choose an open profile in quick search and the sidebar.',
            ),
          ),
        ]
      : []),
  );
  if (phixivAvailable)
    current.append(
      el(
        'p',
        '',
        uiText(
          'AI連携でpixiv作品のリンクを共有するには、カードの共有内容を開き、作品ごとに許可してください。以前の設定だけではphixivリンクや画像URLを渡しません。AIが取得した画像の扱いは、学習への利用を含め、接続先の方針や設定によって異なります。',
          'Allow each pixiv work in its card sharing preview. Previous settings alone no longer share phixiv links or image URLs. The AI service’s policies and settings determine how retrieved images are handled, including use for training.',
        ),
      ),
    );
  current.append(
    el('h3', '', heading('0.22.3')),
    el(
      'p',
      '',
      uiText(
        'ファイルカードやカードの編集、AI共有の確認、容量表示をモバイル版と共通化しました。これまでの同期先と共有設定を引き続き使えます。',
        'File cards, editing, AI sharing previews and storage reports now share code with mobile. Your sync and sharing settings stay the same.',
      ),
    ),
    el('h3', '', heading('0.22.2')),
    el(
      'p',
      '',
      uiText(
        'モバイル版とリンク確認やプロファイル同期の処理を共通化しました。リンク先の応答を読み取れない場合の扱いも、確認画面で案内します。',
        'Link checks and profile sync now share code with the mobile app. The link checker explains how it handles sites that restrict access.',
      ),
    ),
    el('h3', '', heading('0.22.1')),
    el(
      'p',
      '',
      uiText(
        '読み取りを許可している公開ページで、タイトル・概要・画像URL・記事本文を確認し、選んだ項目だけ更新できるようになりました。',
        'For public pages that allow access, you can preview and update the title, summary, image URL and article text separately.',
      ),
    ),
    el('h3', '', heading('0.22.0')),
    el(
      'p',
      '',
      uiText(
        'メモの編集や検索、添付画像の操作をモバイル試作版と共通化しました。保存済みのカードや同期設定はそのまま使えます。',
        'Note editing, search and attachment controls now share code with the mobile preview. Your saved cards and sync settings stay the same.',
      ),
    ),
    el('h3', '', heading('0.21.5')),
    el(
      'p',
      '',
      uiText(
        'カードとマイタグのピン留めが、順番も含めて同期されます。ピンをドラッグするか、↕を押して並べ替えられます。',
        'Sync now includes pinned cards, pinned tags and their order. Drag a pin or use ↕ to rearrange it.',
      ),
    ),
    ...(!web && supportsSidebar()
      ? [
          el(
            'p',
            '',
            uiText(
              'サイドバーと一覧のピン留めが共通になりました。TrueFav New Tab 1.1.3にも、リンクとメモを選択して表示できます。',
              'The sidebar uses the same pins as your library. You can also choose to show links and notes in TrueFav New Tab 1.1.3.',
            ),
          ),
        ]
      : []),
    ...packedSyncGuidance(),
    syncActions,
  );
  history.append(
    el('h2', '', heading(noticeVersion)),
    current,
    previousLabel(),
    revisions,
    destinations,
    noteLinks,
    profiles,
    markdown,
    search,
    migration,
    prior,
    sync,
  );
  if (supportsSidebar()) {
    const sidebar = el('details', 'release-sidebar');
    sidebar.append(el('summary', '', heading('0.20.1')), sidebarDetails(open));
    history.append(sidebar);
  }
  const shared = el('details', 'release-shared');
  shared.append(el('summary', '', heading('0.20.0')), sharedDetails(open));
  history.append(
    shared,
    panelDetails(open),
    previousDetails(open),
    importDetails(open),
    olderDetails(open),
    earlierDetails(open),
  );
  return history;
}

const pageTitle = () => uiText('更新履歴', 'Update history');
const previousLabel = () => el('h3', '', uiText('過去の更新', 'Previous updates'));
let hideNotice: (() => void) | undefined;
function markViewed() {
  hideNotice?.();
  try {
    localStorage.setItem(dismissedKey, '1');
  } catch {
    // 容量不足でも開いている一覧の案内は閉じられる。
  }
}

export function releaseHistory(open: Open) {
  const go = button(
    pageTitle(),
    'button secondary small release-open',
    () => showReleasePage(open),
    'sparkle',
  );
  go.append(icon('arrow'));
  return go;
}

// 一覧や設定を作り直さず、検索条件とスクロール位置を保ったまま全画面の履歴に移動する。
let leavePage: (() => void) | undefined;
export function isReleasePageOpen() {
  return !!leavePage;
}
function showReleasePage(open: Open) {
  if (leavePage) return;
  const previousTitle = document.title;
  const page = el('dialog', 'release-page');
  page.id = 'updates';
  const title = el('h1', '', pageTitle());
  title.id = 'updates-heading';
  page.setAttribute('aria-labelledby', title.id);
  function leave() {
    if (leavePage !== leave) return;
    leavePage = undefined;
    page.close();
    page.remove();
    document.title = previousTitle;
  }
  function back() {
    leave();
    if (location.hash !== '#updates') return;
    // 直接開いた場合や再読み込み後は、直前の別サイトに移動しない。
    if (history.state?.truefavUpdates === performance.timeOrigin) history.back();
    else history.replaceState(null, '', location.pathname + location.search);
  }
  const header = el('div', 'release-header');
  const bar = el('div', 'release-bar');
  const link = button(uiText('戻る', 'Back'), 'release-back', back, 'arrow');
  link.autofocus = true;
  bar.append(link, el('span', 'release-brand', 'TrueFav'));
  header.append(bar);
  const content = el('div', 'release-body');
  content.append(
    title,
    releaseContents((tab) => {
      back();
      open(tab);
    }),
  );
  page.append(header, content);
  page.addEventListener('cancel', (event) => {
    event.preventDefault();
    back();
  });
  if (location.hash !== '#updates')
    history.pushState({ truefavUpdates: performance.timeOrigin }, '', '#updates');
  document.body.append(page);
  page.showModal();
  leavePage = leave;
  document.title = pageTitle() + ' · TrueFav';
  markViewed();
}

function watchReleasePage(open: Open) {
  function route() {
    if (location.hash !== '#updates') {
      leavePage?.();
      return;
    }
    if (leavePage) return;
    // 戻る・進むを使っても、入力中のダイアログを破棄しない。
    const settings = document.querySelector<HTMLButtonElement>('.settings-dialog[open] .release-open');
    if (settings) settings.click();
    else if (!document.querySelector('dialog[open]')) showReleasePage(open);
  }
  window.addEventListener('hashchange', route);
  route();
}

export async function showReleaseNotice(main: HTMLElement, open: Open) {
  if (isDemo || library.loadFailed || window !== window.top) return;
  watchReleasePage(open);
  const sharedOrSetup = !!location.hash;
  // Web版にはインストール通知がないので、導入前からカードがある端末だけに案内する。
  // クラウドには記録しない。Web版と拡張版のどちらで閉じたかは独立に扱う。
  const flags = web ? {} : await webext().storage.local.get([updatedKey, socialStartKey]);
  const state = releaseNoticeState(
    library.posts.length + library.trash.length > 0,
    flags[updatedKey] === noticeVersion,
    flags[socialStartKey] === true,
    localStorage.getItem(dismissedKey) === '1',
  );
  if (state === 'hidden') return;
  if (state === 'skip') {
    localStorage.setItem(dismissedKey, '1');
    return;
  }
  // 共有メニューから初めて保存する人を次回から旧版ユーザーと誤認しない。
  // 更新後の共有・設定中はお知らせを次回の通常起動まで待つ。
  if (sharedOrSetup || location.hash || localStorage.getItem(dismissedKey) === '1') return;
  const panel = el('section', 'release-notice');
  panel.id = 'release-notice';
  const title = button(
    uiText('{0}の更新内容を見る', 'See what’s new in {0}', noticeVersion),
    'release-open',
    () => showReleasePage(open),
    'sparkle',
  );
  title.append(icon('arrow'));
  title.id = 'release-title';
  panel.setAttribute('aria-labelledby', title.id);
  function hide() {
    window.removeEventListener('storage', changed);
    panel.remove();
    if (hideNotice === hide) hideNotice = undefined;
  }
  function changed(e: StorageEvent) {
    if (e.key === dismissedKey && e.newValue === '1') hide();
  }
  hideNotice = hide;
  const close = iconButton(uiText('閉じる', 'Close'), 'close', markViewed);
  close.classList.add('release-close');
  panel.append(title, close);
  main.querySelector('.topbar')?.after(panel);
  window.addEventListener('storage', changed);
}
