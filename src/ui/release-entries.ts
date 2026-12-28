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
const memoryNews =
  'Image previews and embedded posts use less memory when you scroll past them. If your AI shows an outdated list of MCP tools, see AI integration for steps to check the list.';
const readingNews =
  'Select Continue in card details to pick up where you left off in a note or saved article on this device. Start recording under Recently opened cards to also remember your place in the unfiltered list in your main profile.';
const tiktokNews =
  'When TikTok reports that a video is playing, TrueFav keeps the player open even if you scroll past it for more than 30 seconds.';
const checklistNews =
  'With the updated official MCP server, you can let AI check or uncheck items without letting it rewrite the note. Your existing sharing and write permissions stay the same.';
const receiptNews =
  'Check which tools are available separately from refreshing shared data. Match a receipt ID to AI change history. Your AI can also check which app shared the data, when it was last updated and the MCP server version.';
const grantNews =
  'With the updated official MCP server, you can disconnect one AI app at a time. Data already retrieved and changes already received remain. AI can also check off items in longer notes when you have shared the full text and allowed checkbox changes.';
const historySearchNews =
  'Search AI change history by receipt ID or card name and check what you share from each card. Continue now keeps your reading position when you edit only the title or tags.';
const sourceNews =
  'Filter cards by site using their saved URLs. TrueFav no longer adds site names to your tags. Your existing tags stay as they are.';
const newTabNews =
  'The Chrome extension now groups TrueFav New Tab suggestions, pins and home layout in one place under Advanced.';
