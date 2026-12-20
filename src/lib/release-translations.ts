export const releaseTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'What’s new in {0}': ['{0}의 새로운 기능', '{0} 更新内容', '{0} 更新內容'],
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
