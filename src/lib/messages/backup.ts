import type { TranslationTable } from './table';

export const backupMessages: TranslationTable = {
  'There are unsaved notes in the web app. Restore and save the drafts or discard them before continuing.': [
    '웹 앱에 저장하지 않은 메모가 있습니다. 초안을 복원하여 저장하거나 삭제한 다음 계속하세요.',
    '网页版中有未保存的笔记。请先恢复并保存草稿或丢弃草稿。',
    '網頁版中有未儲存的筆記。請先復原並儲存草稿，或捨棄草稿。',
  ],
  'Export complete.': ['내보냈습니다.', '导出完成。', '匯出完成。'],
  'Export Markdown (ZIP)': ['Markdown으로 내보내기(ZIP)', '导出 Markdown (ZIP)', '匯出 Markdown (ZIP)'],
  'Unzip to open each note in Obsidian or another editor. Includes standalone notes, card notes, my tags, source links and attached images. Use JSONL to restore your library.':
    [
      '압축을 풀고 Obsidian 등의 편집기에서 메모를 열 수 있습니다. 독립 메모, 카드 메모, 내 태그, 원본 링크와 첨부 이미지가 포함됩니다. 라이브러리 복원에는 JSONL을 사용하세요.',
      '解压后可用 Obsidian 等编辑器打开每条笔记。包含独立笔记、卡片笔记、我的标签、来源链接和附图。请用 JSONL 恢复收藏库。',
      '解壓縮後可用 Obsidian 等編輯器開啟每則筆記。包含獨立筆記、卡片筆記、我的標籤、來源連結和附圖。請用 JSONL 還原收藏庫。',
    ],
  'No notes to export.': ['내보낼 메모가 없습니다.', '没有可导出的笔记。', '沒有可匯出的筆記。'],
  'Markdown download started ({0} notes). Unzip the file before opening it.': [
    'Markdown 다운로드를 시작했습니다(메모 {0}개). 압축을 풀고 열어 주세요.',
    '已开始下载 Markdown（{0} 条笔记）。请解压后打开。',
    '已開始下載 Markdown（{0} 則筆記）。請解壓縮後開啟。',
  ],
  'This private copy is unencrypted. External sites are contacted only when you open a link.': [
    '이 개인 사본은 암호화되지 않습니다. 링크를 열 때만 외부 사이트에 연결합니다.',
    '此私人副本未经加密。仅在打开链接时连接外部网站。',
    '此私人副本未加密。只在開啟連結時連線至外部網站。',
  ],
  'Copy interrupted. Saved {0} cards and {1} articles.': [
    '복사가 중단되었습니다. 카드 {0}개와 기사 본문 {1}개를 저장했습니다.',
    '复制中断。已保存 {0} 张卡片和 {1} 篇文章正文。',
    '複製中斷。已儲存 {0} 張卡片和 {1} 篇文章內文。',
  ],
  'Check available storage and retry. Saved cards are kept. If you close this dialog, copy from the web app again.':
    [
      '저장 공간을 확인한 후 다시 시도하세요. 저장된 카드는 유지됩니다. 이 창을 닫은 경우 웹 앱에서 다시 복사하세요.',
      '请检查可用空间后重试。已保存的卡片不会被覆盖。关闭此窗口后，可从网页版重新复制。',
      '請檢查可用空間後重試。已儲存的卡片不會被覆寫。關閉此視窗後，可從網頁版重新複製。',
    ],
  'Close this tab and return to the extension': [
    '이 탭을 닫고 확장 프로그램으로 돌아가기',
    '关闭此标签页并返回扩展程序',
    '關閉此分頁並返回擴充功能',
  ],
  'This build skips automatic backups. They resume when you return to a supported build.': [
    '이 버전에서는 자동 백업을 만들지 않습니다. 지원되는 버전으로 돌아가면 재개됩니다.',
    '此版本不执行自动备份。返回支持该功能的版本后将恢复自动备份。',
    '此版本不執行自動備份。回到支援的版本後會恢復自動備份。',
  ],
  'Stop automatic backups': ['자동 백업 중지', '停止自动备份', '停止自動備份'],
  'Cannot read this backup. Try another copy.': [
    '이 백업을 읽을 수 없습니다. 다른 백업을 선택하세요.',
    '无法读取此备份。请尝试其他备份。',
    '無法讀取此備份。請嘗試其他備份。',
  ],
  'Transfer from the web app': ['웹 앱에서 가져오기', '从网页版迁移', '從網頁版移轉'],
  'Free up web app storage': ['웹 앱 저장 공간 확보', '释放网页版存储空间', '釋放網頁版儲存空間'],
  'The web app still has a copy. Compare the two libraries before removing the web copy on this PC.': [
    '웹 앱에도 카드가 남아 있습니다. 두 라이브러리를 대조한 뒤 이 PC의 웹 앱에서만 카드를 삭제할 수 있습니다.',
    '网页版中仍有卡片副本。核对两个收藏库后，您可以只删除此电脑网页版中的副本。',
    '網頁版仍保留卡片副本。比對兩邊的收藏庫後，您可以只移除這台電腦上網頁版的副本。',
  ],
  'Close other web app tabs, including sign-in pages for sync. TrueFav will check on this PC that every web app card is in the extension.':
    [
      '동기화 로그인 화면을 포함한 다른 웹 앱 탭을 닫아 주세요. 웹 앱의 모든 카드가 확장 프로그램에도 있는지 이 PC에서 확인합니다.',
      '请关闭网页版的其他标签页，包括同步登录页面。TrueFav 会在此电脑上检查网页版的每张卡片是否都已保存在扩展程序中。',
      '請關閉網頁版的其他分頁，包括同步登入頁面。TrueFav 會在這台電腦上檢查網頁版的每張卡片是否都已儲存在擴充功能中。',
    ],
  'Comparing does not delete anything. Using the regular trash also syncs deletions.': [
    '대조만으로는 아무것도 삭제되지 않습니다. 평소처럼 휴지통으로 옮기면 삭제도 동기화됩니다.',
    '核对不会删除任何内容。按常规方式将卡片移到回收站时，删除操作也会同步。',
    '比對不會刪除任何內容。照平常的方式將卡片移到資源回收筒時，刪除操作也會同步。',
  ],
  Compare: ['대조하기', '核对', '比對'],
  'Comparing cards, including notes, tags, attached images and article text…': [
    '메모, 태그, 첨부 이미지, 글 본문을 포함한 카드를 대조하는 중…',
    '正在核对卡片，包括笔记、标签、附图和文章正文…',
    '正在比對卡片，包括筆記、標籤、附圖和文章正文…',
  ],
  'Matched {0} cards and {1} articles in the extension. About {2} of data will be removed.': [
    '카드 {0}개와 글 본문 {1}건이 확장 프로그램의 내용과 일치합니다. 약 {2}의 데이터가 삭제됩니다.',
    '已确认 {0} 张卡片和 {1} 篇文章正文与扩展程序中的内容一致。将删除约 {2} 的数据。',
    '已確認 {0} 張卡片和 {1} 篇文章正文與擴充功能中的內容相符。將移除約 {2} 的資料。',
  ],
  'Sync will stop in this browser’s web app and the matched cards will be removed there. The extension, cloud, phone, original files and automatic backups are unchanged.':
    [
      '이 브라우저의 웹 앱에서 동기화를 중지하고 내용이 일치하는 카드를 삭제합니다. 확장 프로그램, 클라우드, 스마트폰의 데이터와 원본 파일, 자동 백업은 그대로 유지됩니다.',
      '此浏览器中的网页版将停止同步，并从网页版删除核对一致的卡片。扩展程序、云端和手机上的数据以及原文件和自动备份均保持不变。',
      '這個瀏覽器中的網頁版會停止同步，並從網頁版移除比對相符的卡片。擴充功能、雲端和手機上的資料，以及原始檔案和自動備份都會保留。',
    ],
  'Pins are not compared. Pin records stay in this web app. Check that the extension has the pins you need.':
    [
      '고정 항목은 비교하지 않습니다. 고정 기록은 이 웹 앱에 남습니다. 필요한 항목이 확장 프로그램에도 고정되어 있는지 확인하세요.',
      '不会比对置顶项。置顶记录会保留在此网页版中。请确认所需的项目在扩展程序中也已置顶。',
      '不會比對釘選項目。釘選紀錄會保留在這個網頁版中。請確認擴充功能也已釘選所需的項目。',
    ],
  'This also clears note history and the undo history for AI changes in the web app on this PC. Removal cannot be undone. TrueFav will open the extension by default.':
    [
      '이 PC의 웹 앱에서 메모 변경 기록과 AI 변경 사항을 되돌리기 위한 기록도 삭제됩니다. 이 작업은 되돌릴 수 없습니다. 다음부터는 TrueFav가 기본적으로 확장 프로그램을 엽니다.',
      '此电脑网页版中的笔记历史和用于撤销 AI 更改的历史记录也会清除。此操作无法撤销。今后 TrueFav 将默认打开扩展程序。',
      '這部電腦網頁版中的筆記歷程和用來復原 AI 變更的歷史記錄也會清除。這項操作無法復原。之後 TrueFav 會預設開啟擴充功能。',
    ],
  'Remove from the web app on this PC': [
    '이 PC의 웹 앱에서 삭제',
    '从此电脑的网页版中删除',
    '從這台電腦的網頁版移除',
  ],
  'Cards were removed from the web app on this PC. TrueFav will open the extension by default.': [
    '이 PC의 웹 앱에서 카드를 삭제했습니다. 다음부터는 TrueFav가 기본적으로 확장 프로그램을 엽니다.',
    '已从此电脑的网页版中删除卡片。今后 TrueFav 将默认打开扩展程序。',
    '已從這台電腦的網頁版移除卡片。之後 TrueFav 會預設開啟擴充功能。',
  ],
  'Return to the extension': ['확장 프로그램으로 돌아가기', '返回扩展程序', '返回擴充功能'],
  'Close the other TrueFav web app tabs in this browser and try again.': [
    '이 브라우저에서 다른 TrueFav 웹 앱 탭을 닫고 다시 시도하세요.',
    '请关闭此浏览器中其他打开 TrueFav 网页版的标签页，然后重试。',
    '請關閉這個瀏覽器中其他開啟 TrueFav 網頁版的分頁，再試一次。',
  ],
  'The web app has unsent changes or sync could not be verified. Finish syncing both libraries and try again.':
    [
      '웹 앱에 전송하지 않은 변경 사항이 있거나 동기화 상태를 확인할 수 없습니다. 두 라이브러리의 동기화를 마친 뒤 다시 시도하세요.',
      '网页版有尚未发送的更改，或无法确认同步状态。请等两个收藏库都完成同步后再试。',
      '網頁版有尚未傳送的變更，或無法確認同步狀態。請等兩邊的收藏庫都完成同步後再試一次。',
    ],
  'The web app has links to local files. Removal was stopped to preserve access to those files.': [
    '웹 앱에 이 PC의 파일이 연결되어 있습니다. 해당 파일에 계속 접근할 수 있도록 삭제를 중단했습니다.',
    '网页版关联了此电脑上的文件。为保留对这些文件的访问权限，已停止删除。',
    '網頁版已連結這台電腦上的檔案。為了保留這些檔案的存取權限，已停止移除。',
  ],
  'AI sharing is configured in the web app. Removal is unavailable while it can update shared data or receive requests.':
    [
      '웹 앱에 AI 공유가 설정되어 있습니다. 웹 앱에서 공유 데이터를 업데이트하거나 요청을 받을 수 있는 동안에는 삭제할 수 없습니다.',
      '网页版已设置 AI 共享。只要网页版仍可更新共享数据或接收请求，就无法删除。',
      '網頁版已設定 AI 分享。只要網頁版仍可更新分享資料或接收要求，就無法移除。',
    ],
  'There are cards in the web app’s trash. Restore and transfer any you need. Changes to the trash also sync.':
    [
      '웹 앱의 휴지통에 카드가 있습니다. 필요한 카드를 복원한 뒤 확장 프로그램으로 가져오세요. 휴지통의 변경 사항도 동기화됩니다.',
      '网页版的回收站中还有卡片。请还原需要的卡片并迁移到扩展程序。回收站中的更改也会同步。',
      '網頁版的資源回收筒中還有卡片。請還原需要的卡片並移轉到擴充功能。資源回收筒中的變更也會同步。',
    ],
  'There are no cards to remove from the web app in this browser.': [
    '이 브라우저의 웹 앱에는 삭제할 카드가 없습니다.',
    '此浏览器的网页版中没有可删除的卡片。',
    '這個瀏覽器的網頁版中沒有可移除的卡片。',
  ],
  'The web app changed after comparison. Start a new comparison.': [
    '대조한 후 웹 앱의 내용이 변경되었습니다. 처음부터 다시 대조하세요.',
    '核对后网页版的内容发生了变化。请重新核对。',
    '比對後網頁版的內容有變動。請重新比對。',
  ],
  'Some cards or articles could not be matched in the extension. Check both libraries and finish syncing or transferring.':
    [
      '일부 카드나 글 본문이 확장 프로그램의 내용과 일치하는지 확인할 수 없습니다. 두 라이브러리를 확인한 뒤 동기화하거나 가져오기를 완료하세요.',
      '部分卡片或文章正文无法在扩展程序中找到一致的内容。请检查两个收藏库，完成同步或迁移。',
      '部分卡片或文章正文在擴充功能中找不到相符的內容。請檢查兩邊的收藏庫，完成同步或移轉。',
    ],
  'Could not verify that removal is safe. Keep both tabs open and try again.': [
    '안전하게 삭제할 수 있는지 확인하지 못했습니다. 두 탭을 모두 열어 둔 채 다시 시도하세요.',
    '无法确认是否可以安全删除。请保持两个标签页都打开，然后重试。',
    '無法確認是否能安全移除。請保持兩個分頁都開啟，再試一次。',
  ],
  'Finish any edits or ongoing operations and reload the library before trying again.': [
    '편집이나 진행 중인 작업을 마치고 라이브러리를 다시 불러온 후 시도하세요.',
    '请先完成编辑或正在进行的操作，重新加载收藏库后再试。',
    '請先完成編輯或進行中的操作，重新載入收藏庫後再試。',
  ],
  'Check the web app in the new tab. If it does not open, allow pop-ups and try again.': [
    '새 탭에서 웹 앱을 확인하세요. 탭이 열리지 않으면 팝업을 허용하고 다시 시도하세요.',
    '请在新标签页中查看网页版。如果未能打开，请允许弹出式窗口后重试。',
    '請在新分頁中查看網頁版。如果無法開啟，請允許彈出式視窗後再試。',
  ],
  'Open web app': ['웹 앱 열기', '打开网页版', '開啟網頁版'],
  'Found {0} cards in the web app in this browser.': [
    '이 브라우저의 웹 앱에 카드가 {0}개 있습니다.',
    '此浏览器的网页版中有 {0} 张卡片。',
    '此瀏覽器的網頁版中有 {0} 張卡片。',
  ],
  'No cards found in this browser. Check the profile you used before.': [
    '이 브라우저의 웹 앱에 카드가 없습니다. 이전에 사용한 프로필을 확인하세요.',
    '此浏览器的网页版中没有卡片。请检查之前使用的浏览器个人资料。',
    '此瀏覽器的網頁版中沒有卡片。請檢查先前使用的瀏覽器設定檔。',
  ],
  'Use the same cloud storage': ['같은 클라우드 저장소 사용', '使用同一云存储空间', '使用相同的雲端儲存空間'],
  'The web app is set up for {0}. Only the service name is passed to the extension. Sign in separately.': [
    '웹 앱의 동기화 대상은 {0}입니다. 확장 프로그램에는 서비스 이름만 전달됩니다. 확장 프로그램에서 별도로 로그인하세요.',
    '网页版已设置为与 {0} 同步。只会将服务名称传给扩展程序，需在扩展程序中单独登录。',
    '網頁版已設定為與 {0} 同步。只會將服務名稱傳給擴充功能，需在擴充功能中另外登入。',
  ],
  'Copy cards': ['카드 복사', '复制卡片', '複製卡片'],
  'Copy cards once on this device, including notes, tags, articles and attached images. The originals stay in the web app. Settings and sign-in details are excluded.':
    [
      '메모, 태그, 글 본문, 첨부 이미지를 포함한 카드를 이 기기에서 한 번만 복사합니다. 웹 앱에 원본이 그대로 남습니다. 설정과 로그인 정보는 복사하지 않습니다.',
      '仅在此设备上复制一次卡片，包括笔记、标签、文章正文和附加图片。网页版会保留原卡片。不会复制设置和登录信息。',
      '僅在此裝置上複製一次卡片，包括筆記、標籤、文章正文和附加圖片。網頁版會保留原卡片。不會複製設定和登入資訊。',
    ],
  'Return to the extension tab to review the transfer.': [
    '확장 프로그램 탭으로 돌아가 가져올 내용을 확인하세요.',
    '请返回扩展程序标签页，确认迁移内容。',
    '請返回擴充功能分頁，確認移轉內容。',
  ],
  'Could not finish the transfer. Retry with both tabs open or import a backup.': [
    '가져오기를 완료하지 못했습니다. 두 탭을 모두 열어 둔 채 다시 시도하거나 백업을 가져오세요.',
    '未能完成迁移。请保持两个标签页都打开后重试，或导入备份。',
    '無法完成移轉。請保持兩個分頁開啟後再試，或匯入備份。',
  ],
  'The web app uses {0}. Opening settings does not change the extension’s connection.': [
    '웹 앱의 동기화 대상은 {0}입니다. 설정을 여는 것만으로는 확장 프로그램의 연결이 변경되지 않습니다.',
    '网页版使用 {0} 同步。仅打开设置不会改变扩展程序的连接。',
    '網頁版使用 {0} 同步。僅開啟設定不會變更擴充功能的連線。',
  ],
  'Verified {0} cards and {1} articles.': [
    '카드 {0}개와 글 본문 {1}건을 확인했습니다.',
    '已检查 {0} 张卡片和 {1} 篇文章正文。',
    '已檢查 {0} 張卡片和 {1} 篇文章正文。',
  ],
  'Existing cards are kept. Only missing article text is filled in. Trashed or deleted cards stay deleted.': [
    '기존 카드는 덮어쓰지 않고 누락된 글 본문만 채웁니다. 휴지통에 있거나 삭제된 카드는 복원하지 않습니다.',
    '不会覆盖现有卡片，只补充缺失的文章正文。不会恢复回收站中或已删除的卡片。',
    '不會覆寫現有卡片，只補上缺少的文章正文。不會還原資源回收筒中或已刪除的卡片。',
  ],
  'Imported cards are subject to the extension’s sync and AI sharing settings.': [
    '가져온 카드에도 확장 프로그램의 동기화 및 AI 공유 설정이 적용됩니다.',
    '导入的卡片也会应用扩展程序的同步和 AI 共享设置。',
    '匯入的卡片也會套用擴充功能的同步和 AI 分享設定。',
  ],
  Import: ['가져오기', '导入', '匯入'],
  'Check automatic backups in Settings.': [
    '설정에서 자동 백업을 확인하세요.',
    '请在设置中检查自动备份。',
    '請在設定中檢查自動備份。',
  ],
  'While the library is open, check daily and keep the last three changed JSONL snapshots in this browser. Trash is excluded.':
    [
      '라이브러리가 열려 있을 때 매일 확인하여 변경된 JSONL 백업을 이 브라우저에 최근 3개까지 보관합니다. 휴지통은 제외됩니다.',
      '收藏库打开期间每天检查一次。如有更改，在此浏览器保留最近 3 份 JSONL 备份。不包含回收站。',
      '收藏庫打開期間每天檢查一次。如有更改，在此瀏覽器保留最近 3 份 JSONL 備份。不包含資源回收筒。',
    ],
  'Backups are unencrypted. Older copies can contain deleted cards. Clearing browser data removes local history.':
    [
      '백업은 암호화되지 않으며 이전 사본에 삭제한 카드가 남을 수 있습니다. 브라우저 데이터를 지우면 로컬 백업도 삭제됩니다.',
      '备份未加密，旧备份可能包含已删除的卡片。清除浏览器数据会删除本地备份记录。',
      '備份未加密，舊備份可能包含已刪除的卡片。清除瀏覽器資料會刪除本機備份紀錄。',
    ],
  'Check now': ['지금 확인', '立即检查', '立即檢查'],
  'Backup created': ['백업 생성됨', '已创建备份', '已建立備份'],
  'No new changes to back up.': [
    '백업할 새 변경 사항이 없습니다.',
    '没有需要备份的新更改。',
    '沒有需要備份的新更改。',
  ],
  'Reselect folder': ['폴더 다시 선택', '重新选择文件夹', '重新選擇資料夾'],
  'Also save to a folder': ['폴더에도 저장', '同时保存到文件夹', '同時儲存到資料夾'],
  'Write access denied.': ['쓰기 권한이 거부되었습니다.', '没有写入权限。', '沒有寫入權限。'],
  'Disconnect folder': ['폴더 연결 해제', '断开文件夹连接', '斷開資料夾連接'],
  'Also rotates three files in “{0}”. Disconnecting leaves these files in place.': [
    '‘{0}’에도 파일 3개를 번갈아 덮어씁니다. 연결을 해제해도 파일은 유지됩니다.',
    '同时在「{0}」中轮流覆盖 3 个文件。断开连接后仍会保留文件。',
    '同時在「{0}」中輪流覆蓋 3 個檔案。斷開連接後仍會保留檔案。',
  ],
  'Restore keeps existing cards. To recover from corruption, download a JSONL copy and import it into an empty library.':
    [
      '기존 카드는 유지됩니다. 손상 시 JSONL을 다운로드해 빈 라이브러리로 가져오세요.',
      '恢复时保留已有卡片。数据损坏时，可下载 JSONL 并导入空收藏库。',
      '還原時保留已有卡片。資料損毀時，可下載 JSONL 并匯入空收藏庫。',
    ],
  '{0} cards · {1} articles · {2} MB': [
    '카드 {0}개 · 본문 {1}개 · {2} MB',
    '{0} 张卡片 · {1} 篇文章 · {2} MB',
    '{0} 張卡片 · {1} 篇文章 · {2} MB',
  ],
  'Restored {0} cards and {1} articles.': [
    '카드 {0}개와 본문 {1}개를 복원했습니다.',
    '已恢复 {0} 张卡片和 {1} 篇文章。',
    '已還原 {0} 張卡片和 {1} 篇文章。',
  ],
  'Stop and clear local backup history': [
    '자동 백업 중지 및 로컬 기록 삭제',
    '停止并清除本地备份记录',
    '停止並清除本機備份紀錄',
  ],
  'Clear all automatic backups in this browser? Your library and folder files will remain.': [
    '이 브라우저의 자동 백업을 모두 지울까요? 라이브러리와 폴더의 파일은 유지됩니다.',
    '清除此浏览器的所有自动备份？收藏库和文件夹中的文件会保留。',
    '清除此瀏覽器的所有自動備份？收藏庫和資料夾中的檔案會保留。',
  ],
  'Canceled.': ['취소했습니다.', '已取消。', '已取消。'],
  'Couldn’t process the backup.': ['백업을 처리할 수 없습니다.', '无法处理备份。', '無法處理備份。'],
  'Back up with article text': ['본문 포함 백업', '备份并包含文章正文', '備份並包含文章正文'],
  'Preparing backup…': ['백업을 준비하는 중…', '正在准备备份…', '正在準備備份…'],
  'Preparing {0} export…': ['{0} 내보내기를 준비하는 중…', '正在准备导出 {0}…', '正在準備匯出 {0}…'],
  'Exporting… {0} processed.': [
    '내보내는 중… {0}개 처리됨',
    '正在导出… 已处理 {0} 项。',
    '正在匯出… 已處理 {0} 項。',
  ],
  'Export complete. Cards ({0}) · Articles ({1})': [
    '카드 {0}개와 본문 {1}개를 내보냈습니다.',
    '已导出 {0} 张卡片和 {1} 篇文章正文。',
    '已匯出 {0} 張卡片和 {1} 篇文章正文。',
  ],
  'Could not read the file. Check the format or choose another copy.': [
    '파일을 읽을 수 없습니다. 형식을 확인하거나 다른 사본을 선택하세요.',
    '无法读取文件。请检查格式或选择其他副本。',
    '無法讀取檔案。請檢查格式或選擇其他副本。',
  ],
  'Import stopped. Check the file and available space, then select it again.': [
    '가져오기가 중단되었습니다. 파일과 여유 공간을 확인한 후 같은 파일을 다시 선택하세요.',
    '导入已中断。请检查文件和可用空间，然后重新选择该文件。',
    '匯入已中斷。請檢查檔案和可用空間，然後重新選擇該檔案。',
  ],
  'Export stopped. Check write access and available space, then try again.': [
    '내보내기가 중단되었습니다. 쓰기 권한과 여유 공간을 확인하고 다시 시도하세요.',
    '导出已中断。请检查写入权限和可用空间，然后重试。',
    '匯出已中斷。請檢查寫入權限和可用空間，然後再試一次。',
  ],
  'Library backup': ['라이브러리 백업', '收藏库备份', '收藏庫備份'],
  'Attached images ({0}) · About {1} in JSONL': [
    '첨부 이미지 {0}장 (JSONL에서 약 {1})',
    '附加图片 {0} 张（在 JSONL 中约为 {1}）',
    '附加圖片 {0} 張（在 JSONL 中約為 {1}）',
  ],
  'Create a JSONL file with searchable articles, attached images, notes and tags. Keep it safe as it is unencrypted.':
    [
      '검색용 본문, 첨부 이미지, 메모, 태그가 담긴 JSONL 파일을 만듭니다. 암호화되지 않으니 안전하게 보관하세요.',
      '创建含可搜索的文章正文、附加图片、笔记和标签的 JSONL 文件。未加密，请妥善保管。',
      '建立含可搜尋的文章正文、附加圖片、筆記和標籤的 JSONL 檔案。未加密，請妥善保管。',
    ],
  'External images and videos are links only. Credentials and device preferences are excluded.': [
    '외부 이미지와 동영상은 링크만 저장합니다. 인증 정보와 기기 설정은 제외됩니다.',
    '外部图片和视频仅保存链接。不含登录信息和设备设置。',
    '外部圖片和影片僅儲存連結。不含登入資訊和裝置設定。',
  ],
  ' export': [' 내보내기', ' 导出', ' 匯出'],
  'This library exceeds the ': ['이 라이브러리는 ', '此收藏库超过 ', '此收藏庫超過 '],
  ' import limit. Back up with article text for a restorable JSONL file. Export a read-only copy in ': [
    ' 가져오기 한도를 넘습니다. 복원하려면 본문 포함 JSONL로 백업하세요. 읽기 전용으로 내보낼까요? 형식: ',
    ' 导入上限。建议使用包含正文的 JSONL 备份以便恢复。要导出只读副本吗？格式为 ',
    ' 匯入上限。建議使用包含正文的 JSONL 備份以便還原。要匯出唯讀副本嗎？格式為 ',
  ],
  '?': ['?', '？', '？'],
  ' exported': [' 내보내기 완료', ' 已导出', ' 已匯出'],
  ', ': [', ', '、', '、'],
  ' and ': ['과 ', ' 和 ', ' 和 '],
  ' or ': [' 또는 ', ' 或 ', ' 或 '],
  '{0} includes attachments but omits searchable article bodies. Use JSONL for large image collections.': [
    '{0}에는 첨부 파일이 포함되고 검색용 본문은 제외됩니다. 이미지가 많으면 JSONL을 사용하세요.',
    '{0} 包含附件，但不含可搜索的文章正文。图片较多时请使用 JSONL。',
    '{0} 包含附件，但不含可搜尋的文章正文。圖片較多時請使用 JSONL。',
  ],
  '{0} include attachments but omit searchable article bodies. Use JSONL for large image collections.': [
    '{0}에는 첨부 파일이 포함되고 검색용 본문은 제외됩니다. 이미지가 많으면 JSONL을 사용하세요.',
    '{0} 包含附件，但不含可搜索的文章正文。图片较多时请使用 JSONL。',
    '{0} 包含附件，但不含可搜尋的文章正文。圖片較多時請使用 JSONL。',
  ],
  'Existing cards are preserved. JSONL can restore missing article text. Deleted cards and deleted article text stay deleted.':
    [
      '기존 카드를 유지합니다. JSONL은 누락된 글 본문도 복원할 수 있습니다. 삭제한 카드나 본문은 복원되지 않습니다.',
      '保留已有卡片。JSONL 还可恢复缺失的文章正文。已删除的卡片或正文不会恢复。',
      '保留已有卡片。JSONL 還可還原缺失的文章正文。已刪除的卡片或正文不會還原。',
    ],
  '{0} file to import': ['가져올 {0} 파일', '要导入的 {0} 文件', '要匯入的 {0} 檔案'],
  'Cards ({0}) and articles ({1}). Import missing data without replacing existing items?': [
    '카드 {0}개와 본문 {1}개의 백업입니다. 기존 항목을 유지하면서 가져올까요?',
    '备份包含 {0} 张卡片和 {1} 篇文章正文。是否保留已有内容并导入？',
    '備份包含 {0} 張卡片和 {1} 篇文章正文。是否保留現有內容並匯入？',
  ],
  'Your current sync and AI sharing settings apply to imported data.': [
    '가져온 데이터에도 현재 동기화 및 AI 공유 설정이 적용됩니다.',
    '导入的数据也会应用当前的同步和 AI 共享设置。',
    '匯入的資料也會套用目前的同步和 AI 分享設定。',
  ],
  'Checking file… {0} checked.': [
    '파일 확인 중… {0}개 확인됨',
    '正在检查文件… 已检查 {0} 项。',
    '正在檢查檔案… 已檢查 {0} 項。',
  ],
  'Restoring… {0} of {1} processed.': [
    '복원 중… {1}개 중 {0}개 처리됨',
    '正在恢复… 已处理 {0}/{1} 项。',
    '正在還原… 已處理 {0}/{1} 項。',
  ],
  'Restoring…': ['복원 중…', '恢复中…', '還原中…'],
  'Import canceled.': ['가져오기를 취소했습니다.', '已取消导入。', '已取消匯入。'],
  'Cards added ({0}) · Articles restored ({1}) · Skipped ({2})': [
    '카드 {0}개 추가 · 본문 {1}개 복원 · {2}개 건너뜀',
    '新增 {0} 张卡片 · 恢复 {1} 篇正文 · 跳过 {2} 项',
    '新增 {0} 張卡片 · 還原 {1} 篇正文 · 略過 {2} 項',
  ],
  'For large libraries, use a JSONL backup with article text.': [
    '큰 라이브러리는 본문 포함 JSONL 백업을 사용하세요.',
    '数据量较大时，请使用含正文的 JSONL 备份。',
    '資料量較大時，請使用含正文的 JSONL 備份。',
  ],
  'Imported ({0})': ['{0}개를 가져왔습니다.', '已导入 {0} 项。', '已匯入 {0} 項。'],
  'Imported ({0}) · Skipped ({1})': [
    '{0}개를 가져오고 {1}개를 건너뛰었습니다.',
    '已导入 {0} 项，跳过 {1} 项。',
    '已匯入 {0} 項，略過 {1} 項。',
  ],
  'Damaged or unsupported backup.': [
    '손상되었거나 지원하지 않는 백업입니다.',
    '备份损坏或格式不受支持。',
    '備份損毀或格式不受支持。',
  ],
  'Restore interrupted (added: ': ['복원 중단 (추가: ', '恢复中断（新增：', '還原中斷（新增：'],
  ', articles: ': [', 본문: ', '，正文：', '，正文：'],
  '). Check available storage and try the same file again.': [
    '). 여유 공간을 확인하고 같은 파일로 다시 시도하세요.',
    '）。请检查可用空间并用同一文件重试。',
    '）。請檢查可用空間并用同一檔案再試一次。',
  ],
  'Import up to 25 million characters at a time. Use JSONL for larger backups.': [
    '한 번에 최대 2,500만 자까지 가져올 수 있습니다. 더 큰 백업에는 JSONL을 사용하세요.',
    '每次最多可导入 2500 万字符。更大的备份请用 JSONL。',
    '每次最多可匯入 2500 萬字元。更大的備份請用 JSONL。',
  ],
};
