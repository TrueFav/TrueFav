// 引き継ぎ時の更新確認と、引き継ぎ後に拡張版を開けない場合の案内。
export const launcherTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Choose social sites to save from (X is on)': [
    '저장할 SNS 설정(X 켜짐)',
    '设置要保存的社交平台（X 已开启）',
    '設定要儲存的社群平台（X 已開啟）',
  ],
  'Open the web library': ['웹 버전 목록 열기', '打开网页版列表', '開啟網頁版清單'],
  'Saved something in the extension?': [
    '확장 프로그램에서 저장하셨나요?',
    '在扩展程序里保存过内容？',
    '在擴充功能裡儲存過內容嗎？',
  ],
  'Saved something in the web app?': [
    '웹 버전에서 저장하셨나요?',
    '在网页版里保存过内容？',
    '在網頁版裡儲存過內容嗎？',
  ],
  'You can open the original library without copying or syncing.': [
    '복사하거나 동기화하지 않아도 원래 목록을 열 수 있습니다.',
    '直接打开原来的列表即可，无需复制或同步。',
    '直接開啟原來的清單即可，無須複製或同步。',
  ],
  'Saved in this web app.': [
    '이 웹 버전에 저장했습니다.',
    '已保存在当前网页版中。',
    '已儲存在目前的網頁版中。',
  ],
  'Saved in this extension.': [
    '이 확장 프로그램에 저장했습니다.',
    '已保存在当前扩展程序中。',
    '已儲存在目前的擴充功能中。',
  ],
  'Use on other devices': ['다른 기기에서도 사용', '在其他设备上使用', '在其他裝置上使用'],
  'Saved on this device.': ['이 기기에 저장했습니다.', '已保存在这台设备上。', '已儲存在這部裝置上。'],
  'Explore ways to use TrueFav': ['활용 예시 보기', '查看使用示例', '查看使用範例'],
  'Restore a backup or import from another app': [
    '백업 복원 또는 다른 앱에서 가져오기',
    '恢复备份或从其他应用导入',
    '還原備份或從其他應用程式匯入',
  ],
  'Not in the extension library': [
    '확장 프로그램의 목록에 없습니다',
    '扩展程序的列表中没有这张卡片',
    '擴充功能的清單中沒有這張卡片',
  ],
  'Fields that differ': ['다른 항목', '不同的项目', '不同的項目'],
  'Note text': ['메모', '笔记', '筆記'],
  'Images and videos': ['이미지 및 동영상', '图片和视频', '圖片和影片'],
  'Title, post or summary': ['제목·게시물·요약', '标题、帖子或摘要', '標題、貼文或摘要'],
  'Saved or updated time': ['저장·수정 일시', '保存或更新时间', '儲存或更新時間'],
  'Other card details': ['기타 카드 정보', '其他卡片信息', '其他卡片資訊'],
  'Filter by card heading': ['카드 제목으로 필터링', '按卡片标题筛选', '依卡片標題篩選'],
  'Matching cards: {0}': ['일치하는 카드 {0}개', '符合条件的卡片 {0} 张', '符合條件的卡片 {0} 張'],
  'You can still transfer cards. To free up web app storage, reopen the extension library once Chrome has updated TrueFav to 0.19.4 or later.':
    [
      '카드는 그대로 이전할 수 있습니다. 웹 앱 저장 공간을 확보하려면 Chrome에서 TrueFav가 0.19.4 이상으로 업데이트된 후 확장 프로그램의 목록을 다시 열어 주세요.',
      '仍可转移卡片。若要释放网页版存储空间，请等待 Chrome 将 TrueFav 更新到 0.19.4 或更高版本，然后重新打开扩展程序的卡片列表。',
      '仍可轉移卡片。如要釋放網頁版儲存空間，請等 Chrome 將 TrueFav 更新至 0.19.4 以上版本，再重新開啟擴充功能的卡片清單。',
    ],
  'Your web app is out of date. No cards were removed. Update the official web app to 0.19.4 or later, close all web app tabs and try again.':
    [
      '웹 앱 버전이 오래되어 카드를 삭제하지 않았습니다. 공식 웹 앱을 0.19.4 이상으로 업데이트하고 웹 앱 탭을 모두 닫은 후 다시 시도해 주세요.',
      '网页版版本过旧，未删除任何卡片。请将官方网页版更新到 0.19.4 或更高版本，关闭所有网页版标签页后重试。',
      '網頁版的版本過舊，未移除任何卡片。請將官方網頁版更新至 0.19.4 以上版本，關閉所有網頁版分頁後再試一次。',
    ],
  'You can close this tab. The extension and the web app store cards separately.': [
    '이 탭은 닫아도 됩니다. 확장 프로그램과 웹 앱은 카드를 각각 따로 저장합니다.',
    '可以关闭此标签页。扩展程序和网页版分别保存卡片。',
    '可以關閉這個分頁。擴充功能與網頁版會分開儲存卡片。',
  ],
  'The extension could not open. You are in the web app.': [
    '확장 프로그램을 열 수 없어 웹 앱을 표시하고 있습니다.',
    '无法打开扩展程序，目前显示的是网页版。',
    '無法開啟擴充功能，目前顯示的是網頁版。',
  ],
  'After the transfer, the web copy was removed from this browser. The extension has separate storage. Check that TrueFav is enabled in Chrome and try opening it again.':
    [
      '이전에 카드를 옮긴 후 이 브라우저에서 웹 앱의 사본을 삭제했습니다. 확장 프로그램은 별도 공간에 저장합니다. Chrome에서 TrueFav가 사용 설정되어 있는지 확인한 후 다시 열어 주세요.',
      '之前转移卡片后，已从此浏览器移除网页版的副本。扩展程序单独存储卡片。请确认已在 Chrome 中启用 TrueFav，然后尝试重新打开。',
      '之前轉移卡片後，已從這個瀏覽器移除網頁版的副本。擴充功能會另外儲存卡片。請確認 Chrome 已啟用 TrueFav，然後嘗試重新開啟。',
    ],
  'To restore cards here, reconnect to the same cloud account or restore an available backup. Changes since the last sync or backup will be missing.':
    [
      '웹 앱에서 카드를 복원하려면 기존 동기화 계정에 다시 연결하거나 남아 있는 백업을 사용하세요. 마지막 동기화 또는 백업 이후의 변경 사항은 포함되지 않습니다.',
      '若要在网页版恢复卡片，请重新连接之前同步用的云端账号，或从现有备份恢复。上次同步或备份后的更改不会包含在内。',
      '如要在網頁版復原卡片，請重新連接之前同步用的雲端帳號，或從現有備份復原。上次同步或備份之後的變更不會包含在內。',
    ],
  'In AI integration in the web app, note the sharing scope and permissions and review pending requests. Sync or copy again after approving changes.':
    [
      '웹 앱의 ‘AI 연동’에서 공유 범위와 권한을 기록하고 대기 중인 요청을 확인하세요. 변경 사항을 승인했다면 다시 동기화하거나 복사하세요.',
      '在网页版的“AI 连接”中记下共享范围和权限，并查看待处理的请求。批准更改后，请再次同步或复制卡片。',
      '在網頁版的「AI 連線」中記下分享範圍和權限，並查看待處理的請求。核准變更後，請再次同步或複製卡片。',
    ],
  'When ready to switch, choose Disconnect for cloud sharing or Stop automatic updates for a local file in the web app. The old search data may be deleted or cleared.':
    [
      '이전할 준비가 되면 웹 앱에서 클라우드 공유는 ‘연결 해제’를, 로컬 파일 공유는 ‘자동 업데이트 중지’를 선택하세요. 기존 검색 데이터가 삭제되거나 비워질 수 있습니다.',
      '准备切换时，请在网页版中为云端共享选择“断开连接”，或为本地文件选择“停止自动更新”。原有搜索数据可能会被删除或清空。',
      '準備切換時，請在網頁版中為雲端分享選擇「斷開連接」，或為本機檔案選擇「停止自動更新」。原有搜尋資料可能會被刪除或清空。',
    ],
  'In the extension, set the scope and permissions again. For cloud sharing, reconnect the AI with a new code. For local sharing, point the AI to the new export file.':
    [
      '확장 프로그램의 ‘AI 연동’에서 공유 범위와 권한을 다시 설정하세요. 클라우드 공유는 새 코드로 AI를 다시 연결하고, 로컬 공유는 AI가 새로 내보낸 파일을 읽도록 설정하세요.',
      '在扩展程序的“AI 连接”中重新设置共享范围和权限。使用云端共享时，请用新代码重新连接 AI。使用本地共享时，请让 AI 读取新导出的文件。',
      '在擴充功能的「AI 連線」中重新設定分享範圍和權限。使用雲端分享時，請用新代碼重新連接 AI。使用本機分享時，請讓 AI 讀取新匯出的檔案。',
    ],
  'Keep the web app cards until the AI can find a shared card. Then you can free up web app storage.': [
    'AI가 공유된 카드를 검색할 수 있는지 확인할 때까지 웹 앱의 카드를 보관하세요. 확인 후 웹 앱 저장 공간을 확보할 수 있습니다.',
    '请先保留网页版的卡片。确认 AI 能搜到共享的卡片后，即可释放网页版存储空间。',
    '請先保留網頁版的卡片。確認 AI 能搜尋到分享的卡片後，即可釋放網頁版儲存空間。',
  ],
  'Moving AI integration (MCP) to the extension': [
    'AI 연동(MCP)을 확장 프로그램으로 이전하는 방법',
    '如何将 AI 连接（MCP）迁移到扩展程序',
    '如何將 AI 連線（MCP）移轉至擴充功能',
  ],
  'Check sync in the extension': [
    '확장 프로그램에서 동기화 확인',
    '在扩展程序中查看同步状态',
    '在擴充功能中查看同步狀態',
  ],
  'Open backup settings': ['백업 설정 열기', '打开备份设置', '開啟備份設定'],
  'Sync in the extension could not be confirmed': [
    '확장 프로그램의 동기화 완료 여부를 확인할 수 없습니다',
    '无法确认扩展程序是否已完成同步',
    '無法確認擴充功能是否已完成同步',
  ],
  'If the extension holds your only copy, uninstalling it could cost you your cards. Finish syncing or save a JSONL backup elsewhere before removing the web copy.':
    [
      '카드가 확장 프로그램에만 남아 있으면 확장 프로그램 삭제 시 카드를 복구하지 못할 수 있습니다. 웹 앱의 사본을 삭제하기 전에 동기화를 완료하거나 JSONL 백업을 다른 곳에 저장하세요.',
      '如果卡片只保存在扩展程序中，卸载扩展程序后可能无法恢复卡片。移除网页版副本前，请先完成同步或将 JSONL 备份保存到其他位置。',
      '如果卡片只儲存在擴充功能中，解除安裝後可能無法復原卡片。移除網頁版副本前，請先完成同步或將 JSONL 備份儲存到其他位置。',
    ],
  'Review unmatched web app cards ({0})': [
    '일치하지 않는 웹 앱 카드 확인({0}개)',
    '查看未匹配的网页版卡片（{0} 张）',
    '查看未比對成功的網頁版卡片（{0} 張）',
  ],
  'Open AI integration in the extension': [
    '확장 프로그램에서 AI 연동 열기',
    '在扩展程序中打开“AI 连接”',
    '在擴充功能中開啟「AI 連線」',
  ],
  'Sync in the extension changed. Check sync and compare again.': [
    '확장 프로그램의 동기화 상태가 변경되었습니다. 동기화 상태를 확인한 후 다시 대조해 주세요.',
    '扩展程序的同步状态已更改。请检查同步状态后重新核对。',
    '擴充功能的同步狀態已變更。請檢查同步狀態後重新比對。',
  ],
};
