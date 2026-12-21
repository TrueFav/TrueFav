export const releaseTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Use the tag icon in Chrome’s side panel for a compact view. Pin links, edit tags and check save results.':
    [
      'Chrome 측면 패널에서 태그 아이콘을 눌러 간단한 보기로 바꾸세요. 링크 고정, 태그 편집, 저장 결과 확인이 가능합니다.',
      '点击 Chrome 侧边栏中的标签图标切换为紧凑视图。可以置顶链接、编辑标签并查看保存结果。',
      '點選 Chrome 側邊面板的標籤圖示即可切換為精簡檢視。您可以釘選連結、編輯標籤並查看儲存結果。',
    ],
  'TrueFav checks for saved links, including shortened YouTube links. Use the tag icon in the library to put tags first.':
    [
      'TrueFav는 짧은 YouTube 링크도 이미 저장했는지 확인합니다. 라이브러리에서 태그 아이콘을 누르면 태그가 먼저 표시됩니다.',
      'TrueFav 会检查链接是否已保存，也能识别 YouTube 短链接。点击收藏库中的标签图标可优先显示标签。',
      'TrueFav 會檢查連結是否已儲存，也能辨識 YouTube 短網址。點選收藏庫中的標籤圖示可優先顯示標籤。',
    ],
  'If automatic saving fails and the post can be identified, open the warning to review the link before saving.':
    [
      '자동 저장에 실패하고 게시물을 확인할 수 있으면 경고에서 링크를 검토한 후 저장할 수 있습니다.',
      '自动保存失败时，如果能识别帖子，可以从警告中确认链接后再保存。',
      '自動儲存失敗時，若能辨識貼文，可以從警告中確認連結後再儲存。',
    ],
  'What’s new in {0}': ['{0}의 새로운 기능', '{0} 更新内容', '{0} 更新內容'],
  'Search your saved links in Chrome’s side panel without leaving the current page. Open it from General settings.':
    [
      '현재 페이지를 보면서 Chrome 측면 패널에서 저장한 링크를 검색할 수 있습니다. 일반 설정에서 패널을 여세요.',
      '在 Chrome 侧边栏中，可以一边浏览当前页面，一边搜索已保存的链接。前往“常规”设置即可打开侧边栏。',
      '在 Chrome 側邊面板中，可以一邊瀏覽目前的網頁，一邊搜尋已儲存的連結。前往「常規」設定即可開啟側邊面板。',
    ],
  'The panel shows bookmarks by default. Switch to social posts or both, and filter by your tags.': [
    '처음에는 북마크만 표시됩니다. SNS 게시물만 보거나 둘 다 볼 수 있으며 내 태그로 필터링할 수도 있습니다.',
    '侧边栏默认只显示书签。可以切换为只显示社交帖子或两者都显示，也可以按“我的标签”筛选。',
    '側邊面板預設只顯示書籤。可以切換為只顯示社群貼文或兩者都顯示，也可以依「我的標籤」篩選。',
  ],
  'Side panel settings': ['측면 패널 설정', '侧边栏设置', '側邊面板設定'],
  'Import links from a CSV export by choosing collections from Raindrop.io or tags from Pocket.': [
    '미리 내보낸 CSV 파일에서 Raindrop.io는 컬렉션별로, Pocket은 태그별로 링크를 골라 가져올 수 있습니다.',
    '导入之前导出的 CSV 时，Raindrop.io 的链接可按收藏集选择，Pocket 的链接可按标签选择。',
    '匯入先前匯出的 CSV 時，Raindrop.io 的連結可依收藏集選取，Pocket 的連結可依標籤選取。',
  ],
  'Select links from Hatena Bookmark HTML and Notion database CSVs. To import Notion pages as notes, unzip your export and choose the Markdown files (.md). Attachments are excluded.':
    [
      '하테나 북마크 HTML과 Notion 데이터베이스 CSV에서 링크를 선택할 수 있습니다. Notion의 ZIP 파일을 풀고 Markdown 파일(.md)을 선택하면 페이지를 메모로 가져옵니다. 첨부 파일은 제외됩니다.',
      '可从 Hatena Bookmark HTML 和 Notion 数据库 CSV 中选择链接。解压 Notion 导出的 ZIP 并选择 Markdown 文件（.md），可将页面导入为笔记。不含附件。',
      '可從 Hatena Bookmark HTML 和 Notion 資料庫 CSV 中選取連結。將 Notion 匯出的 ZIP 解壓縮並選取 Markdown 檔案（.md），可將頁面匯入為筆記。不含附件。',
    ],
  'After a selective import, you can undo it to move only newly added, unchanged cards to Trash.': [
    '선택한 항목을 가져온 직후 실행을 취소하면 이번에 추가되어 아직 변경되지 않은 카드만 휴지통으로 옮길 수 있습니다.',
    '选择性导入后可立即撤销，仅将本次新增且未更改的卡片移至回收站。',
    '選擇性匯入後可立即復原，僅將本次新增且未更改的卡片移至垃圾桶。',
  ],
  'After syncing, the web app can show YouTube and Niconico Video thumbnails saved by the extension.': [
    '동기화하면 확장 프로그램에서 저장한 YouTube와 니코니코 동화의 썸네일을 웹 버전에서도 볼 수 있습니다.',
    '同步后，网页版也能显示扩展程序保存的 YouTube 和 Niconico 动画缩略图。',
    '同步後，網頁版也能顯示擴充功能儲存的 YouTube 和 Niconico 動畫縮圖。',
  ],
  'When you save a YouTube or Niconico video, TrueFav shows the thumbnail if the video page provides one.': [
    'YouTube나 니코니코 동화의 동영상을 저장하면 해당 페이지에서 제공하는 썸네일이 표시됩니다.',
    '保存 YouTube 或 Niconico 动画的视频时，如果视频页面提供缩略图，TrueFav 就会显示它。',
    '儲存 YouTube 或 Niconico 動畫的影片時，如果影片頁面提供縮圖，TrueFav 就會顯示它。',
  ],
  'Displaying a thumbnail contacts the image provider. You can remove it by editing the card.': [
    '썸네일을 표시할 때 이미지 제공 서버에 연결합니다. 카드를 편집해 썸네일을 제거할 수 있습니다.',
    '显示缩略图时会连接到图片来源网站。可以在编辑卡片时移除缩略图。',
    '顯示縮圖時會連線至圖片來源網站。可以在編輯卡片時移除縮圖。',
  ],
  'On connected sites, reopening a saved video can fill in a missing thumbnail. Thumbnails you removed stay off.':
    [
      '연동한 사이트에서 저장된 동영상을 다시 열면 누락된 썸네일을 추가할 수 있습니다. 직접 제거한 썸네일은 다시 표시되지 않습니다.',
      '在已关联的网站上再次打开已保存的视频时，TrueFav 可以补上缺失的缩略图。手动移除的缩略图不会恢复。',
      '在已連結的網站上再次開啟已儲存的影片時，TrueFav 可以補上缺少的縮圖。手動移除的縮圖不會還原。',
    ],
  'Import bookmarks by folder or Evernote notes by tag. You can also turn Markdown files from Obsidian or other apps into notes.':
    [
      '북마크는 폴더별로, Evernote 노트는 태그별로 골라 가져올 수 있습니다. Obsidian 등에서 만든 Markdown 파일도 메모로 가져올 수 있습니다.',
      '可以按文件夹选择要导入的书签，或按标签选择 Evernote 笔记。也可以将 Obsidian 等应用中的 Markdown 文件导入为笔记。',
      '可以依資料夾選擇要匯入的書籤，或依標籤選擇 Evernote 筆記。也可以將 Obsidian 等應用程式中的 Markdown 檔案匯入為筆記。',
    ],
  'Preview the count and a few examples before importing. Markdown imports exclude images and attachments.': [
    '가져오기 전에 항목 수와 예시를 확인할 수 있습니다. Markdown 파일을 가져올 때는 이미지와 첨부 파일이 제외됩니다.',
    '导入前可以查看数量和部分示例。导入 Markdown 时不包含图片和附件。',
    '匯入前可以查看數量和部分範例。匯入 Markdown 時不包含圖片和附件。',
  ],
  'In General settings, you can use the external service phixiv to show uncropped covers for supported pixiv works.':
    [
      '일반 설정에서 외부 서비스인 phixiv를 선택하면 지원되는 pixiv 작품의 표지 전체를 볼 수 있습니다.',
      '在“常规”设置中选择外部服务 phixiv，即可显示支持此功能的 pixiv 作品的完整封面。',
      '在「常規」設定中選擇外部服務 phixiv，即可顯示支援此功能的 pixiv 作品的完整封面。',
    ],
  'New AI connections include phixiv viewing links for pixiv works by default. You can uncheck this option before connecting.':
    [
      'AI를 새로 연결할 때는 pixiv 작품을 볼 수 있는 phixiv 링크 공유가 기본으로 선택됩니다. 연결 전에 선택을 해제할 수 있습니다.',
      '新建 AI 连接时，默认勾选分享 pixiv 作品的 phixiv 浏览链接。可以在连接前取消勾选。',
      '建立新的 AI 連線時，預設勾選分享 pixiv 作品的 phixiv 瀏覽連結。可以在連線前取消勾選。',
    ],
  'Cover display and sharing links with AI are separate settings. When AI opens a link, phixiv receives the artwork ID. Existing connections are unchanged.':
    [
      '표지 표시와 AI 링크 공유는 따로 설정할 수 있습니다. AI가 링크를 열면 phixiv에 작품 ID가 전달됩니다. 기존 연결 설정은 그대로 유지됩니다.',
      '封面显示和向 AI 分享链接可以分别设置。AI 打开链接时，phixiv 会收到作品 ID。现有连接设置保持不变。',
      '封面顯示和向 AI 分享連結可以分別設定。AI 開啟連結時，phixiv 會收到作品 ID。現有連線設定維持不變。',
    ],
  'TrueFav warns you on the social site if it detects that a layout change may have prevented an automatic save.':
    [
      '소셜 사이트의 화면 변경으로 자동 저장에 실패했을 가능성이 감지되면 해당 사이트에서 바로 알려드립니다.',
      '如果检测到社交网站的页面布局变化可能导致自动保存失败，TrueFav 会在该网站上提醒你。',
      '如果偵測到社交網站的頁面配置變更可能導致自動儲存失敗，TrueFav 會在該網站上提醒你。',
    ],
  'If the post is missing from your list, paste its link in Add URL.': [
    '목록에 게시물이 없으면 ‘URL 추가’에 게시물 링크를 붙여넣으세요.',
    '如果列表中没有这条帖子，请将帖子链接粘贴到“添加网址”中。',
    '如果清單中沒有這則貼文，請將貼文連結貼到「新增網址」中。',
  ],
  'Preview and import Evernote notes (ENEX) or browser bookmarks (HTML).': [
    'Evernote 노트(ENEX)나 브라우저 북마크(HTML)를 미리 확인하고 가져올 수 있습니다.',
    '导入 Evernote 笔记（ENEX）或浏览器书签（HTML）前可先预览。',
    '匯入 Evernote 筆記（ENEX）或瀏覽器書籤（HTML）前可先預覽。',
  ],
  'Choose whether to import tags and folder names as tags. Evernote attachments and encrypted text are excluded.':
    [
      '태그와 폴더 이름을 내 태그로 가져올지 선택할 수 있습니다. Evernote 첨부 파일과 암호화된 텍스트는 제외됩니다.',
      '可选择是否将标签和文件夹名称导入“我的标签”。Evernote 附件和加密文字不会导入。',
      '可選擇是否將標籤和資料夾名稱匯入「我的標籤」。Evernote 附件和加密文字不會匯入。',
    ],
  'Restore your cards directly from a TrueFav offline HTML file.': [
    'TrueFav 오프라인 열람용 HTML 파일에서 카드를 바로 복원할 수 있습니다.',
    '可直接从 TrueFav 离线阅读 HTML 文件恢复卡片。',
    '可直接從 TrueFav 離線閱讀用 HTML 檔案還原卡片。',
  ],
  'TrueFav now detects likes and bookmarks in more views on X.': [
    '이제 X의 더 많은 화면에서 좋아요와 북마크를 감지합니다.',
    '现在可以在 X 的更多页面上识别点赞和添加书签操作。',
    '現在可以在 X 的更多頁面上偵測按讚和加入書籤的操作。',
  ],
  'Check your backup and sync status and save an HTML file to read offline.': [
    '카드의 백업 및 동기화 상태를 확인하고 오프라인에서 읽을 수 있는 HTML 파일을 저장하세요.',
    '查看卡片的备份和同步状态，还可保存 HTML 文件供离线阅读。',
    '查看卡片的備份和同步狀態，還可儲存 HTML 檔案供離線閱讀。',
  ],
  'Select several cards and preview the tags to add or remove before applying changes.': [
    '여러 카드를 선택하고 추가하거나 제거할 태그를 미리 확인한 후 한 번에 적용할 수 있습니다.',
    '选择多张卡片，预览要添加或移除的标签后，即可批量应用更改。',
    '選取多張卡片，預覽要新增或移除的標籤後，即可一次套用變更。',
  ],
  'Choose whether to include saved searches and pinned tags when backing up or copying from the web app. They are excluded by default.':
    [
      '저장한 검색 조건과 고정한 태그는 직접 선택한 경우에만 백업하거나 웹 앱에서 복사할 수 있습니다.',
      '只有勾选相应选项，备份或从网页版复制时才会包含保存的搜索条件和置顶标签。',
      '只有勾選相應選項，備份或從網頁版複製時才會包含儲存的搜尋條件和釘選的標籤。',
    ],
  'Unchanged cards sync faster. We fixed an issue that could leave edits to article text unsent during sync.':
    [
      '변경되지 않은 카드를 더 빠르게 다시 동기화합니다. 동기화 중에 기사 본문만 변경하면 전송되지 않던 문제도 해결했습니다.',
      '未更改的卡片重新同步更快了。修复了同步期间仅更改文章正文时可能未上传的问题。',
      '未變更的卡片重新同步更快了。修正了同步期間僅變更文章內文時可能未上傳的問題。',
    ],
  'Review social sites': ['소셜 연동 확인', '检查社交网站设置', '檢查社交網站設定'],
  'See which sites can save and which tabs need a reload. Your save settings are unchanged.': [
    '어느 사이트에서 저장할 수 있는지, 어떤 탭을 새로고침해야 하는지 확인하세요. 기존 저장 설정은 유지됩니다.',
    '现在可以查看哪些网站可以保存、哪些标签页需要刷新。原有的保存设置保持不变。',
    '現在可以查看哪些網站可以儲存、哪些分頁需要重新整理。原有的儲存設定維持不變。',
  ],
  'To see only a notification after saving, turn off the editor for instant saves in Social sites.': [
    '저장 후 알림만 보려면 소셜 연동에서 즉시 저장 후 편집기 표시를 끄세요.',
    '如果只想看到保存通知，请在社交网站设置中关闭即时保存后显示编辑器的选项。',
    '如果只想看到儲存通知，請在社交網站設定中關閉立即儲存後顯示編輯器的選項。',
  ],
  'Before freeing up space after a transfer, you can now see which fields differ between the web app and extension. Update both to {0} or later.':
    [
      '이전 후 저장 공간을 확보하기 전에 웹 앱과 확장 프로그램에서 어떤 항목이 다른지 확인할 수 있습니다. 양쪽 모두 {0} 이상으로 업데이트하세요.',
      '迁移后，释放空间前可查看网页版与扩展程序之间有哪些字段不同。请将两者都更新至 {0} 或更高版本。',
      '移轉後，釋放空間前可查看網頁版與擴充功能之間有哪些欄位不同。請將兩者都更新至 {0} 以上版本。',
    ],
  'Sync now keeps cards restored on another device while this device was offline.': [
    '이 기기가 오프라인인 동안 다른 기기에서 복원한 카드가 동기화 후에도 유지됩니다.',
    '同步时会保留此设备离线期间在其他设备上恢复的卡片。',
    '同步時會保留此裝置離線期間在其他裝置上還原的卡片。',
  ],
};
