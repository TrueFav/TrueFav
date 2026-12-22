export const assistanceTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Check without restoring': ['복원 없이 검사', '仅检查，不恢复', '只檢查，不還原'],
  'Check a backup (JSONL or offline HTML)': [
    '백업 검사(JSONL 또는 오프라인 HTML)',
    '检查备份（JSONL 或离线 HTML）',
    '檢查備份（JSONL 或離線 HTML）',
  ],
  'Check the whole file for damage. Cards and settings stay unchanged.': [
    '파일 전체의 손상을 검사합니다. 카드와 설정은 변경하지 않습니다.',
    '检查整个文件是否损坏。卡片和设置将保持不变。',
    '檢查整個檔案是否損毀。卡片與設定會維持原狀。',
  ],
  'Check passed. {0} cards and {1} articles. Nothing was restored.': [
    '검사 통과. 카드 {0}개, 기사 본문 {1}개. 복원한 항목은 없습니다.',
    '检查通过。{0} 张卡片，{1} 篇文章正文。未执行恢复。',
    '檢查通過。{0} 張卡片，{1} 篇文章內文。未執行還原。',
  ],
  'Could not verify this file. Keep the original and check another backup.': [
    '파일을 확인할 수 없습니다. 원본을 보관하고 다른 백업을 검사하세요.',
    '无法验证此文件。请保留原文件并检查其他备份。',
    '無法驗證這個檔案。請保留原檔並檢查其他備份。',
  ],
  'If AI cannot find this card': [
    'AI가 이 카드를 찾지 못할 때',
    'AI 找不到这张卡片时',
    'AI 找不到這張卡片時',
  ],
  'To share, add “{0}” as a personal tag, save the card and update AI integration.': [
    '공유하려면 내 태그에 “{0}”을 추가하고 카드를 저장한 후 AI 연동을 업데이트하세요.',
    '如需共享，请添加个人标签“{0}”，保存卡片后在 AI 集成中更新。',
    '如需分享，請加入個人標籤「{0}」，儲存卡片後在 AI 整合中更新。',
  ],
  'Use the same personal tag on the card and in sharing settings. Choose a tag other than the site name.': [
    '사이트 이름이 아닌 같은 내 태그를 카드와 공유 설정에 지정하세요.',
    '请在卡片和共享设置中使用同一个个人标签，避开网站名。',
    '請在卡片與分享設定中使用同一個個人標籤，避開網站名稱。',
  ],
  'Review the fields and cards selected in AI integration. Changes also apply to other matching cards.': [
    'AI 연동의 공유 항목과 카드를 확인하세요. 변경 사항은 조건이 같은 다른 카드에도 적용됩니다.',
    '请在 AI 集成中查看所选字段和卡片。更改也会应用于其他匹配的卡片。',
    '請在 AI 整合中查看所選欄位和卡片。變更也會套用到其他符合條件的卡片。',
  ],
  'In AI integration, check cloud sharing and select Update now. Search again after the update.': [
    'AI 연동에서 클라우드 공유를 확인하고 지금 업데이트를 누르세요. 완료 후 다시 검색하세요.',
    '请在 AI 集成中检查云端共享并选择“立即更新”。完成后再搜索。',
    '請在 AI 整合中檢查雲端分享並選取「立即更新」。完成後再搜尋。',
  ],
  'Update the shared file on your computer and check that AI is using the same file.': [
    'PC의 공유 파일을 업데이트하고 AI가 같은 파일을 사용하는지 확인하세요.',
    '请更新电脑上的共享文件，并确认 AI 使用同一文件。',
    '請更新電腦上的分享檔案，並確認 AI 使用同一個檔案。',
  ],
  'Try the title or a personal tag. If the card is missing, check the TrueFav connection in your AI app.': [
    '제목이나 내 태그로 검색하세요. 찾을 수 없다면 AI 앱에서 TrueFav 연결을 확인하세요.',
    '请尝试搜索标题或个人标签。仍找不到时，请在 AI 应用中检查 TrueFav 连接。',
    '請嘗試搜尋標題或個人標籤。仍找不到時，請在 AI 應用程式中檢查 TrueFav 連線。',
  ],
  'Import from Google Keep and check a backup without restoring it.': [
    'Google Keep에서 가져오고 백업을 복원 없이 검사할 수 있습니다.',
    '支持从 Google Keep 导入，也可只检查备份而不恢复。',
    '支援從 Google Keep 匯入，也可以只檢查備份而不還原。',
  ],
  'If sync progress stalls, open Storage & sync to see what to do next.': [
    '동기화 진행 상황에 변화가 없으면 저장 위치 및 동기화에서 상태와 조치 방법을 확인하세요.',
    '同步进度长时间没有变化时，可在“存储与同步”中查看状态和后续操作。',
    '同步進度長時間沒有變化時，可在「儲存與同步」查看狀態與後續操作。',
  ],
  'The phixiv plugin is optional. Covers in Advanced and viewing links for new AI connections start off independently. Existing settings are kept.':
    [
      'phixiv는 선택 사항인 플러그인입니다. 고급 설정의 표지와 새 AI 연동의 감상용 링크 공유는 기본적으로 꺼져 있습니다. 기존 설정은 유지됩니다.',
      'phixiv 是可选插件。高级设置中的封面和新 AI 连接的查看链接分别默认关闭。保留现有设置。',
      'phixiv 是選用外掛程式。進階設定中的封面和新 AI 連線的瀏覽連結分別預設關閉。保留現有設定。',
    ],
  'On a phone, search, edit tags or add a URL from the bottom of the screen.': [
    '휴대폰 화면 하단에서 검색, 태그 편집, URL 추가를 할 수 있습니다.',
    '在手机上，可从屏幕底部搜索、编辑标签或添加网址。',
    '在手機上，可從畫面底部搜尋、編輯標籤或新增網址。',
  ],
  'Save named filters in the sidebar. Quick search can suggest matches for some alternate readings and minor typos.':
    [
      '사이드바에 자주 쓰는 필터를 이름과 함께 저장하세요. 빠른 검색에서 일부 다른 표기와 가벼운 오타도 인식합니다.',
      '可在侧边栏为常用筛选条件命名并保存。快速搜索还能识别部分读音和轻微拼写错误。',
      '可在側邊欄為常用篩選條件命名並儲存。快速搜尋也能識別部分讀音和輕微拼字錯誤。',
    ],
};