const usageText = translator({
  [sourceNews]: [
    '저장한 URL을 기준으로 사이트별 카드를 볼 수 있습니다. 사이트 이름은 이제 태그에 추가되지 않으며 기존 태그는 그대로 유지됩니다.',
    '现在可以根据保存的 URL 按网站筛选卡片。网站名称不会再自动添加到标签中，已有标签保持不变。',
    '現在可以依儲存的 URL 按網站篩選卡片。網站名稱不會再自動加入標籤，原有標籤維持不變。',
  ],
  [newTabNews]: [
    'Chrome 확장 프로그램의 고급 설정에서 TrueFav New Tab의 검색 제안, 고정 카드, 홈 구성을 한곳에서 관리할 수 있습니다.',
    '在 Chrome 扩展程序的高级设置中，可以集中管理 TrueFav New Tab 的搜索建议、置顶卡片和主页布局。',
    '在 Chrome 擴充功能的進階設定中，可集中管理 TrueFav New Tab 的搜尋建議、釘選卡片與首頁配置。',
  ],
  [grantNews]: [
    '업데이트된 공식 MCP 서버에서는 AI 연결을 하나씩 해제할 수 있습니다. AI가 이미 가져간 정보와 도착한 변경 사항은 남습니다. 메모 전문을 공유하고 체크박스 변경을 허용하면 긴 메모에서도 AI가 항목을 체크할 수 있습니다.',
    '使用新版官方 MCP 服务器时，可以单独断开某个 AI 的连接。AI 已获取的信息和已收到的更改会保留。如果已共享笔记全文并允许更改复选框，AI 也可以勾选长笔记中的事项。',
    '使用新版官方 MCP 伺服器時，可以單獨中斷某個 AI 的連線。AI 已取得的資訊和已收到的變更會保留。若已分享筆記全文並允許變更核取方塊，AI 也可以勾選長筆記中的事項。',
  ],
  [historySearchNews]: [
    '접수 번호나 카드 이름으로 AI 변경 내역을 검색하고 카드별 공유 범위를 확인할 수 있습니다. 이제 제목이나 태그만 수정하면 이어 보기에서 읽던 위치가 유지됩니다.',
    '可以按回执编号或卡片名称搜索 AI 更改历史记录，也可以在每张卡片中查看共享范围。只修改标题或标签时，“继续查看”会保留阅读位置。',
    '可依收件編號或卡片名稱搜尋 AI 變更記錄，也可以在每張卡片中查看分享範圍。只修改標題或標籤時，「繼續查看」會保留閱讀位置。',
  ],
  [checklistNews]: [
    '공식 MCP 서버가 업데이트되면 메모 본문을 다시 쓸 권한 없이 AI가 항목을 체크하거나 해제하도록 허용할 수 있습니다. 기존 공유 범위와 쓰기 권한은 그대로 유지됩니다.',
    '使用新版官方 MCP 服务器时，可以只允许 AI 勾选或取消勾选清单项，无需允许改写笔记正文。原有的共享范围和写入权限保持不变。',
    '使用新版官方 MCP 伺服器時，可以只允許 AI 勾選或取消勾選清單項目，無需允許改寫筆記內文。原有的分享範圍和寫入權限維持不變。',
  ],
  [receiptNews]: [
    '공유 데이터를 업데이트하지 않고도 사용 가능한 도구를 확인할 수 있습니다. 접수 번호를 AI 변경 내역과 대조해 보세요. AI에서도 공유한 앱의 종류, 마지막 업데이트 시각, MCP 서버 버전을 확인할 수 있습니다.',
    '无需更新共享数据即可检查可用的操作。可用回执编号核对 AI 更改历史记录。AI 也能查看共享数据的应用类型、上次更新时间和 MCP 服务器版本。',
    '無需更新分享資料即可檢查可用的操作。可用收件編號核對 AI 變更記錄。AI 也能查看分享資料的應用程式類型、上次更新時間和 MCP 伺服器版本。',
  ],
  [readingNews]: [
    '카드 상세 화면에서 ‘이어 보기’를 선택하면 이 기기에서 메모나 저장한 글을 읽던 위치로 돌아갈 수 있습니다. ‘최근에 열어 본 카드’에서 기록을 시작하면 필터가 없는 메인 목록에서도 보던 위치로 돌아갑니다.',
    '在卡片详情中选择“继续查看”，就能在这台设备上从上次读到的位置继续阅读笔记或已保存的文章。开启“最近打开的卡片”记录后，主个人资料中未筛选的列表也会恢复到上次浏览的位置。',
    '在卡片詳細資料中選擇「繼續查看」，就能在這部裝置上從上次讀到的位置繼續閱讀筆記或已儲存的文章。開啟「最近開啟的卡片」記錄後，主設定檔中未篩選的清單也會回到上次瀏覽的位置。',
  ],
  [tiktokNews]: [
    'TikTok에서 동영상이 재생 중이라는 신호를 보내면 스크롤로 영상이 화면 밖에 30초 넘게 있어도 플레이어를 닫지 않습니다.',
    '收到 TikTok 的播放信号后，只要视频仍在播放，即使滚出屏幕超过 30 秒，TrueFav 也会保留播放器。',
    '收到 TikTok 的播放訊號後，只要影片仍在播放，即使捲出畫面超過 30 秒，TrueFav 也會保留播放器。',
  ],
  [memoryNews]: [
    '목록을 스크롤할 때 화면 밖으로 나간 이미지 미리보기와 삽입된 게시물이 사용하는 메모리를 줄였습니다. AI에 이전 MCP 도구 목록이 표시되면 AI 연동에서 확인 방법을 살펴보세요.',
    '滚动列表时，移出屏幕的图片预览和嵌入帖子占用的内存更少了。如果 AI 显示的是旧版 MCP 工具列表，可在“AI 集成”中查看检查方法。',
    '捲動清單時，移出畫面的圖片預覽和嵌入貼文占用的記憶體更少了。如果 AI 顯示的是舊版 MCP 工具清單，可在「AI 整合」中查看檢查方式。',
  ],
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
          '保存したURLからサイト別にカードを絞り込めます。サイト名は新たにタグへ追加しません。保存済みのタグはそのまま残ります。',
          sourceNews,
        ),
        usageText(
          'Chrome拡張の「詳細設定」で、TrueFav New Tabの検索候補、ピン留め、ホームの並び順をまとめて変更できます。',
          newTabNews,
        ),
      ],
    },
    {
      version: '0.28.2',
      paragraphs: [
        usageText(
          '新しい公式MCPサーバーでは、AIの接続を1件ずつ解除できます。AIが取得済みの情報や届いた変更は残ります。全文を共有し、チェック変更を許可した長いメモでも、AIがチェックを付け外しできます。',
          grantNews,
        ),
        usageText(
          '「AIの変更履歴」を受付番号やカード名で検索でき、カードごとに共有内容を確認できます。タイトルやタグだけを変えても「続きから」の読書位置を保ちます。',
          historySearchNews,
        ),
      ],
    },
    {
      version: '0.28.1',
      paragraphs: [
        usageText(
          '新しい公式MCPサーバーでは、メモ本文の書き換えを許可せずに、AIにチェックの付け外しだけを許可できます。既存の共有範囲や書き込み権限は変わりません。',
          checklistNews,
        ),
        usageText(
          '共有データを更新せずに、使える操作を確認できます。変更の受付番号は「AIの変更履歴」と照合できます。AIからも共有元のアプリの種類、最終更新日時、MCPサーバーの版を確認できます。',
          receiptNews,
        ),
      ],
    },
    {
      version: '0.28.0',
      paragraphs: [
        usageText(
          'カード詳細で「続きから」を選ぶと、この端末でメモや保存した記事を読んでいた位置に戻れます。「最近開いたカード」で記録を開始すると、メインの一覧を絞り込まずに見ていた位置も覚えます。',
          readingNews,
        ),
        usageText(
          'TikTokの動画が再生中だと確認できる間は、スクロールで画面外に出てから30秒以上経ってもプレーヤーを閉じません。',
          tiktokNews,
        ),
      ],
    },
    {
      version: '0.27.3',
      paragraphs: [
        usageText(
          '一覧をスクロールしたときに、画面外の画像プレビューや埋め込みが使うメモリを減らしました。AIに表示されるMCPの操作一覧が古いときは、「AI連携」で確認方法を案内します。',
          memoryNews,
        ),
      ],
    },
    {
      version: '0.27.2',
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
          'Google Takeoutの再生リストCSVからYouTubeの動画を選び、リンクを保存できます。',
          'Select YouTube videos from a Google Takeout playlist CSV and save their links.',
        ),
        uiText(
          'モバイル版0.14.0では、共有したリンクから公開投稿の情報を補うかどうかを選べます。Androidでは、ニコニコの動画や静画のサムネイル取得も設定できます。',
          'TrueFav Mobile 0.14.0 can optionally fetch public post details for shared links. On Android, you can also enable thumbnails for Niconico videos and illustrations.',
        ),
      ],
    },
  ];
}
