import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import {
  dismissedKey,
  noticeVersion,
  previousNoticeVersion,
  releaseNoticeState,
  updatedKey,
} from '../lib/release-notice';
import { socialStartKey } from '../lib/social-sites';
import { button, el, iconButton } from './elements';
import { isDemo, library, web } from './library-state';
import './styles/release-notice.css';

type Open = (tab: 'general' | 'data' | 'storage' | 'social') => void;
const heading = (version = noticeVersion) => uiText('{0}の更新内容', 'What’s new in {0}', version);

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

function releaseDetails(open: Open, dismiss?: () => void) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  const go: Open = (tab) => {
    open(tab);
    dismiss?.();
  };
  const api = !web && !isDemo ? webext() : undefined;
  if (api?.sidePanel?.open && api.runtime.getManifest().side_panel?.default_path === 'side-panel.html') {
    body.append(
      el(
        'p',
        '',
        uiText(
          'Chromeサイドパネルのタグアイコンでコンパクト表示に切り替えられます。リンクの固定、タグ編集、保存結果の確認もできます。',
          'Use the tag icon in Chrome’s side panel for a compact view. Pin links, edit tags and check save results.',
        ),
      ),
    );
    actions.append(panelButton(go));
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
  actions.append(dataButton(go));
  if (!web && !dismiss) {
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
    actions.append(socialButton(go));
  }
  body.append(actions);
  return body;
}
function panelButton(go: Open) {
  return button(
    uiText('サイドパネルの設定', 'Side panel settings'),
    'button secondary small release-general',
    () => {
      go('general');
      const section = document.querySelector<HTMLElement>('.side-panel-preferences');
      if (section) {
        section.tabIndex = -1;
        section.focus();
      }
    },
    'settings',
  );
}

function panelDetails(open: Open) {
  const history = el('details', 'release-panel');
  history.append(el('summary', '', heading(previousNoticeVersion)), panelHistory(open));
  return history;
}
function panelHistory(open: Open) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  const go = open;
  const api = !web && !isDemo ? webext() : undefined;
  if (api?.sidePanel?.open && api.runtime.getManifest().side_panel?.default_path === 'side-panel.html') {
    body.append(
      el(
        'p',
        '',
        uiText(
          '基本設定からChromeのサイドパネルを開くと、ページを見ながら保存済みのリンクを検索できます。',
          'Search your saved links in Chrome’s side panel without leaving the current page. Open it from General settings.',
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
    actions.append(panelButton(go));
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
  actions.append(dataButton(go));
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
    actions.append(socialButton(go));
  }
  body.append(actions);
  return body;
}

// 以前の案内は設定からだけ見直せるようにする。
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
  body.append(
    el(
      'p',
      '',
      uiText(
        '基本設定で外部サービスのphixivを選ぶと、対応するpixiv作品の表紙を切り抜かずに表示できます。',
        'In General settings, you can use the external service phixiv to show uncropped covers for supported pixiv works.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '新しいAI連携では、pixiv作品の閲覧用リンク（phixiv）が選択済みです。不要な場合は接続前に外せます。',
        'New AI connections include phixiv viewing links for pixiv works by default. You can uncheck this option before connecting.',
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
  actions.append(dataButton(open));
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
  actions.append(
    dataButton(open),
    button(
      uiText('保存先と同期', 'Storage & sync'),
      'button secondary small release-storage',
      () => open('storage'),
      'cloud',
    ),
  );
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
  actions.append(
    button(
      uiText('保存先と同期', 'Storage & sync'),
      'button secondary small release-storage',
      () => open('storage'),
      'cloud',
    ),
  );
  body.append(actions);
  return body;
}

export function releaseHistory(open: Open) {
  const history = el('details', 'release-history');
  history.append(
    el('summary', '', heading()),
    releaseDetails(open),
    panelDetails(open),
    previousDetails(open),
    importDetails(open),
    olderDetails(open),
    earlierDetails(open),
  );
  return history;
}

export async function showReleaseNotice(main: HTMLElement, open: Open) {
  if (isDemo || library.loadFailed || window !== window.top) return;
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
  if (sharedOrSetup) return;
  const panel = el('section', 'release-notice');
  panel.id = 'release-notice';
  const title = el('h2', '', heading());
  title.id = 'release-title';
  panel.setAttribute('aria-labelledby', title.id);
  function hide() {
    window.removeEventListener('storage', changed);
    panel.remove();
  }
  function changed(e: StorageEvent) {
    if (e.key === dismissedKey && e.newValue === '1') hide();
  }
  function dismiss() {
    hide();
    try {
      localStorage.setItem(dismissedKey, '1');
    } catch {
      // 容量不足でも、開いている一覧では閉じられる。
    }
  }
  const close = iconButton(uiText('閉じる', 'Close'), 'close', dismiss);
  close.classList.add('release-close');
  panel.append(title, close, releaseDetails(open, dismiss));
  main.querySelector('.topbar')?.after(panel);
  window.addEventListener('storage', changed);
}
