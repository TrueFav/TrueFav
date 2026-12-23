import type { TranslationTable } from './table';

export const aiSharingMessages: TranslationTable = {
  'This addition falls outside the first 240 characters that AI can search.': [
    '이번에 추가하는 내용은 AI가 검색할 수 있는 첫 240자에 포함되지 않습니다.',
    '本次追加的内容不在 AI 可搜索的前 240 个字符内。',
    '這次附加的內容不在 AI 可搜尋的前 240 個字元內。',
  ],
  'AI can search the first 240 characters of the note.': [
    'AI는 메모의 첫 240자를 검색할 수 있습니다.',
    'AI 可搜索笔记的前 240 个字符。',
    'AI 可搜尋筆記的前 240 個字元。',
  ],
  'After the update, AI can read the full note in the card details.': [
    '업데이트 후 AI는 카드 상세 정보에서 메모 전체를 읽을 수 있습니다.',
    '更新后，AI 可在卡片详情中读取笔记全文。',
    '更新後，AI 可在卡片詳細資料中讀取筆記全文。',
  ],
  'After the update, AI can read up to the first 2,000 characters of the note in the card details.': [
    '업데이트 후 AI는 카드 상세 정보에서 메모의 첫 2,000자까지 읽을 수 있습니다.',
    '更新后，AI 可在卡片详情中读取笔记的前 2,000 个字符。',
    '更新後，AI 可在卡片詳細資料中讀取筆記的前 2,000 個字元。',
  ],
  'AI cannot replace this note because the original exceeds the 240 searchable characters.': [
    '원래 메모가 검색 가능한 240자를 초과해 AI의 교체 요청을 반영할 수 없습니다.',
    '原笔记超过可搜索的 240 个字符，无法应用 AI 的替换请求。',
    '原筆記超過可搜尋的 240 個字元，無法套用 AI 的取代請求。',
  ],
  'Local AI inbox and change history': [
    'PC의 AI 받은 요청 및 변경 기록',
    '本地 AI 收件箱与更改历史',
    '本機 AI 收件匣與變更記錄',
  ],
  'These previews use the shared file settings. AI can only search data also allowed by your local MCP server.':
    [
      '여기에는 공유 파일 설정이 표시됩니다. AI는 로컬 MCP 서버에서도 허용한 정보만 검색할 수 있습니다.',
      '此处按共享文件的设置预览。只有本地 MCP 服务器也允许访问的信息，AI 才能搜索。',
      '此處依分享檔案的設定預覽。只有本機 MCP 伺服器也允許存取的資訊，AI 才能搜尋。',
    ],
  'Connect AI in your own library to search saved cards and save notes from conversations.': [
    '내 라이브러리에서 AI를 연결하면 저장한 카드를 검색하거나 대화를 메모로 남길 수 있습니다.',
    '在自己的资料库中连接 AI，即可搜索已保存的卡片，或将对话保存为笔记。',
    '在自己的資料庫中連接 AI，即可搜尋已儲存的卡片，或將對話儲存為筆記。',
  ],
  'New AI connections are unavailable here.': [
    '이 환경에서는 새 AI 연결을 설정할 수 없습니다.',
    '在当前环境中无法新建 AI 连接。',
    '在目前的環境中無法建立新的 AI 連線。',
  ],
  'What would you like to do with AI?': [
    'AI로 무엇을 하고 싶으세요?',
    '想用 AI 做什么？',
    '想用 AI 做什麼？',
  ],
  'Share selected cards with AI through Google Drive or Dropbox.': [
    'Google Drive 또는 Dropbox를 통해 선택한 카드를 AI와 공유합니다.',
    '通过 Google 云端硬盘或 Dropbox 与 AI 共享所选卡片。',
    '透過 Google 雲端硬碟或 Dropbox 與 AI 分享所選卡片。',
  ],
  'Review and approve the AI’s request in TrueFav to save a note.': [
    'TrueFav에서 AI의 메모 추가 요청을 검토하고 승인하면 메모가 저장됩니다.',
    '在 TrueFav 中确认并批准 AI 的添加请求后，即可保存笔记。',
    '在 TrueFav 中確認並核准 AI 的新增要求後，即可儲存筆記。',
  ],
  'Use a local MCP server': ['이 PC에서만 연동', '使用本机 MCP 服务器', '使用本機 MCP 伺服器'],
  'Your MCP server reads a file on this PC. The connected AI can see what you share.': [
    '이 PC의 MCP 서버가 파일을 읽습니다. 연결된 AI도 공유한 내용을 볼 수 있습니다.',
    'MCP 服务器读取这台电脑上的文件。已连接的 AI 也能看到你共享的内容。',
    'MCP 伺服器會讀取這台電腦上的檔案。已連線的 AI 也能看到你分享的內容。',
  ],
  '{0} AI requests pending. Open AI inbox in AI integration.': [
    '대기 중인 AI 요청이 {0}건 있습니다. AI 연동에서 AI 받은 요청을 열어 보세요.',
    '有 {0} 条 AI 请求待处理。请在 AI 连接中打开 AI 收件箱。',
    '有 {0} 筆 AI 請求待處理。請在 AI 連線中開啟 AI 收件匣。',
  ],
  'All cards are shared. AI can search this card after the shared data updates.': [
    '모든 카드를 공유하고 있습니다. 공유 데이터가 업데이트되면 AI가 이 카드를 검색할 수 있습니다.',
    '已选择共享所有卡片。共享数据更新后，AI 就能搜索到这张卡片。',
    '已選擇分享所有卡片。分享資料更新後，AI 就能搜尋到這張卡片。',
  ],
  'With the tag “{0}”, AI can search this card after the shared data updates.': [
    '‘{0}’ 태그가 있어 공유 데이터가 업데이트되면 AI가 이 카드를 검색할 수 있습니다.',
    '这张卡片带有“{0}”标签。共享数据更新后，AI 就能搜索到它。',
    '這張卡片帶有「{0}」標籤。分享資料更新後，AI 就能搜尋到它。',
  ],
  'Site tags are excluded.': ['사이트 이름 태그는 제외됩니다.', '不含站点名称标签。', '不含網站名稱標籤。'],
  'Note sharing is off. AI cannot search the appended text.': [
    '메모 공유가 꺼져 있어 AI가 추가한 내용을 검색할 수 없습니다.',
    '未开启笔记共享，AI 无法搜索追加的文字。',
    '未開啟筆記分享，AI 無法搜尋附加的文字。',
  ],
  'Note sharing is off. The note is excluded.': [
    '메모 공유가 꺼져 있어 메모는 제외됩니다.',
    '未开启笔记共享，笔记内容不包含在内。',
    '未開啟筆記分享，筆記內容不包含在內。',
  ],
  'Only the first 2,000 characters of a note are shared. AI cannot search this addition.': [
    '메모는 처음 2,000자까지만 공유합니다. AI는 이번에 추가한 내용을 검색할 수 없습니다.',
    '仅共享笔记的前 2,000 个字符。AI 无法搜索本次追加的内容。',
    '僅分享筆記的前 2,000 個字元。AI 無法搜尋這次附加的內容。',
  ],
  'Only the first 2,000 characters of the note are shared.': [
    '메모는 처음 2,000자까지만 공유합니다.',
    '仅共享笔记的前 2,000 个字符。',
    '僅分享筆記的前 2,000 個字元。',
  ],
  'Note sharing is off. AI cannot search this note.': [
    '메모 공유가 꺼져 있어 AI가 이 메모를 검색할 수 없습니다.',
    '未开启笔记共享，AI 无法搜索这条笔记。',
    '未開啟筆記分享，AI 無法搜尋這則筆記。',
  ],
  'File sharing is off. AI cannot search this link.': [
    '파일 공유가 꺼져 있어 AI가 이 링크를 검색할 수 없습니다.',
    '未开启文件共享，AI 无法搜索此链接。',
    '未開啟檔案分享，AI 無法搜尋此連結。',
  ],
  '“{0}” is the site name for this URL. It does not count as a sharing tag. AI cannot search this card.': [
    '‘{0}’은 이 URL의 사이트 이름이므로 공유 태그로 쓸 수 없습니다. AI가 이 카드를 검색할 수 없습니다.',
    '“{0}”是此网址的站点名称，不能用作共享标签。AI 无法搜索这张卡片。',
    '「{0}」是此網址的網站名稱，不能用作分享標籤。AI 無法搜尋這張卡片。',
  ],
  'Without the tag “{0}”, AI cannot search this card.': [
    '‘{0}’ 태그가 없으면 AI가 이 카드를 검색할 수 없습니다.',
    '没有“{0}”标签，AI 就无法搜索这张卡片。',
    '沒有「{0}」標籤，AI 就無法搜尋這張卡片。',
  ],
  'Add the sharing tag “{0}” when applying': [
    '반영할 때 공유 태그 ‘{0}’ 추가',
    '应用时添加共享标签“{0}”',
    '套用時新增分享標籤「{0}」',
  ],
  'The sharing tag “{1}” will be added to {0} selected cards.': [
    '선택한 카드 중 {0}개에 공유 태그 ‘{1}’을 추가합니다.',
    '将为所选卡片中的 {0} 张添加共享标签“{1}”。',
    '將為所選卡片中的 {0} 張新增分享標籤「{1}」。',
  ],
  'Select all displayed requests': ['표시된 요청 모두 선택', '全选当前显示的请求', '全選目前顯示的要求'],
  'Apply selected ({0})': ['선택한 요청 적용({0}건)', '应用所选请求（{0} 项）', '套用所選要求（{0} 項）'],
  'Apply {0} selected requests? Changed requests and duplicates will be skipped.': [
    '선택한 요청 {0}건을 적용할까요? 변경되거나 중복된 요청은 건너뜁니다.',
    '要应用选中的 {0} 项请求吗？将跳过已更改或重复的请求。',
    '要套用選取的 {0} 項要求嗎？將略過已變更或重複的要求。',
  ],
  'Applying requests ({0} / {1})': [
    '요청 적용 중({0} / {1})',
    '正在应用请求（{0} / {1}）',
    '正在套用要求（{0} / {1}）',
  ],
  'Applied {0}. Skipped {1} due to changes, duplicates or conflicts.': [
    '{0}건을 적용했습니다. 변경, 중복 또는 충돌로 {1}건을 건너뛰었습니다.',
    '已应用 {0} 项。因内容已更改、重复或冲突，跳过了 {1} 项。',
    '已套用 {0} 項。因內容已變更、重複或衝突，略過了 {1} 項。',
  ],
  'Stopped. Applied {0}, skipped {1}, unprocessed {2}. Check requests again.': [
    '처리가 중단되었습니다. 적용 {0}건, 건너뜀 {1}건, 미처리 {2}건입니다. 요청을 다시 확인하세요.',
    '操作已中断。已应用 {0} 项，跳过 {1} 项，未处理 {2} 项。请再次检查请求。',
    '操作已中斷。已套用 {0} 項，略過 {1} 項，未處理 {2} 項。請再次檢查要求。',
  ],
  'Your cloud stores URLs, titles, authors, personal tags and excerpts for the selected cards (up to 4 MiB). Article text, attachments and original files are excluded.':
    [
      '선택한 카드의 URL, 제목, 작성자, 내 태그, 발췌문을 내 클라우드에 저장합니다(최대 4 MiB). 기사 본문, 첨부 이미지, 원본 파일은 제외됩니다.',
      '将所选卡片的网址、标题、作者、个人标签和摘录保存到自己的云端（上限 4 MiB）。不发送文章正文、附件和原始文件。',
      '將所選卡片的網址、標題、作者、個人標籤和摘錄儲存至自己的雲端（上限 4 MiB）。不傳送文章內文、附件和原始檔案。',
    ],
  'Last shared {0}': ['마지막 공유 {0}', '上次共享于 {0}', '上次共享於 {0}'],
  'Check the inbox file and its permissions.': [
    '받은 요청 파일과 접근 권한을 확인하세요.',
    '请检查收件箱文件及其访问权限。',
    '請檢查收件匣檔案及其存取權限。',
  ],
  'Applied {0} AI changes.': [
    'AI 변경 사항 {0}건을 반영했습니다.',
    '已应用 {0} 项 AI 更改。',
    '已套用 {0} 項 AI 變更。',
  ],
  'Append to note': ['메모에 덧붙이기', '追加笔记内容', '附加筆記內容'],
  'Replace note (always ask)': ['메모 바꾸기(항상 확인)', '替换笔记（每次询问）', '取代筆記（每次詢問）'],
  'Check the scope, latest card and duplicates.': [
    '공유 범위와 최신 카드, 중복 여부를 확인하세요.',
    '请检查共享范围、卡片最新内容和重复项。',
    '請檢查分享範圍、最新卡片內容和重複項目。',
  ],
  'AI inbox': ['AI 받은 요청', 'AI 收件箱', 'AI 收件匣'],
  'Apply additions and appends without asking': [
    '추가 및 덧붙이기를 확인 없이 반영',
    '自动应用新增和追加的内容',
    '自動套用新增和附加的內容',
  ],
  'Create an inbox': ['새 받은 요청 파일 만들기', '新建收件箱', '建立收件匣'],
  'Choose permissions and create a separate empty .jsonl file. Any app with write access can submit requests.':
    [
      '권한을 선택하고 별도의 빈 .jsonl 파일을 만드세요. 이 파일에 쓸 수 있는 모든 앱이 요청을 보낼 수 있습니다.',
      '请选择权限并单独创建空的 .jsonl 文件。有写入权限的任何应用都可以提交请求。',
      '請選擇權限並另外建立空白的 .jsonl 檔案。有寫入權限的任何應用程式都可提交請求。',
    ],
  'Current note': ['현재 메모', '当前笔记', '目前的筆記'],
  After: ['변경 후', '更改后', '變更後'],
  'Apply request': ['요청 반영', '应用请求', '套用請求'],
  'Replace this note with the displayed text?': [
    '표시된 내용으로 메모를 바꿀까요?',
    '要将笔记替换为显示的内容吗？',
    '要以顯示的內容取代筆記嗎？',
  ],
  'Dismiss request': ['요청 무시', '忽略请求', '略過請求'],
  'Undo {0} AI changes? New cards go to trash. Later edits are kept.': [
    'AI 변경 사항 {0}건을 취소할까요? 새 카드는 휴지통으로 이동하고 이후 편집한 카드는 유지합니다.',
    '撤销 {0} 项 AI 更改？新卡片将移到回收站，之后编辑过的卡片将保留。',
    '復原 {0} 項 AI 變更？新卡片將移到垃圾桶，之後編輯過的卡片將保留。',
  ],
  'Undid {0} changes.': ['변경 사항 {0}건을 취소했습니다.', '已撤销 {0} 项更改。', '已復原 {0} 項變更。'],
  'Recent changes on this device (up to 100)': [
    '이 기기의 최근 변경 사항(최대 100건)',
    '此设备上的最近更改（最多 100 项）',
    '此裝置上的最近變更（最多 100 項）',
  ],
  'Undo all listed changes': ['목록의 변경 사항 모두 취소', '撤销列出的所有更改', '復原列出的所有變更'],
  'Undo change': ['변경 취소', '撤销更改', '復原變更'],
  'First start automatic MCP file updates and select a tag to share.': [
    '먼저 MCP 파일 자동 업데이트를 시작하고 공유할 태그를 선택하세요.',
    '请先启用 MCP 文件自动更新并选择要共享的标签。',
    '請先啟用 MCP 檔案自動更新並選擇要分享的標籤。',
  ],
  'Add the inbox path and permissions to your MCP arguments.': [
    'MCP 실행 인수에 받은 요청 파일 경로와 권한을 추가하세요.',
    '请将收件箱路径和权限添加到 MCP 启动参数中。',
    '請將收件匣路徑和權限加到 MCP 啟動參數中。',
  ],
  'Stop receiving': ['수신 중지', '停止接收', '停止接收'],
  'Restart MCP without --inbox and write permissions. Delete the old inbox if no longer needed.': [
    '--inbox와 쓰기 권한을 제거하고 MCP를 다시 시작하세요. 이전 파일이 불필요하면 삭제하세요.',
    '移除 --inbox 和写入权限后重启 MCP。不再需要的旧收件箱请手动删除。',
    '移除 --inbox 和寫入權限後重新啟動 MCP。不再需要的舊收件匣請手動刪除。',
  ],
  'The unencrypted inbox remains after stopping. Applied cards follow your sync and sharing settings.': [
    '수신을 중지해도 암호화되지 않은 파일은 남습니다. 반영한 카드는 동기화 및 공유 설정을 따릅니다.',
    '停止接收后仍会保留未加密的收件箱。已应用的卡片遵循同步与共享设置。',
    '停止接收後仍會保留未加密的收件匣。已套用的卡片遵循同步與分享設定。',
  ],
  'File cards': ['파일 카드', '文件卡片', '檔案卡片'],
  'AI can see shared links. Local file contents and paths stay private. Also use --files in MCP.': [
    'AI가 공유 링크도 볼 수 있습니다. 기기에 있는 파일의 내용과 경로는 공유하지 않습니다. MCP에서도 --files 옵션을 지정하세요.',
    'AI 也能看到共享链接。本地文件的内容和路径不会共享。请同时在 MCP 中指定 --files。',
    'AI 也能看到分享連結。本機檔案的內容和路徑不會分享。請同時在 MCP 中指定 --files。',
  ],
  'Automatic updates are unavailable here. Manual JSONL backups include private notes, attachments and article text. Without --tag or --site, all posts and regular bookmarks are searchable. --memos includes standalone notes and --files includes file cards. Check the count with --check before connecting.':
    [
      '이 환경에서는 자동 업데이트를 사용할 수 없습니다. 수동 JSONL 백업에는 비공개 메모와 첨부 이미지, 기사 본문도 포함됩니다. --tag 또는 --site로 제한하지 않으면 모든 게시물과 일반 북마크가 검색됩니다. --memos를 지정하면 독립 메모가, --files를 지정하면 파일 카드가 추가됩니다. 연결 전에 --check로 개수를 확인하세요.',
      '当前环境不支持自动更新。手动导出的 JSONL 备份也包含未共享的笔记、附图和文章正文。如果不使用 --tag 或 --site 筛选，所有帖子和普通书签都可搜索。指定 --memos 还会包含独立笔记，指定 --files 还会包含文件卡片。连接前请用 --check 确认卡片数量。',
      '目前環境不支援自動更新。手動匯出的 JSONL 備份也包含未分享的筆記、附圖和文章正文。如果不使用 --tag 或 --site 篩選，所有貼文和一般書籤都可搜尋。指定 --memos 還會包含獨立筆記，指定 --files 還會包含檔案卡片。連線前請用 --check 確認卡片數量。',
    ],
  'MCP updates are paused. The old file may still contain shared data. To restart, stop updates in a supported build and choose a new file.':
    [
      'MCP 업데이트가 일시 중지되었습니다. 이전 파일에 공유한 데이터가 남아 있을 수 있습니다. 다시 시작하려면 지원되는 버전에서 업데이트를 중지하고 새 파일을 선택하세요.',
      'MCP 更新已暂停。旧文件中可能仍有共享数据。若要重新开始，请在支持的版本中停止更新并选择新文件。',
      'MCP 更新已暫停。舊檔案中可能仍有分享的資料。若要重新開始，請在支援的版本中停止更新並選擇新檔案。',
    ],
  'Stopping clears the shared data from this file.': [
    '중지하면 파일의 공유 데이터가 지워집니다.',
    '停止后会清除此文件中的共享数据。',
    '停止後會清除此檔案中的分享資料。',
  ],
  'MCP update failed. Older data may still be shared. Check AI settings.': [
    'MCP 파일을 업데이트하지 못했습니다. 이전 데이터가 계속 공유될 수 있습니다. AI 연동에서 확인하세요.',
    'MCP 文件更新失败。旧数据可能仍在共享，请在「AI 连接」中确认。',
    'MCP 檔案更新失敗。舊資料可能仍在分享中，請到「AI 連線」確認。',
  ],
  'Automatic MCP file updates': ['MCP 파일 자동 업데이트', '自动更新 MCP 文件', '自動更新 MCP 檔案'],
  'Choose a new empty .jsonl file and allow writing.': [
    '비어 있는 새 .jsonl 파일을 선택하고 쓰기를 허용하세요.',
    '请选择新的空白 .jsonl 文件并允许写入。',
    '請選擇新的空白 .jsonl 檔案並允許寫入。',
  ],
  'Could not confirm the first export to “{0}”. Updates are off, but shared data may remain. Disconnect your AI client, check the file and delete it manually if no longer needed.':
    [
      '“{0}” 파일의 첫 내보내기를 확인하지 못했습니다. 자동 업데이트는 중지되었지만 공유 데이터가 남아 있을 수 있습니다. AI 클라이언트 연결을 끊고 파일을 확인한 다음 필요 없으면 직접 삭제하세요.',
      '无法确认首次导出到“{0}”是否成功。自动更新已停止，但文件中可能仍有共享数据。请断开 AI 客户端连接，检查文件，如果不再需要，请手动删除。',
      '無法確認首次匯出至「{0}」是否成功。自動更新已停止，但檔案中可能仍有分享的資料。請中斷 AI 用戶端連線，檢查檔案，若不再需要，請手動刪除。',
    ],
  'I checked the file. Clear settings': [
    '파일 확인 완료, 설정 해제',
    '已检查文件，清除设置',
    '已檢查檔案，清除設定',
  ],
  'Updates on opening the library and when it changes while open. Only cards with this tag are included. URLs, posts, summaries and other tags are saved unencrypted and can be read by the connected AI.':
    [
      '라이브러리를 열 때와 열어 둔 동안 내용이 변경될 때 파일을 업데이트합니다. 지정한 태그가 있는 카드만 포함됩니다. URL, 게시물, 요약, 다른 태그도 암호화 없이 저장되며 연결된 AI가 읽을 수 있습니다.',
      '打开收藏库时，以及收藏库打开期间内容发生变化时，都会更新文件。仅包含带有指定标签的卡片。网址、帖子、摘要和其他标签也会以未加密的形式保存，已连接的 AI 可以读取这些内容。',
      '開啟收藏庫時，以及收藏庫開啟期間內容變更時，都會更新檔案。僅包含有指定標籤的卡片。網址、貼文、摘要和其他標籤也會以未加密的形式儲存，已連線的 AI 可以讀取這些內容。',
    ],
  'Approved attachments': ['공유를 허용한 첨부 이미지', '已允许分享的附图', '已允許分享的附圖'],
  'Choose a new file to start': ['새 파일을 선택해 시작', '选择新文件并开始', '選擇新檔案並開始'],
  '{0} matching cards. Choose a new file separate from your backups.': [
    '해당 카드가 {0}개입니다. 기존 백업과 별도로 새 파일을 선택하세요.',
    '共 {0} 张符合条件的卡片。请选择新文件，避免覆盖现有备份。',
    '共有 {0} 張符合條件的卡片。請選擇新檔案，避免覆寫現有備份。',
  ],
  'Stop automatic updates': ['자동 업데이트 중지', '停止自动更新', '停止自動更新'],
  'Updates stopped and the MCP file was cleared.': [
    '자동 업데이트를 중지하고 MCP 파일의 내용을 지웠습니다.',
    '已停止自动更新并清空 MCP 文件。',
    '已停止自動更新並清空 MCP 檔案。',
  ],
  'Updates stopped. Delete the old file manually if it still exists.': [
    '자동 업데이트를 중지했습니다. 이전 파일이 남아 있으면 직접 삭제하세요.',
    '已停止自动更新。如果旧文件仍然存在，请手动删除。',
    '已停止自動更新。若舊檔案仍存在，請手動刪除。',
  ],
  '{0} · {1} cards · Last updated {2}': [
    '{0} · 카드 {1}개 · 마지막 업데이트 {2}',
    '{0} · {1} 张卡片 · 上次更新 {2}',
    '{0} · {1} 張卡片 · 上次更新 {2}',
  ],
  'Use this file with --follow on the MCP server. Stopping clears the shared data from this file.': [
    'MCP 서버에 이 파일과 --follow 옵션을 지정하세요. 자동 업데이트를 중지하면 이 파일의 공유 데이터가 지워집니다.',
    '请在 MCP 服务器中指定此文件并添加 --follow 选项。停止自动更新会清除此文件中的共享数据。',
    '請在 MCP 伺服器中指定此檔案並加上 --follow 選項。停止自動更新會清除此檔案中的分享資料。',
  ],
  'Sharing setup': ['공유 설정', '分享设置', '分享設定'],
  'Backup canceled to avoid overwriting the MCP file. Choose a different file.': [
    'MCP 파일 덮어쓰기를 방지하기 위해 백업을 취소했습니다. 다른 파일을 선택하세요.',
    '为防止覆盖 MCP 文件，已取消备份。请选择其他文件。',
    '為避免覆寫 MCP 檔案，已取消備份。請選擇其他檔案。',
  ],
  'AI sharing for this card': ['이 카드의 AI 공유', '此卡片的 AI 共享范围', '此卡片的 AI 分享範圍'],
  'Updates paused': ['업데이트 일시 중지', '更新已暂停', '已暫停更新'],
  'Update unconfirmed': ['업데이트 확인 불가', '无法确认更新', '無法確認更新'],
  'Awaiting update': ['업데이트 대기 중', '等待更新', '等待更新'],
  'In scope': ['공유 대상', '在共享范围内', '在分享範圍內'],
  'Standalone note sharing is off.': [
    '독립 메모 공유가 꺼져 있습니다.',
    '独立笔记共享已关闭。',
    '已關閉獨立筆記分享。',
  ],
  'File card sharing is off.': [
    '파일 카드 공유가 꺼져 있습니다.',
    '文件卡片共享已关闭。',
    '已關閉檔案卡片分享。',
  ],
  '“{0}” is a site name, not a sharing tag.': [
    '“{0}”은 사이트 이름이라 공유 태그로 사용할 수 없습니다.',
    '“{0}”是网站名称，不能用作共享标签。',
    '「{0}」是網站名稱，無法用作分享標籤。',
  ],
  'The sharing tag “{0}” is missing.': [
    '공유용 내 태그 “{0}”이 없습니다.',
    '缺少共享标签“{0}”。',
    '缺少分享標籤「{0}」。',
  ],
  'Deleted cards are excluded.': [
    '삭제된 카드는 제외됩니다.',
    '已删除的卡片不在共享范围内。',
    '已刪除的卡片不在分享範圍內。',
  ],
  'Last update for all shared cards: {0}': [
    '전체 공유 카드의 마지막 업데이트: {0}',
    '所有共享卡片的上次更新：{0}',
    '所有分享卡片的上次更新：{0}',
  ],
  'There are changes since the last update.': [
    '마지막 업데이트 이후 변경 사항이 있습니다.',
    '上次更新后有更改。',
    '上次更新後有變更。',
  ],
  'Check for updates in AI integration.': [
    'AI 연동에서 업데이트 상태를 확인하세요.',
    '请在“AI 连接”中查看更新状态。',
    '請在「AI 連線」查看更新狀態。',
  ],
  'Article text is excluded.': ['글 본문은 공유하지 않습니다.', '不共享文章正文。', '不分享文章正文。'],
  'Attached images are excluded.': [
    '첨부 이미지는 공유하지 않습니다.',
    '不共享附加图片。',
    '不分享附加圖片。',
  ],
  'Search covers up to 240 characters each of text and notes. The rest and any article text are available through card details.':
    [
      '본문·요약과 메모는 각각 처음 240자까지 검색할 수 있습니다. 나머지 내용과 글 본문은 카드 상세 정보에서 읽을 수 있습니다.',
      '帖子或摘要和笔记各自的前 240 个字符可供搜索。其余内容及文章正文可通过卡片详情获取。',
      '貼文或摘要與筆記各自的前 240 個字元可供搜尋。其餘內容及文章正文可透過卡片詳細資料取得。',
    ],
  'Only the shared excerpts are shown.': [
    '공유할 부분만 표시합니다.',
    '仅显示将共享的摘录。',
    '僅顯示將分享的摘錄。',
  ],
  'File name': ['파일 이름', '文件名', '檔案名稱'],
  'Post or summary': ['게시물 또는 요약', '帖子或摘要', '貼文或摘要'],
  'Not configured on this device': ['이 기기에서 설정 안 됨', '此设备尚未设置', '此裝置尚未設定'],
  'Main fields from the saved card using current settings. Unsaved edits are excluded. AI connections and previously shared data are not verified here.':
    [
      '현재 설정에 따라 저장된 카드의 주요 항목을 표시합니다. 저장하지 않은 편집 내용은 제외합니다. 여기에서는 AI 연결 상태와 이전에 공유한 내용을 확인할 수 없습니다.',
      '按当前设置显示已保存卡片的主要内容，不含尚未保存的修改。此处无法确认 AI 连接状态或之前共享的内容。',
      '依目前設定顯示已儲存卡片的主要內容，不含尚未儲存的修改。此處無法確認 AI 連線狀態或先前分享的內容。',
    ],
  'Choose what to share in AI integration on this device.': [
    '이 기기의 AI 연동에서 공유 범위를 선택하세요.',
    '在此设备的“AI 连接”中选择共享范围。',
    '在此裝置的「AI 連線」中選擇分享範圍。',
  ],
  'Could not check sharing. Reopen the card.': [
    '공유 범위를 확인할 수 없습니다. 카드를 다시 여세요.',
    '无法确认共享范围。请重新打开卡片。',
    '無法確認分享範圍。請重新開啟卡片。',
  ],
};
