export const migrationTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Import notes': ['메모 가져오기', '导入笔记', '匯入記事'],
  'Import from another service': ['다른 서비스에서 가져오기', '从其他服务导入', '從其他服務匯入'],
  'Import source': ['가져올 서비스', '导入来源', '匯入來源'],
  'Browser bookmarks': ['브라우저 북마크', '浏览器书签', '瀏覽器書籤'],
  'Read bookmarks from Chrome': ['Chrome에서 직접 읽기', '直接从 Chrome 读取', '直接從 Chrome 讀取'],
  'Paste URLs': ['URL 붙여넣기', '粘贴网址', '貼上網址'],
  'Paste one URL per line.': [
    '한 줄에 URL 하나씩 붙여넣으세요.',
    '请每行粘贴一个网址。',
    '請每行貼上一個網址。',
  ],
  'Review links': ['가져올 링크 확인', '确认要导入的链接', '確認要匯入的連結'],
  'Choose a bookmarks HTML file': ['북마크 HTML 파일 선택', '选择书签 HTML 文件', '選擇書籤 HTML 檔案'],
  Duplicates: ['중복', '重复项', '重複項目'],
  'Checking links…': ['링크 확인 중…', '正在检查链接…', '正在檢查連結…'],
  'Checking… {0} checked.': [
    '확인 중… {0}개 확인됨.',
    '正在检查…已检查 {0} 项。',
    '正在檢查…已檢查 {0} 項。',
  ],
  'Allow access, then choose folders to import. TrueFav leaves your bookmarks unchanged and releases newly granted access after reading.':
    [
      '권한을 허용한 뒤 가져올 폴더를 선택하세요. 원본 북마크는 변경하지 않으며, 이번에 받은 권한은 읽은 직후 해제합니다.',
      '授权后选择要导入的文件夹。TrueFav 不会修改原有书签，读取后会立即移除本次授予的权限。',
      '授權後選擇要匯入的資料夾。TrueFav 不會修改原有書籤，讀取後會立即移除這次授予的權限。',
    ],
  'Paste links to import them. To keep folders, use the Chrome extension or select an HTML file.': [
    '링크만 붙여넣어도 됩니다. 폴더를 유지하려면 Chrome 확장 프로그램을 사용하거나 HTML 파일을 선택하세요.',
    '粘贴链接即可导入。要保留文件夹，请使用 Chrome 扩展程序或选择 HTML 文件。',
    '貼上連結即可匯入。若要保留資料夾，請使用 Chrome 擴充功能或選擇 HTML 檔案。',
  ],
  'Permission declined. No bookmarks were read. You can paste URLs instead.': [
    '권한을 허용하지 않아 북마크를 읽지 않았습니다. URL을 붙여넣을 수도 있습니다.',
    '未获授权，没有读取书签。您也可以粘贴网址。',
    '未獲授權，未讀取書籤。您也可以貼上網址。',
  ],
  'Could not read Chrome bookmarks. Try again or paste URLs.': [
    'Chrome 북마크를 읽지 못했습니다. 다시 시도하거나 URL을 붙여넣으세요.',
    '无法读取 Chrome 书签。请重试或粘贴网址。',
    '無法讀取 Chrome 書籤。請重試或貼上網址。',
  ],
  'Could not release bookmark access. Check the extension settings in Chrome.': [
    '북마크 접근 권한을 해제하지 못했습니다. Chrome 확장 프로그램 설정을 확인하세요.',
    '无法移除书签访问权限。请检查 Chrome 扩展程序设置。',
    '無法移除書籤存取權限。請檢查 Chrome 擴充功能設定。',
  ],
  'Hatena Bookmark': ['하테나 북마크', 'Hatena Bookmark', 'Hatena Bookmark'],
  '{0} ({1})': ['{0} ({1})', '{0}（{1}）', '{0}（{1}）'],
  'Import notes from Google Keep': [
    'Google Keep 메모 가져오기',
    '从 Google Keep 导入笔记',
    '從 Google Keep 匯入記事',
  ],
  'Choose an HTML bookmark export from your browser. You can select folders.': [
    '브라우저에서 내보낸 북마크 HTML 파일을 선택하세요. 폴더별로 가져올 수 있습니다.',
    '选择从浏览器导出的书签 HTML 文件。可以按文件夹选择。',
    '選擇從瀏覽器匯出的書籤 HTML 檔。可依資料夾選取。',
  ],
  'Choose an ENEX export from Evernote. You can select tags.': [
    'Evernote에서 내보낸 ENEX 파일을 선택하세요. 태그별로 가져올 수 있습니다.',
    '选择从 Evernote 导出的 ENEX 文件。可以按标签选择。',
    '選擇從 Evernote 匯出的 ENEX 檔。可依標籤選取。',
  ],
  'Unzip Google Takeout and select JSON files in the Keep folder. Choose up to 1,000 files (2 MB each, 50 MB total).':
    [
      'Google Takeout에서 받은 ZIP 파일을 풀고 Keep 폴더의 JSON 파일을 선택하세요. 파일당 2 MB, 한 번에 최대 1,000개, 총 50 MB까지 선택할 수 있습니다.',
      '解压 Google Takeout 的 ZIP 文件，选择 Keep 文件夹中的 JSON 文件。每次最多选择 1,000 个文件，单个文件不超过 2 MB，合计不超过 50 MB。',
      '解壓縮 Google Takeout 的 ZIP 檔，選取 Keep 資料夾中的 JSON 檔。每次最多選取 1,000 個檔案，每個檔案不超過 2 MB，合計不超過 50 MB。',
    ],
  'Text and checklists are saved as plain text. Labels become tags. Trash, attachments and reminders are excluded.':
    [
      '본문과 체크리스트는 일반 텍스트로 저장하고 라벨은 태그로 가져옵니다. 휴지통, 첨부 파일, 알림은 제외합니다.',
      '正文和核对清单以纯文本保存，标签可导入为我的标签。不导入回收站中的笔记、附件和提醒。',
      '內文和核取清單會儲存為純文字，標籤可匯入為我的標籤。不匯入垃圾桶內的記事、附件和提醒。',
    ],
  'Unzip the Markdown & CSV export. Choose the database CSV for links or switch to Obsidian (Markdown) for pages. Attachments are excluded.':
    [
      '마크다운과 CSV로 내보낸 ZIP을 푸세요. 링크는 데이터베이스 CSV를, 페이지는 가져올 서비스에서 Obsidian(Markdown)을 선택하세요. 첨부 파일은 제외합니다.',
      '用 Markdown 和 CSV 格式导出并解压。导入链接请选择数据库 CSV，导入页面请将来源切换到 Obsidian（Markdown）。不包含附件。',
      '以 Markdown 和 CSV 格式匯出並解壓縮。匯入連結請選資料庫 CSV，匯入頁面請將來源切換為 Obsidian（Markdown）。不含附件。',
    ],
  '{0} items outside these results are also selected.': [
    '검색 결과 외에 {0}개가 더 선택되어 있습니다.',
    '搜索结果以外另有 {0} 项已选中。',
    '搜尋結果以外另有 {0} 項已選取。',
  ],
  'Restore directly from TrueFav offline HTML or JSONL. Missing articles can be restored without overwriting existing cards or bringing back deleted cards or text.':
    [
      'TrueFav 오프라인 열람용 HTML이나 JSONL에서 바로 복원할 수 있습니다. 기존 카드를 덮어쓰지 않고 누락된 글 본문을 채웁니다. 삭제한 카드나 본문은 복원되지 않습니다.',
      '可直接从 TrueFav 离线阅读 HTML 或 JSONL 恢复数据。缺失的文章正文会补齐，已有卡片不会被覆盖，已删除的卡片或正文也不会恢复。',
      '可直接從 TrueFav 離線閱讀用 HTML 或 JSONL 還原資料。缺少的文章正文會補齊，現有卡片不會被覆寫，已刪除的卡片或正文也不會還原。',
    ],
  'Preview and select browser bookmarks by folder (HTML) or Evernote notes by tag (ENEX).': [
    '브라우저 북마크(HTML)는 폴더별로, Evernote 메모(ENEX)는 태그별로 선택하고 추가할 항목을 미리 확인하세요.',
    '按文件夹选择浏览器书签（HTML），或按标签选择 Evernote 笔记（ENEX），并预览要导入的内容。',
    '依資料夾選取瀏覽器書籤（HTML），或依標籤選取 Evernote 筆記（ENEX），並預覽要匯入的內容。',
  ],
  'Select collections from Raindrop.io or tags from Pocket using a previously exported UTF-8 CSV.': [
    '이전에 내보낸 UTF-8 CSV 파일을 선택하세요. Raindrop.io는 컬렉션별로, Pocket은 태그별로 선택할 수 있습니다.',
    '请选择之前导出的 UTF-8 编码的 CSV 文件。Raindrop.io 可按收藏集选择，Pocket 可按标签选择。',
    '請選擇先前匯出的 UTF-8 編碼 CSV 檔案。Raindrop.io 可依收藏集選取，Pocket 可依標籤選取。',
  ],
  'Unrecognized CSV columns. Choose a CSV from TrueFav, Raindrop.io or Pocket. For Notion, use “Import Notion CSV” to choose columns.':
    [
      'CSV의 열을 인식할 수 없습니다. TrueFav, Raindrop.io 또는 Pocket의 CSV를 선택하세요. Notion은 ‘Notion CSV 가져오기’에서 열을 선택하세요.',
      '无法识别 CSV 的列。请选择 TrueFav、Raindrop.io 或 Pocket 的 CSV。如使用 Notion，请点击“导入 Notion CSV”选择列。',
      '無法辨識 CSV 的欄位。請選取 TrueFav、Raindrop.io 或 Pocket 的 CSV。若使用 Notion，請按「匯入 Notion CSV」選取欄位。',
    ],
  'Import from Hatena Bookmark': [
    '하테나 북마크에서 가져오기',
    '从 Hatena Bookmark 导入',
    '從 Hatena Bookmark 匯入',
  ],
  'Choose a bookmark HTML file to filter by tag and keep comments as notes.': [
    '북마크 HTML 파일을 선택하면 태그별로 고를 수 있습니다. 댓글은 메모로 저장됩니다.',
    '选择书签 HTML 文件后可按标签筛选，评论将保存为笔记。',
    '選取書籤 HTML 檔案後可依標籤篩選，留言將儲存為筆記。',
  ],
  'Comments are kept as notes. Items marked private are skipped.': [
    '댓글은 메모로 저장합니다. 비공개로 표시된 항목은 건너뜁니다.',
    '评论将保存为笔记。跳过标记为私密的条目。',
    '留言將儲存為筆記。略過標示為私人項目的書籤。',
  ],
  'Import Notion CSV': ['Notion CSV 가져오기', '导入 Notion CSV', '匯入 Notion CSV'],
  'Link tags to include': ['가져올 링크의 태그', '选择链接标签', '選取連結標籤'],
  'Links matching any selected tag are included. Importing tags keeps their other tags too.': [
    '선택한 태그 중 하나라도 있는 링크를 가져옵니다. 태그를 가져오면 다른 태그도 유지됩니다.',
    '导入带有任一所选标签的链接。导入标签时也会保留链接的其他标签。',
    '匯入帶有任一所選標籤的連結。匯入標籤時也會保留連結的其他標籤。',
  ],
  'Import links from Notion': ['Notion에서 링크 가져오기', '从 Notion 导入链接', '從 Notion 匯入連結'],
  'Import link tags as my tags': [
    '링크의 태그를 내 태그로 가져오기',
    '将链接标签导入“我的标签”',
    '將連結標籤匯入「我的標籤」',
  ],
  'Export as Markdown & CSV and unzip. Choose a database CSV for links, or import .md pages with the Markdown button above. Attachments are excluded.':
    [
      'Markdown 및 CSV로 내보낸 ZIP 파일의 압축을 푸세요. 링크는 데이터베이스 CSV로 가져오고 .md 페이지는 위의 Markdown 버튼으로 가져오세요. 첨부 파일은 제외됩니다.',
      '导出为 Markdown 和 CSV 并解压。请选择数据库 CSV 导入链接，或用上方的 Markdown 按钮导入 .md 页面。不含附件。',
      '匯出為 Markdown 和 CSV 並解壓縮。請選取資料庫 CSV 匯入連結，或使用上方的 Markdown 按鈕匯入 .md 頁面。不含附件。',
    ],
  'Choose Notion columns': ['Notion 열 선택', '选择 Notion 列', '選取 Notion 欄位'],
  'Choose a URL column. Rows without links and unselected columns are skipped. Tags are separated by commas.':
    [
      'URL 열을 선택하세요. 링크가 없는 행과 선택하지 않은 열은 건너뜁니다. 태그는 쉼표로 구분합니다.',
      '请选择网址列。跳过没有链接的行和未选择的列。标签用英文逗号分隔。',
      '請選取網址欄。略過沒有連結的列及未選取的欄。標籤以半形逗號分隔。',
    ],
  'Choose a column': ['열 선택', '选择列', '選取欄位'],
  'Skip column': ['가져오지 않기', '不导入', '不匯入'],
  'Choose each column only once.': [
    '같은 열을 중복해서 선택할 수 없습니다.',
    '每列只能选择一次。',
    '每個欄位只能選取一次。',
  ],
  'Preview import': ['가져올 내용 확인', '预览导入内容', '預覽匯入內容'],
  'Undo last import ({0})': [
    '마지막 가져오기 실행 취소({0}개)',
    '撤销上次导入（{0} 项）',
    '復原上次匯入（{0} 項）',
  ],
  'Available in this tab until you reload it or start another import.': [
    '이 탭을 새로 고치거나 다음 가져오기를 시작하기 전까지 실행 취소할 수 있습니다.',
    '在此标签页刷新或开始下次导入前可撤销。',
    '在此分頁重新整理或開始下次匯入前可復原。',
  ],
  'Move only unchanged cards from this import ({0} added) to Trash? This affects synced devices. Data already sent to AI cannot be recalled.':
    [
      '이번에 추가한 카드 {0}개 중 변경되지 않은 카드만 휴지통으로 옮길까요? 동기화된 기기에도 반영됩니다. AI에 이미 전달된 내용은 취소할 수 없습니다.',
      '要将此次新增的 {0} 张卡片中未更改的卡片移至回收站吗？此操作也会同步到其他设备。已发送给 AI 的内容无法撤回。',
      '要將此次新增的 {0} 張卡片中未更改的卡片移至垃圾桶嗎？此操作也會同步到其他裝置。已傳送給 AI 的內容無法收回。',
    ],
  'Undoing import…': ['가져오기 실행 취소 중…', '正在撤销导入…', '正在復原匯入…'],
  'Could not undo the import. Please try again.': [
    '가져오기를 취소할 수 없습니다. 다시 시도하세요.',
    '无法撤销导入。请重试。',
    '無法復原匯入。請再試一次。',
  ],
  'Moved to Trash ({0}). Changed or unavailable cards skipped ({1}).': [
    '휴지통으로 옮긴 카드 {0}개. 변경되었거나 찾을 수 없어 제외한 카드 {1}개.',
    '已将 {0} 张卡片移至回收站。已跳过 {1} 张更改过或不可用的卡片。',
    '已將 {0} 張卡片移至垃圾桶。已略過 {1} 張已更改或無法使用的卡片。',
  ],
  'Files to import': ['가져올 파일', '要导入的文件', '要匯入的檔案'],
  'Folders to import': ['가져올 폴더', '要导入的文件夹', '要匯入的資料夾'],
  'Collections to import': ['가져올 컬렉션', '要导入的收藏集', '要匯入的收藏集'],
  'Article tags to include': ['가져올 글의 태그', '选择文章标签', '選取文章標籤'],
  'Tags to include': ['가져올 메모의 태그', '选择笔记标签', '選取筆記標籤'],
  'Each folder includes only its direct links. Select subfolders separately.': [
    '선택한 폴더 바로 아래의 링크만 가져옵니다. 하위 폴더는 따로 선택하세요.',
    '只导入直接保存在所选文件夹中的链接。请另选需要的子文件夹。',
    '只匯入直接存放在所選資料夾中的連結。請另行選取所需的子資料夾。',
  ],
  'Each collection includes only its direct links. Select nested collections separately.': [
    '선택한 컬렉션 바로 아래의 링크만 가져옵니다. 하위 컬렉션은 따로 선택하세요.',
    '只导入直接保存在所选收藏集中的链接。请另选需要的子收藏集。',
    '只匯入直接存放在所選收藏集中的連結。請另行選取所需的子收藏集。',
  ],
  'Articles matching any selected tag are included. Importing tags keeps their other tags too.': [
    '선택한 태그가 하나라도 있는 글을 가져옵니다. 태그를 가져오면 해당 글의 다른 태그도 유지됩니다.',
    '文章只需匹配任一所选标签。选择导入标签时，这些文章的其他标签也会保留。',
    '文章只需符合任一所選標籤。選擇匯入標籤時，這些文章的其他標籤也會保留。',
  ],
  'Notes matching any selected tag are included. Importing tags keeps their other tags too.': [
    '선택한 태그가 하나라도 있는 메모를 가져옵니다. 태그를 가져오면 해당 메모의 다른 태그도 유지됩니다.',
    '笔记只需匹配任一所选标签。选择导入标签时，这些笔记的其他标签也会保留。',
    '筆記只需符合任一所選標籤。選擇匯入標籤時，這些筆記的其他標籤也會保留。',
  ],
  'No tags': ['태그 없음', '无标签', '無標籤'],
  'No folder': ['폴더 없음', '无文件夹', '無資料夾'],
  'No collection': ['컬렉션 없음', '无收藏集', '無收藏集'],
  'Select all': ['모두 선택', '全选', '全選'],
  'Search by name': ['이름으로 검색', '按名称搜索', '依名稱搜尋'],
  'Previous page': ['이전 페이지', '上一页', '上一頁'],
  'Next page': ['다음 페이지', '下一页', '下一頁'],
  '{0} of {1} selected': ['{1}개 중 {0}개 선택', '已选 {0} 项，共 {1} 项', '已選 {0} 項，共 {1} 項'],
  'Select all {0} matches': ['검색 결과 {0}개 모두 선택', '全选 {0} 项搜索结果', '全選 {0} 項搜尋結果'],
  'No matching items.': ['일치하는 항목이 없습니다.', '没有匹配的项目。', '沒有符合的項目。'],
  'Import Markdown': ['Markdown 가져오기', '导入 Markdown', '匯入 Markdown'],
  'File names become titles. Notes keep the Markdown text, including properties and internal links. Images and attachments are excluded.':
    [
      '파일 이름을 제목으로 사용하고 속성과 내부 링크를 포함한 Markdown 원문을 메모로 저장합니다. 이미지와 첨부 파일은 제외됩니다.',
      '文件名将用作标题。笔记以文本形式保留 Markdown 内容，包括属性和内部链接。不会导入图片和附件。',
      '檔名會用作標題。筆記以文字形式保留 Markdown 內容，包含屬性和內部連結。不匯入圖片和附件。',
    ],
  'Select up to 1,000 Markdown files totaling no more than 50 MB.': [
    '한 번에 Markdown 파일을 최대 1,000개, 총 50 MB까지 선택하세요.',
    '每次最多选择 1,000 个 Markdown 文件，总大小不得超过 50 MB。',
    '每次最多選取 1,000 個 Markdown 檔案，總大小不得超過 50 MB。',
  ],
  'Choose notes from Obsidian or other apps. Select up to 1,000 UTF-8 .md or .markdown files (50 MB total).':
    [
      'Obsidian 등에서 작성한 메모를 선택하세요. UTF-8 형식의 .md 또는 .markdown 파일을 한 번에 최대 1,000개, 총 50 MB까지 가져올 수 있습니다.',
      '可批量选择 Obsidian 等应用的笔记。每次最多导入 1,000 个 UTF-8 编码的 .md 或 .markdown 文件，总计不超过 50 MB。',
      '可一次選取多份 Obsidian 等應用程式的筆記。每次最多匯入 1,000 個 UTF-8 編碼的 .md 或 .markdown 檔案，合計不超過 50 MB。',
    ],
  'Imported ({0}) · Not selected ({1}) · Skipped ({2})': [
    '{0}개 가져옴 · {1}개 미선택 · {2}개 건너뜀',
    '已导入 {0} 项，未选 {1} 项，跳过 {2} 项',
    '已匯入 {0} 項，未選 {1} 項，略過 {2} 項',
  ],
  'Import up to 25 million characters excluding attachments. Export smaller files and try again.': [
    '첨부 파일을 제외하고 한 번에 최대 2,500만 자까지 가져올 수 있습니다. 여러 파일로 나누어 내보낸 후 다시 시도하세요.',
    '每次最多导入 2,500 万个字符，不含附件。请分成多个文件导出后重试。',
    '每次最多匯入 2,500 萬個字元，不含附件。請分成多個檔案匯出後再試一次。',
  ],
  'Import notes from Evernote': [
    'Evernote에서 메모 가져오기',
    '从 Evernote 导入笔记',
    '從 Evernote 匯入筆記',
  ],
  'Import browser bookmarks': ['브라우저 북마크 가져오기', '导入浏览器书签', '匯入瀏覽器書籤'],
  'Import bookmarks from Raindrop.io': [
    'Raindrop.io에서 북마크 가져오기',
    '从 Raindrop.io 导入书签',
    '從 Raindrop.io 匯入書籤',
  ],
  'Import articles from Pocket': ['Pocket에서 글 가져오기', '从 Pocket 导入文章', '從 Pocket 匯入文章'],
  'New items': ['새 항목', '新增项目', '新增項目'],
  'Existing or deleted': ['기존 또는 삭제된 항목', '已有或已删除', '現有或已刪除'],
  'Duplicates in file': ['파일 내 중복 항목', '文件内重复', '檔案內重複'],
  'Unsupported items': ['가져올 수 없는 항목', '无法导入', '無法匯入'],
  'Notes are saved as plain text with the source URL when available. Attachments and encrypted sections are excluded.':
    [
      '메모는 일반 텍스트로 저장하며 원본 URL이 있으면 끝에 덧붙입니다. 첨부 파일과 암호화된 부분은 제외합니다.',
      '笔记会保存为纯文本，如有来源网址，会附在末尾。附件和加密部分不会导入。',
      '筆記會儲存為純文字，如有來源網址，會附在結尾。附件和加密部分不會匯入。',
    ],
  '{0} attachments and {1} encrypted sections excluded. Keep your original file.': [
    '첨부 파일 {0}개와 암호화된 부분 {1}곳은 가져오지 않습니다. 원본 파일을 보관하세요.',
    '将排除 {0} 个附件和 {1} 处加密内容。请保留原始文件。',
    '將排除 {0} 個附件和 {1} 處加密內容。請保留原始檔案。',
  ],
  'Titles and saved dates are kept. Images and highlights are excluded.': [
    '제목과 저장 날짜를 가져옵니다. 이미지와 하이라이트는 제외됩니다.',
    '会保留标题和保存日期。不会导入图片和高亮内容。',
    '會保留標題和儲存日期。不會匯入圖片和畫記的內容。',
  ],
  'The note and excerpt fields are combined in the card’s note.': [
    '메모(note)와 요약(excerpt)을 카드의 메모에 함께 저장합니다.',
    '笔记（note）和摘要（excerpt）会合并到卡片备注中。',
    '筆記（note）和摘要（excerpt）會合併到卡片備註中。',
  ],
  'Only HTTP and HTTPS links are imported. For links to the same page, the first entry is kept.': [
    'HTTP와 HTTPS 링크만 가져옵니다. 같은 페이지로 연결되는 링크는 첫 번째 항목만 유지합니다.',
    '仅导入 HTTP 和 HTTPS 链接。指向同一页面的链接只保留第一项。',
    '只匯入 HTTP 和 HTTPS 連結。指向同一頁面的連結只保留第一項。',
  ],
  'Skipped {0} items exceeding 2,048 characters for a title or 100,000 for a note.': [
    '제목이 2,048자 또는 메모가 10만 자를 넘는 항목 {0}개는 가져오지 않습니다.',
    '有 {0} 项的标题超过 2,048 个字符或笔记超过 10 万个字符，将跳过这些项目。',
    '有 {0} 項的標題超過 2,048 個字元或筆記超過 10 萬個字元，將略過這些項目。',
  ],
  'Import note tags as my tags': [
    '메모의 태그를 내 태그로 가져오기',
    '将笔记标签导入“我的标签”',
    '將筆記標籤匯入「我的標籤」',
  ],
  'Import article tags as my tags': [
    '글의 태그를 내 태그로 가져오기',
    '将文章标签导入“我的标签”',
    '將文章標籤匯入「我的標籤」',
  ],
  'Import collection names and tags as my tags': [
    '컬렉션 이름과 태그를 내 태그로 가져오기',
    '将收藏集名称和标签导入“我的标签”',
    '將收藏集名稱和標籤匯入「我的標籤」',
  ],
  'Import folder names and tags as my tags': [
    '폴더 이름과 태그를 내 태그로 가져오기',
    '将文件夹名称和标签导入“我的标签”',
    '將資料夾名稱和標籤匯入「我的標籤」',
  ],
  'Tags over 80 characters or beyond 32 per card are omitted ({0}).': [
    '태그는 하나당 80자, 카드당 32개까지 가져옵니다. 한도를 넘는 태그 {0}개는 제외합니다.',
    '每个标签最多 80 个字符，每张卡片最多 32 个标签。将跳过超出限制的 {0} 个标签。',
    '每個標籤最多 80 個字元，每張卡片最多 32 個標籤。將略過超出限制的 {0} 個標籤。',
  ],
  'Sample of new cards': ['추가할 카드 예시', '将新增的卡片示例', '將新增的卡片範例'],
  'Matching tags may make imported cards available to AI.': [
    '가져온 카드의 태그가 공유용 태그와 일치하면 해당 카드가 AI와 공유될 수 있습니다.',
    '如果导入的卡片带有用于共享的标签，这些卡片可能会共享给 AI。',
    '如果匯入的卡片帶有用於分享的標籤，這些卡片可能會分享給 AI。',
  ],
  'There are no new items to import.': [
    '새로 가져올 항목이 없습니다.',
    '没有可导入的新项目。',
    '沒有可匯入的新項目。',
  ],
  'Import {0} items': ['{0}개 가져오기', '导入 {0} 项', '匯入 {0} 項'],
  'Importing… {0} of {1} processed.': [
    '가져오는 중… {1}개 중 {0}개 처리됨',
    '正在导入… 已处理 {0}/{1} 项。',
    '正在匯入… 已處理 {0}/{1} 項。',
  ],
  'No cards were added.': ['추가된 카드가 없습니다.', '没有添加卡片。', '未新增卡片。'],
};
