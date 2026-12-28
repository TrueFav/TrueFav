import { phixivAvailable } from '../lib/phixiv';
import { revealSocialFeeds } from './social-feeds';
import { applicationName, uiText } from '../lib/i18n';
import { noticeVersion } from '../lib/release-notice';
import { browserPlatform } from './app-platform';
import { button, el } from './elements';
import { web } from './library-state';
import { recentReleases } from './release-entries';
import {
  type Open,
  heading,
  supportsSidebar,
  dataButton,
  storageButton,
  syncDetails,
  searchDetails,
  progressDetails,
  priorProgressDetails,
  sidebarDetails,
  sharedDetails,
  panelDetails,
  previousDetails,
  importDetails,
  olderDetails,
  earlierDetails,
  profileDetails,
} from './release-archive';

const previousLabel = () => el('h3', '', uiText('過去の更新', 'Previous updates'));

export function releaseContents(open: Open) {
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
  for (const { version, paragraphs } of recentReleases()) {
    if (version !== noticeVersion) current.append(el('h3', '', heading(version)));
    for (const paragraph of paragraphs) current.append(el('p', '', paragraph));
  }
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
    el('h3', '', heading('0.21.2')),
    el(
      'p',
      '',
      uiText(
        'Google DriveとDropboxでは、まとめて保存したカードを照合し、変更のない個別ファイルだけを削除するようになりました。',
        'TrueFav now verifies grouped cards on Google Drive and Dropbox before removing only the individual files that have not changed.',
      ),
    ),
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
