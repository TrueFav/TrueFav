import { uiText, translator } from '../lib/i18n';
import { introText } from '../lib/onboarding-text';
import { noticeVersion } from '../lib/release-notice';

const styleNews =
  'Explore seven ways to use TrueFav on your phone and computer in Getting started. Watch short videos and try each example with sample cards.';
const historyNews =
  'In the Chrome extension, you can now allow Quick search to suggest pages from Chrome history. Turn on new tab suggestions to see them in TrueFav New Tab 1.2.1 or later too. TrueFav no longer keeps its own quick search history.';
const playbackNews =
  'Sync now updates only the cards that changed. You can keep watching a video in the list when another card arrives or you add a note to the video. TrueFav also keeps your place as you read.';
const layoutNews =
  'Cards of different heights now fit together with less empty space. Embedded videos keep their card borders. Gallery and Moodboard now respect your author, title and tag settings even on cards with embeds or no image.';
const guideNews =
  'Each demo now shows tips for its sample cards. The guide compares the web app, Chrome extension and Android app and explains how to check whether an AI change has been applied.';
const usageText = translator({
  [guideNews]: [
    '데모마다 예시 카드에 맞는 안내를 표시합니다. 가이드에서 웹 버전, Chrome 확장 프로그램, Android 앱의 차이와 AI가 보낸 변경 사항이 반영됐는지 확인하는 방법을 볼 수 있습니다.',
    '每个演示都会根据示例卡片提供提示。指南中可比较网页版、Chrome 扩展程序和 Android 应用的功能，也可了解如何确认 AI 的更改是否已生效。',
    '每個示範都會根據範例卡片提供提示。指南中可比較網頁版、Chrome 擴充功能和 Android 應用程式的功能，也可瞭解如何確認 AI 的變更是否已生效。',
  ],
  [layoutNews]: [
    '높이가 다른 카드를 나란히 배치할 때 빈 공간을 줄였습니다. 동영상을 불러오는 동안에도 카드 테두리가 유지됩니다. 갤러리와 무드보드에서 이미지가 없거나 삽입된 콘텐츠가 있는 카드에도 작성자, 제목, 태그 표시 설정이 적용됩니다.',
    '不同高度的卡片并排时，空白更少了。加载嵌入视频时会保留卡片边框。在图库和灵感板中，作者、标题和标签的显示设置也适用于无图片或含嵌入内容的卡片。',
    '不同高度的卡片並排時，留白更少了。載入嵌入影片時會保留卡片外框。在圖庫與靈感板中，作者、標題和標籤的顯示設定也適用於沒有圖片或含嵌入內容的卡片。',
  ],
  'Browse Gallery and Moodboard, resize cards and flip through images. Use the pencil by My tags to reorder, style or merge tags and opt into saved search sync. Select several cards to copy their links.':
    [
      '갤러리와 무드보드에서 카드 크기를 조절하고 이미지를 넘겨 보세요. 내 태그의 연필 버튼에서 순서와 모양을 바꾸거나 태그를 병합하고 저장한 검색 동기화를 선택하세요. 여러 카드를 선택해 링크를 복사할 수 있습니다.',
      '使用图库和灵感板，可调整卡片大小、翻看图片。点击“我的标签”旁的铅笔可排序、更改样式、合并标签或开启已保存的搜索同步。可多选卡片复制链接。',
      '使用圖庫與靈感板，可調整卡片大小、翻閱圖片。點選「我的標籤」旁的鉛筆可排序、變更樣式、合併標籤或開啟已儲存的搜尋同步。可多選卡片複製連結。',
    ],
  [historyNews]: [
    'Chrome 확장 프로그램의 빠른 검색에서 Chrome 방문 기록을 후보로 표시하도록 허용할 수 있습니다. 새 탭 검색 제안도 켜면 TrueFav New Tab 1.2.1 이상에서도 표시됩니다. TrueFav는 더 이상 빠른 검색 기록을 별도로 저장하지 않습니다.',
    'Chrome 扩展的快速搜索可在获得许可后显示 Chrome 浏览历史记录中的页面。开启新标签页搜索建议后，TrueFav New Tab 1.2.1 及以上版本也会显示这些页面。TrueFav 不再单独记录快速搜索的使用历史。',
    'Chrome 擴充功能的快速搜尋可在取得許可後顯示 Chrome 瀏覽記錄中的網頁。開啟新分頁搜尋建議後，TrueFav New Tab 1.2.1 以上版本也會顯示這些網頁。TrueFav 不再另外記錄快速搜尋的使用歷程。',
  ],
  [playbackNews]: [
    '동기화할 때 변경된 카드만 업데이트합니다. 다른 카드가 추가되거나 재생 중인 동영상에 메모를 남겨도 목록에서 계속 시청할 수 있습니다. 읽고 있던 위치도 유지합니다.',
    '同步时只更新有变化的卡片。即使新增了其他卡片，或是给正在播放的视频添加了笔记，也能在列表中继续观看。阅读位置也会保留。',
    '同步時只更新有變動的卡片。即使新增了其他卡片，或是替正在播放的影片加上筆記，也能在清單中繼續觀看。閱讀位置也會保留。',
  ],
  [styleNews]: [
    '기본 설정의 시작 안내에서 스마트폰과 PC를 오가는 일곱 가지 활용법을 만나 보세요. 짧은 영상을 보고 예시 카드로 직접 체험할 수 있습니다.',
    '在基本设置的入门指南中，了解手机和电脑之间的七种用法。看短片，用示例卡片亲手试试。',
    '在基本設定的入門指南裡，探索手機與電腦之間的七種用法。看短片，用範例卡片動手試試。',
  ],
});

