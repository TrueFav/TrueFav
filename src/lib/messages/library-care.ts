import type { TranslationTable } from './table';
export const libraryCareMessages = {
  'Pin selection': ['선택 항목 고정', '置顶所选卡片', '置頂所選卡片'],
  'Unpin selection': ['선택 항목 고정 해제', '取消置顶所选卡片', '取消置頂所選卡片'],
  'Pinned {0} cards': ['카드 {0}개를 고정했습니다', '已置顶 {0} 张卡片', '已置頂 {0} 張卡片'],
  'Unpinned {0} cards': [
    '카드 {0}개의 고정을 해제했습니다',
    '已取消置顶 {0} 张卡片',
    '已取消置頂 {0} 張卡片',
  ],
  'The selection changed. Select the cards again.': [
    '목록이 변경되었습니다. 카드를 다시 선택하세요.',
    '列表已更改，请重新选择卡片。',
    '清單已變更，請重新選取卡片。',
  ],
  'Link a card': ['카드 연결', '关联卡片', '連結卡片'],
  'Find cards by title, site, tag or author': [
    '제목, 사이트, 태그, 작성자로 카드 검색',
    '按标题、网站、标签或作者搜索卡片',
    '依標題、網站、標籤或作者搜尋卡片',
  ],
  'No other cards found.': ['연결할 다른 카드가 없습니다.', '没有找到其他卡片。', '找不到其他卡片。'],
  'Undo save': ['저장 취소', '撤销保存', '復原儲存'],
  'Moved to Trash. You can restore this card there.': [
    '휴지통으로 이동했습니다. 휴지통에서 복원할 수 있습니다.',
    '已移到回收站，可从那里恢复此卡片。',
    '已移到垃圾桶，可從那裡還原此卡片。',
  ],
  'This card changed or is no longer available. Nothing was moved.': [
    '카드가 변경되었거나 더 이상 사용할 수 없어 이동하지 않았습니다.',
    '卡片已更改或不可用，未移动。',
    '卡片已變更或無法使用，未移動。',
  ],
  'Move to another device': ['다른 기기로 이전', '换机与数据迁移', '換機與資料移轉'],
  'Where data goes': ['통신 대상 및 전송 정보', '数据去向与传输内容', '資料去向與傳送內容'],
  'Each device has its own library. Choose how to bring your cards across.': [
    '기기마다 별도의 보관함이 있습니다. 카드를 옮길 방법을 선택하세요.',
    '每台设备都有独立的资料库。请选择迁移方式。',
    '每部裝置都有獨立的資料庫。請選擇移轉方式。',
  ],
  'Keep both devices in sync': ['두 기기를 계속 동기화', '在两台设备间持续同步', '讓兩部裝置持續同步'],
  'Finish syncing on the original device. Check which Google Drive or Dropbox account you used.': [
    '기존 기기에서 동기화를 마치고 연결한 Google Drive 또는 Dropbox 계정을 확인하세요.',
    '在原设备上完成同步，确认连接的 Google Drive 或 Dropbox 账号。',
    '在原裝置上完成同步，確認連接的 Google Drive 或 Dropbox 帳號。',
  ],
  'On the new device, choose the same account and profile. Edits and deletions will sync too.': [
    '새 기기에서 같은 계정과 프로필을 선택하세요. 편집과 삭제도 동기화됩니다.',
    '在新设备上选择相同账号和个人资料。编辑和删除也会同步。',
    '在新裝置上選擇相同帳號和設定檔。編輯與刪除也會同步。',
  ],
  'Transfer once using a backup': ['백업으로 한 번만 이전', '通过备份一次性迁移', '透過備份移轉一次'],
  'Export a fresh backup on the original device and transfer it securely to the new device.': [
    '기존 기기에서 최신 백업을 내보내고 새 기기로 안전하게 옮기세요.',
    '在原设备导出最新备份并安全地传到新设备。',
    '在原裝置匯出最新備份，再安全地傳到新裝置。',
  ],
  'Select the file on the new device and review it before importing. Encrypted backups need the password.': [
    '새 기기에서 파일을 선택해 내용을 확인하고 가져오세요. 암호화된 백업에는 비밀번호가 필요합니다.',
    '在新设备选择文件，确认内容后导入。加密备份需要密码。',
    '在新裝置選取檔案，確認內容後匯入。加密備份需要密碼。',
  ],
  'Before erasing the original device': ['기존 기기를 지우기 전에', '清除原设备前', '清除原裝置前'],
  'Check the card count, recent notes and images on the new device. Deleting synced cards also removes them from other devices.':
    [
      '새 기기에서 카드 수와 최근 메모 및 이미지를 확인하세요. 동기화한 카드를 삭제하면 다른 기기에서도 사라집니다.',
      '在新设备核对卡片数、近期笔记和图片。删除已同步的卡片也会从其他设备删除。',
      '在新裝置核對卡片數、近期筆記和圖片。刪除已同步的卡片也會從其他裝置移除。',
    ],
  'On this device: {0} cards, excluding Trash': [
    '이 기기의 카드 {0}개(휴지통 제외)',
    '此设备有 {0} 张卡片（不含回收站）',
    '此裝置上有 {0} 張卡片（不含垃圾桶）',
  ],
  'What stays on this device': ['이 기기에만 남는 정보', '仅保留在此设备上的内容', '僅保留在此裝置上的內容'],
  'Library searches run locally. Drafts and offline copies do not sync. Save drafts before switching devices.':
    [
      '보관함 검색은 기기에서 처리됩니다. 임시 저장본과 오프라인 사본은 동기화되지 않습니다. 이전 전에 임시 저장본을 저장하세요.',
      '资料库搜索在本机进行。草稿和离线副本不会同步。换机前请保存草稿。',
      '資料庫搜尋在本機進行。草稿和離線副本不會同步。換機前請儲存草稿。',
    ],
  'Loading images and site information': [
    '이미지 및 사이트 정보 불러오기',
    '加载图片和网站信息',
    '載入圖片與網站資訊',
  ],
  'When loading an image or page details, its host receives the requested URL and your IP address. Displaying a card can trigger this.':
    [
      '이미지나 페이지 정보를 불러올 때 해당 서버에 요청 URL과 IP 주소가 전달됩니다. 카드를 표시할 때도 연결될 수 있습니다.',
      '加载图片或页面信息时，提供方会收到请求的网址和 IP 地址。显示卡片时也可能发起连接。',
      '載入圖片或頁面資訊時，提供者會收到請求的網址與 IP 位址。顯示卡片時也可能連線。',
    ],
  'Sync sends cards and notes directly to the cloud account you connect. AI sharing requires a separate setup.':
    [
      '동기화하면 카드와 메모가 연결한 클라우드 계정으로 직접 전송됩니다. AI 공유는 별도 설정입니다.',
      '同步会将卡片和笔记直接发送至已连接的云账号。AI 共享需另行设置。',
      '同步會將卡片和筆記直接傳送至已連接的雲端帳號。AI 分享需另行設定。',
    ],
  'Selected information is stored in your cloud and processed briefly by the official MCP server. The server retains connection details. Your AI service may keep results in chat history.':
    [
      '선택한 정보는 내 클라우드에 저장되며 공식 MCP 서버에서 일시 처리합니다. 서버에는 연결 정보가 저장되고 AI의 대화 기록에 결과가 남을 수 있습니다.',
      '选定的信息存入个人云端，由官方 MCP 服务器临时处理。服务器会保留连接信息。AI 获取的内容可能留在聊天记录中。',
      '選定的資訊存入個人雲端，由官方 MCP 伺服器暫時處理。伺服器會保留連線資訊。AI 取得的內容可能留在對話紀錄中。',
    ],
  'Browser web searches': ['브라우저 웹 검색', '浏览器网页搜索', '瀏覽器網頁搜尋'],
  'Running a web search from quick search sends the query to your browser’s default search engine.': [
    '빠른 검색에서 웹 검색을 실행하면 브라우저의 기본 검색 엔진에 검색어가 전달됩니다.',
    '在快速搜索中执行网页搜索时，搜索词会发送到浏览器默认搜索引擎。',
    '在快速搜尋中執行網頁搜尋時，搜尋詞會傳送至瀏覽器的預設搜尋引擎。',
  ],
  'Pin selected cards together, link to any saved card from a note, and keep a copy for offline reading. You can undo a new save from the confirmation message.':
    [
      '선택한 카드를 한 번에 고정하고 메모에서 저장한 카드에 링크하거나 오프라인 사본을 보관하세요. 저장 직후 알림에서 새 카드 저장을 취소할 수 있습니다.',
      '可批量置顶卡片、在笔记中链接任意已保存的卡片，并保留离线副本。刚保存的新卡片可在提示中撤销。',
      '可批次置頂卡片、在筆記中連結任意已儲存的卡片，並保留離線副本。剛儲存的新卡片可在提示中復原。',
    ],
} as const satisfies TranslationTable;
