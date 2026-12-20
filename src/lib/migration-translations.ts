export const migrationTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Restore directly from TrueFav offline HTML or JSONL. Missing articles can be restored without overwriting existing cards or bringing back deleted cards or text.':
    [
      'TrueFav 오프라인 열람용 HTML이나 JSONL에서 바로 복원할 수 있습니다. 기존 카드를 덮어쓰지 않고 누락된 글 본문을 채웁니다. 삭제한 카드나 본문은 복원되지 않습니다.',
      '可直接从 TrueFav 离线阅读 HTML 或 JSONL 恢复数据。缺失的文章正文会补齐，已有卡片不会被覆盖，已删除的卡片或正文也不会恢复。',
      '可直接從 TrueFav 離線閱讀用 HTML 或 JSONL 還原資料。缺少的文章正文會補齊，現有卡片不會被覆寫，已刪除的卡片或正文也不會還原。',
    ],
  'Choose an Evernote ENEX file or a browser bookmarks HTML file to preview new items and exclusions before importing.':
    [
      'Evernote의 ENEX 파일이나 브라우저에서 내보낸 북마크 HTML 파일을 선택하면 가져오기 전에 추가할 항목 수와 제외할 내용을 확인할 수 있습니다.',
      '选择 Evernote 的 ENEX 文件或浏览器导出的书签 HTML 文件，即可在导入前查看将新增的项目数和要排除的内容。',
      '選擇 Evernote 的 ENEX 檔案或瀏覽器匯出的書籤 HTML 檔案，即可在匯入前查看將新增的項目數和要排除的內容。',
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
  'Only HTTP and HTTPS links are imported. For repeated URLs, the first entry is kept.': [
    'HTTP와 HTTPS 링크만 가져옵니다. 같은 URL이 여러 번 나오면 첫 번째 항목만 유지합니다.',
    '仅导入 HTTP 和 HTTPS 链接。网址重复时，只保留第一项。',
    '只匯入 HTTP 和 HTTPS 連結。網址重複時，只保留第一項。',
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