// 表示言語が確定した後に呼ぶ。設定を開くボタンなど環境固有の操作は画面側で追加する。
export function recentReleases() {
  return [
    {
      version: noticeVersion,
      paragraphs: [
        usageText(
          'デモの案内をサンプルカードに合わせました。ガイドではWeb版・Chrome拡張・Android版の違いと、AIからの変更が反映されたかを確認する方法を紹介しています。',
          guideNews,
        ),
      ],
    },
    {
      version: '0.27.1',
      paragraphs: [
        usageText(
          '高さの違うカードを横に並べたときの空白を減らしました。動画の読み込み中もカードの枠が残ります。ギャラリーとムードボードでは、画像のないカードや埋め込みのあるカードにも投稿者・タイトル・タグの表示設定が反映されます。',
          layoutNews,
        ),
      ],
    },
    {
      version: '0.27.0',
      paragraphs: [
        usageText(
          'ギャラリーとムードボードでカードの大きさを変えたり、画像を続けて見たりできます。「マイタグ」の鉛筆から、順序・色・アイコンの変更、タグの統合、検索条件の同期ができます。複数のカードを選んでリンクをまとめてコピーできます。',
          'Browse Gallery and Moodboard, resize cards and flip through images. Use the pencil by My tags to reorder, style or merge tags and opt into saved search sync. Select several cards to copy their links.',
        ),
      ],
    },
    {
      version: '0.26.2',
      paragraphs: [
        usageText(
          'Chrome拡張のクイック検索で、許可するとChromeの閲覧履歴からも候補を表示できます。新しいタブの検索候補もオンにすると、TrueFav New Tab 1.2.1以降でも使えます。クイック検索用の独自の履歴は廃止しました。',
          historyNews,
        ),
      ],
    },
    {
      version: '0.26.1',
      paragraphs: [
        usageText(
          '同期時に変更されたカードだけを更新するようにしました。別のカードが追加されたり、再生中の動画にメモを追記したりしても、一覧でそのまま視聴を続けられます。読んでいた位置も保ちます。',
          playbackNews,
        ),
      ],
    },
    {
      version: '0.26.0',
      paragraphs: [
        usageText(
          '基本設定の「はじめての使い方」に、スマホとPCを行き来する7つの活用スタイルを追加しました。短い動画と専用のデモで、気になる使い方を試せます。',
          styleNews,
        ),
      ],
    },
    {
      version: '0.25.8',
      paragraphs: [introText.news()],
    },
    {
      version: '0.25.7',
      paragraphs: [
        uiText(
          '選択した文章を拡張版の右クリックから出典付きで保存できます。マイタグがまだないときは、入力するまでタグの例が表示されます。',
          'Right-click selected text in the extension to save a quote with its source. If you have no tags yet, examples appear until you start typing.',
        ),
        uiText(
          'カード詳細から同じ頃の保存を探せます。ボードで別の3枚を見たり、7日・30日・365日の保存を振り返ったりできます。保存した検索条件は鉛筆から上書きできます。',
          'Find cards saved around the same time in Card details. On the board, see another three cards or compare the last 7, 30 or 365 days. Use the pencil to update a saved search.',
        ),
      ],
    },
    {
      version: '0.25.6',
      paragraphs: [
        uiText(
          'メインの一覧上部にあるベルから、AIの変更履歴や保留理由、再表示、同期の問題を確認できます。対応するAIには、変更の反映結果も尋ねられます。',
          'Use the bell above your Main library for AI change history, reasons for review, reminders and sync issues. You can also ask a supported AI app to check a change.',
        ),
        uiText(
          'クラウドAIは、既存の接続でも許可済みの操作を今後は自動で反映します。書き込みは初期オフです。本文の置き換えは、AIが読んだ版を確認できるときだけ自動化します。「AI連携」→「共有設定を変更」で許可を外せます。',
          'New cloud AI changes now apply automatically for allowed actions, including on existing connections. Writing is off by default. Text replacements require a verified match with the version AI read. Revoke access in AI integration under Edit sharing settings.',
        ),
        uiText(
          '同期やメモの下書き、SNSの表示で、各版に共通する処理を整理しました。保存済みのデータや権限はそのままです。',
          'Sync, note drafts and social previews now share more of the same code across devices. Your saved data and permissions stay the same.',
        ),
      ],
    },
    {
      version: '0.25.5',
      paragraphs: [
        uiText(
          'メインでは、TikTokやYouTubeなどの投稿を一覧と詳細で自動表示するか、サイトごとに選べます。タイトルや自動取得した投稿者名・ID、投稿日だけでも表示できます。本文や画像を保存した場合や投稿情報を手動で修正・削除した場合は、保存内容を優先します。表示中もタイトル、メモ、マイタグは残ります。',
          'In Main, choose sites such as TikTok or YouTube to preview automatically in lists and details. A title, an automatically detected author name or handle, and a post date still allow previews. Saved text or images and manual edits or deletions take priority over previews. Titles, notes and tags stay visible.',
        ),
        uiText(
          '対応するAndroid端末とChrome拡張では、対象のカードが画面に入ったときに、XやTikTokの短縮リンクの転送先を自動で確認して表示できます。通常の自動表示とは別で、サイトごとに初期オフです。Androidの共有メニューから新しく受け取ったTikTokの短縮リンクは、これまでどおりメインを開くと確認します。',
          'On supported Android devices and in the Chrome extension, choose whether to check and preview X or TikTok short links automatically when cards come into view. These switches are separate from ordinary previews and are off by default. On Android, new TikTok links from the share menu are still checked when you open Main.',
        ),
      ],
    },
    {
      version: '0.25.4',
      paragraphs: [
        uiText(
          'Chromeで一覧が空のときに、もう一方の一覧を開けます。SNS連携や同期は後回しにして、まずリンクやメモを保存できます。設定画面から、設定項目とガイドの説明をまとめて検索できます。ガイドには目的別の使い方も追加しました。',
          'Open your other library from an empty list in Chrome. Save a link or note before setting up social sites or sync. Search settings and help together in Settings. The guide also includes examples for different tasks.',
        ),
      ],
    },
    {
      version: '0.25.3',
      paragraphs: [
        uiText(
          '「AI連携」で自動反映を許可した変更を、通常の同期時にも取り込みます。URLやタグの追加にも対応しました。本文の書き換えや競合は「変更を確認」で判断し、反映した内容は「AIの変更履歴」で確認できます。',
          'Regular sync now applies the AI changes you allow, including new URLs and tags. Use Review changes for text replacements or conflicts. See AI change history for applied changes.',
        ),
      ],
    },
    {
      version: '0.25.2',
      paragraphs: [
        uiText(
          '「AI連携」で、クラウド経由のメモの追加・追記・Markdownのチェック変更を個別に自動反映できます。初期設定はすべてオフです。チェック以外の本文の書き換えは毎回確認します。',
          'In AI integration, you can automatically apply new notes, additions to notes and Markdown checkbox changes from connected AI apps. Each option is off by default. Other text replacements always need your approval.',
        ),
        uiText(
          'Google DriveやDropboxを公式MCPに接続した後、画面のボタンでワンタイムコードをコピーできます。接続を始めたTrueFavに戻って貼り付けてください。',
          'After connecting Google Drive or Dropbox to the official MCP server, use the button to copy the one-time code. Paste it back into TrueFav where you started the connection.',
        ),
      ],
    },
    {
      version: '0.25.1',
      paragraphs: [
        uiText(
          '「今日のメモ」からすぐに書き始められます。書きかけを残したまま「ボード」に移ると、未完了や再表示など8項目の件数を確認できます。',
          'Start writing in Daily note. Switch to the Board to check counts for eight sections, including open tasks and reminders, without losing your draft.',
        ),
        uiText(
          '本文がURLだけなら、一覧から直接開けます。元のURLだけをコピーしたり、TikTokやInstagramの投稿を選んで表示したりできます。',
          'Open a link directly when it is the entire text. Copy just the original URL or choose a TikTok or Instagram post to preview.',
        ),
        uiText(
          '別のタブに移るときも、未送信の変更があれば同期を始めます。同期が終わるまで一覧は閉じないでください。',
          'Pending changes start syncing when you switch tabs. Keep the library open until sync finishes.',
        ),
      ],
    },
    {
      version: '0.25.0',
      paragraphs: [
        uiText(
          'Bluesky、Mastodon、Misskeyで「いいね」やブックマークなどをした投稿を選んで、メインに保存できます。SNSごとに付けるマイタグも設定できます。',
          'Choose posts you liked or bookmarked on Bluesky, Mastodon or Misskey and save them to Main. You can set default tags for each site.',
        ),
        uiText(
          '自動取り込みをオンにすると、TrueFavの一覧を表示している間に新しい項目を確認します。保存済みのカードやメモは上書きしません。',
          'Turn on automatic imports to check for new items while your TrueFav library is visible. Existing cards and notes stay unchanged.',
        ),
        uiText(
          'YouTubeの高評価動画や再生リストはプレビューできます。リンクを保存するときはGoogle Takeoutの再生リストCSVから動画を選んでください。',
          'Preview liked videos and playlists from YouTube. To save links, choose videos from a Google Takeout playlist CSV.',
        ),
        uiText(
          'モバイル版0.14.0では、共有したリンクから公開投稿の情報を補うかどうかを選べます。Androidでは、ニコニコの動画や静画のサムネイル取得も設定できます。',
          'TrueFav Mobile 0.14.0 can optionally fetch public post details for shared links. On Android, you can also enable thumbnails for Niconico videos and illustrations.',
        ),
      ],
    },
  ];
}
