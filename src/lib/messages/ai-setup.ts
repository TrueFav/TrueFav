import type { TranslationTable } from './table';

export const aiSetupMessages: TranslationTable = {
  'Selected details are uploaded when sharing starts. Connected AI apps can retrieve them for every shared card. Notes can contain up to 100,000 characters and articles up to 50,000, potentially including private content.':
    [
      '선택한 상세 정보는 공유를 시작할 때 클라우드에 업로드됩니다. 연결한 AI는 모든 공유 카드에서 상세 정보를 가져올 수 있습니다. 메모는 10만 자, 기사는 5만 자까지이며 비공개 정보가 포함될 수 있습니다.',
      '开始共享时，所选详情会上传至云端。已连接的 AI 可获取所有共享卡片的详情。笔记最多 10 万字符，文章最多 5 万字符，可能包含私人内容。',
      '開始分享時，所選的詳細資料會上傳至雲端。已連接的 AI 可取得所有分享卡片的詳細資料。筆記最多 10 萬字元，文章最多 5 萬字元，可能包含私人內容。',
    ],
  'Upload these details to your cloud and allow connected AI apps to retrieve them?\n{0}': [
    '다음 내용을 클라우드에 업로드하고 연결한 AI에 조회를 허용할까요?\n{0}',
    '要将以下详情上传至云端并允许已连接的 AI 获取吗？\n{0}',
    '要將以下詳細資料上傳至雲端並允許已連接的 AI 取得嗎？\n{0}',
  ],
  'Could not verify the shared data. Narrow the scope or check your selection.': [
    '공유 내용을 확인할 수 없습니다. 범위를 좁히거나 선택한 내용을 확인하세요.',
    '无法验证共享数据。请缩小范围或检查所选内容。',
    '無法驗證分享資料。請縮小範圍或檢查所選內容。',
  ],
  'Your cloud stores URLs, titles, authors, personal tags and excerpts, normally up to 4 MiB. Article text is shared only if selected below. Attachments and original files are excluded.':
    [
      'URL, 제목, 작성자, 내 태그와 발췌문을 클라우드에 기본 4 MiB까지 저장합니다. 기사 본문은 아래에서 선택한 경우만 공유합니다. 첨부 이미지와 원본 파일은 제외합니다.',
      '云端保存网址、标题、作者、个人标签和摘录，默认最多 4 MiB。仅当在下方选中时才共享文章正文。不含附件和原始文件。',
      '雲端會儲存網址、標題、作者、個人標籤和摘錄，預設最多 4 MiB。僅在下方選取時才會分享文章內文。不含附件與原始檔案。',
    ],
  'It has been 90 days since the last update. Disconnect, then connect again.': [
    '마지막 업데이트 후 90일이 지났습니다. 연결을 해제한 후 다시 연결하세요.',
    '距上次更新已过 90 天。请断开连接后重新连接。',
    '距上次更新已過 90 天。請中斷連線後再重新連接。',
  ],
  'Add note is off. AI cannot request new notes. Start sharing anyway?': [
    '메모 추가가 꺼져 있어 AI가 새 메모를 요청할 수 없습니다. 그래도 공유를 시작할까요?',
    '“添加笔记”已关闭，AI 无法请求新建笔记。仍要开始共享吗？',
    '「新增筆記」已關閉，AI 無法要求新增筆記。仍要開始分享嗎？',
  ],
  'Note saved on this device. It is outside the shared scope and excluded from AI search.': [
    '메모를 이 기기에 저장했습니다. 공유 범위 밖이라 AI 검색에 포함되지 않습니다.',
    '笔记已保存到此设备。它不在共享范围内，AI 无法搜索到它。',
    '筆記已儲存至此裝置。它不在分享範圍內，AI 無法搜尋到它。',
  ],
  'Note saved and added to AI search data.': [
    '메모를 저장하고 AI 검색 데이터에 추가했습니다.',
    '笔记已保存并加入 AI 搜索数据。',
    '筆記已儲存並加入 AI 搜尋資料。',
  ],
  'Cloud disconnection pending': [
    '클라우드 연결 해제 대기 중',
    '正在等待断开云端连接',
    '正在等候中斷雲端連線',
  ],
  'Sharing update failed': ['공유 업데이트 실패', '共享更新失败', '分享更新失敗'],
  'Could not verify support for this period. Select 7 days or check the server.': [
    '이 기간을 지원하는지 확인할 수 없습니다. 7일을 선택하거나 서버를 확인하세요.',
    '无法确认服务器是否支持此期限。请选择 7 天或检查服务器。',
    '無法確認伺服器是否支援此期限。請選擇 7 天或檢查伺服器。',
  ],
  'Enable Add note to receive requests. To search the saved notes, also select Note excerpts and standalone notes and include them in the shared scope.':
    [
      '요청을 받으려면 메모 추가를 켜세요. 저장한 메모를 검색하려면 메모 발췌와 단독 메모를 선택하고 공유 범위에도 포함하세요.',
      '启用“添加笔记”即可接收请求。要搜索保存的笔记，还请选择“笔记摘录和独立笔记”并将其纳入共享范围。',
      '啟用「新增筆記」即可接收要求。若要搜尋已儲存的筆記，也請選取「筆記摘錄與獨立筆記」並將其納入分享範圍。',
    ],
  'Search access period': ['검색 가능 기간', '可搜索期限', '可搜尋期限'],
  '{0} days': ['{0}일', '{0} 天', '{0} 天'],
  '3. Connect your AI app': ['3. AI 앱에 연결', '3. 连接 AI 应用', '3. 連接 AI 應用程式'],
  'Saved on this device. Search data is up to date for the shared scope.': [
    '이 기기에 저장했습니다. 공유 범위 내 검색 데이터가 최신 상태입니다.',
    '已保存至此设备。共享范围内的搜索数据已更新。',
    '已儲存至此裝置。分享範圍內的搜尋資料已更新。',
  ],
  'Saved on this device, but sharing failed. Select Update now.': [
    '이 기기에 저장했지만 공유하지 못했습니다. 지금 업데이트를 누르세요.',
    '已保存至此设备，但共享失败。请选择“立即更新”。',
    '已儲存至此裝置，但分享失敗。請選取「立即更新」。',
  ],
  'Share with AI via cloud storage (MCP)': [
    '클라우드로 AI와 공유(MCP)',
    '通过云端与 AI 共享（MCP）',
    '透過雲端與 AI 共享（MCP）',
  ],
  'ChatGPT, Claude, Claude Code and Codex setup': [
    'ChatGPT, Claude, Claude Code, Codex 연결 방법',
    'ChatGPT、Claude、Claude Code 和 Codex 连接指南',
    'ChatGPT、Claude、Claude Code 和 Codex 連線指南',
  ],
  'Use official server': ['공식 서버 사용', '使用官方服务器', '使用官方伺服器'],
  '1. Connect cloud storage': ['1. 클라우드 저장소 연결', '1. 连接云存储', '1. 連線到雲端儲存空間'],
  '2. Choose what to share with AI': [
    '2. AI와 공유할 내용 선택',
    '2. 选择与 AI 共享的内容',
    '2. 選擇與 AI 共享的內容',
  ],
  'This connection is separate from sync. Use only a trusted server. It receives the shared content and cloud credentials.':
    [
      '신뢰할 수 있는 서버 URL을 입력하고 동기화와 별도로 클라우드 액세스를 허용하세요. 서버에 공유 내용과 클라우드 인증 정보가 전달됩니다.',
      '输入可信任的服务器网址，单独授权云端访问。服务器会收到共享内容和云端凭据。',
      '輸入可信任的伺服器網址，單獨授權雲端存取。伺服器會收到共享內容和雲端憑證。',
    ],
  'MCP server URL': ['MCP 서버 URL', 'MCP 服务器网址', 'MCP 伺服器網址'],
  'Choose a provider and authorize access. Paste the code back into this tab within 10 minutes.': [
    '저장할 서비스를 선택하고 연결을 허용하세요. 표시된 코드를 10분 안에 이 탭에 붙여 넣으세요.',
    '选择云存储服务并授权访问。请在 10 分钟内将显示的代码粘贴回此标签页。',
    '選擇雲端儲存服務並授權存取。請在 10 分鐘內將顯示的代碼貼回此分頁。',
  ],
  'Choose a provider and allow access. Copy the code in your browser, tap “Return to TrueFav” and paste it below within 10 minutes. If the app restarts, select the provider again to get a new code.':
    [
      '저장할 서비스를 선택하고 연결을 허용하세요. 브라우저에서 코드를 복사한 후 ‘TrueFav로 돌아가기’를 누르고 10분 안에 아래 입력란에 붙여 넣으세요. 앱이 다시 시작되면 서비스를 다시 선택해 새 코드를 받으세요.',
      '选择云存储服务并授权访问。在浏览器中复制代码，点按“返回 TrueFav”，然后在 10 分钟内将代码粘贴到下方输入框中。如果应用重启，请重新选择服务以获取新代码。',
      '選擇雲端儲存服務並授權存取。在瀏覽器中複製代碼，點一下「返回 TrueFav」，然後在 10 分鐘內將代碼貼到下方輸入欄位。如果應用程式重新啟動，請重新選擇服務以取得新代碼。',
    ],
  'One-time cloud pairing code': ['클라우드 연결용 일회용 코드', '云端一次性配对码', '雲端一次性配對碼'],
  'Cards with a specific personal tag': [
    '지정한 내 태그가 있는 카드',
    '带指定个人标签的卡片',
    '含指定個人標籤的卡片',
  ],
  'All cards': ['모든 카드', '所有卡片', '所有卡片'],
  'All cards, including future saves': [
    '앞으로 저장할 카드를 포함한 모든 카드',
    '所有卡片（含以后保存的卡片）',
    '所有卡片（含日後儲存的卡片）',
  ],
  'Includes untagged cards and future saves. Trash is excluded. Notes and file cards are shared only if selected below.':
    [
      '태그가 없는 카드와 앞으로 저장할 카드도 포함합니다. 휴지통은 제외됩니다. 메모와 파일 카드는 아래에서 선택한 경우에만 공유합니다.',
      '包括无标签的卡片和以后保存的卡片，不含回收站中的卡片。仅在下方勾选后才会共享笔记和文件卡片。',
      '包含未加標籤的卡片和日後儲存的卡片，不含垃圾桶中的卡片。僅在下方勾選後才會分享筆記和檔案卡片。',
    ],
  'Share all {0} eligible cards and future saves, regardless of tags? Connected AI apps can retrieve every shared card. Notes and file cards are included only if selected.':
    [
      '태그와 관계없이 현재 대상 카드 {0}개와 앞으로 저장할 카드를 공유할까요? 연결한 AI는 공유한 카드를 모두 가져올 수 있습니다. 메모와 파일 카드는 선택한 경우에만 포함됩니다.',
      '要共享当前符合条件的全部 {0} 张卡片和以后保存的卡片，不限标签吗？已连接的 AI 可以获取所有共享卡片。笔记和文件卡片仅在勾选后才会包含在内。',
      '要分享目前符合條件的全部 {0} 張卡片和日後儲存的卡片，不限標籤嗎？已連接的 AI 可以取得所有分享的卡片。筆記和檔案卡片僅在勾選後才會包含在內。',
    ],
  'Connected AI apps can search and retrieve every shared card. Retrieved information may remain in their history after you disconnect.':
    [
      '연결한 AI는 공유한 모든 카드를 검색하고 가져올 수 있습니다. 연결을 해제해도 가져간 정보는 AI 서비스 기록에 남을 수 있습니다.',
      '已连接的 AI 可搜索并获取所有共享卡片。断开连接后，已获取的信息仍可能保留在 AI 服务的历史记录中。',
      '已連接的 AI 可搜尋並取得所有分享的卡片。中斷連線後，已取得的資訊仍可能保留在 AI 服務的歷史紀錄中。',
    ],
  'Note excerpts and standalone notes': [
    '메모 발췌문 및 독립 메모',
    '笔记摘录和独立笔记',
    '筆記摘錄和獨立筆記',
  ],
  'File cards including shared links': [
    '공유 링크를 포함한 파일 카드',
    '含共享链接的文件卡片',
    '含共享連結的檔案卡片',
  ],
  Off: ['꺼짐', '关闭', '關閉'],
  '{0} cards to share.': ['공유 대상은 {0}개입니다.', '将共享 {0} 张卡片。', '將共享 {0} 張卡片。'],
  'Start sharing': ['공유 시작', '开始共享', '開始共享'],
  'Updates are checked when the library opens or changes. Search expires {0} days after the last update. Your AI app may need to reconnect sooner.':
    [
      '목록을 열거나 변경할 때 업데이트를 확인합니다. 마지막 업데이트 후 {0}일 동안 검색할 수 있습니다. 그 전에 AI 앱을 다시 연결해야 할 수도 있습니다.',
      '打开列表或更改内容时会检查更新。上次更新后可搜索 {0} 天。AI 应用可能需要提前重新连接。',
      '開啟清單或變更內容時會檢查更新。上次更新後可搜尋 {0} 天。AI 應用程式可能需要提前重新連線。',
    ],
  'Read-only access': ['읽기 전용', '只读访问', '唯讀存取'],
  'Update now to resume sharing.': [
    '공유를 재개하려면 지금 업데이트하세요.',
    '请立即更新以恢复共享。',
    '請立即更新以恢復共享。',
  ],
  'Disconnect all AI apps using this share and remove the cloud search index? Pending changes will remain in cloud storage.':
    [
      '이 공유를 사용하는 모든 AI의 연결을 끊고 클라우드 검색 색인을 삭제할까요? 처리되지 않은 변경 사항은 클라우드에 남습니다.',
      '断开使用此共享的所有 AI 并删除云端搜索索引？待处理的更改将保留在云端。',
      '中斷使用此分享的所有 AI 連線並刪除雲端搜尋索引嗎？待處理的變更會保留在雲端。',
    ],
  'Disconnected. Remove any remaining cloud search data manually.': [
    '연결을 해제했습니다. 클라우드에 남아 있는 검색 데이터를 직접 삭제하세요.',
    '已断开连接。请手动删除云端剩余的搜索数据。',
    '已斷開連線。請手動刪除雲端剩餘的搜尋資料。',
  ],
  'Updates on this device are paused. Previous data may still be shared by the server. Retry disconnecting.':
    [
      '이 기기의 업데이트가 일시 중지되었습니다. 서버에서 이전 데이터가 계속 공유될 수 있습니다. 연결 해제를 다시 시도하세요.',
      '此设备已暂停更新。服务器可能仍在共享旧数据。请重试断开连接。',
      '此裝置已暫停更新。伺服器可能仍在共享舊資料。請重試中斷連線。',
    ],
  'Forget on this device only': [
    '이 기기의 연결 설정만 삭제',
    '仅清除此设备的连接设置',
    '僅清除此裝置的連線設定',
  ],
  'You will lose the option to disconnect here. Have you revoked MCP access and removed shared content in your cloud storage?':
    [
      '여기서 다시 연결을 해제할 수 없게 됩니다. 클라우드에서 MCP 접근 권한을 취소하고 공유 내용을 삭제하셨나요?',
      '此处将无法再次断开连接。您是否已在云端撤销 MCP 访问权限并删除共享内容？',
      '此處將無法再次中斷連線。您是否已在雲端撤銷 MCP 存取權限並刪除共享內容？',
    ],
  'Could not verify the MCP connection. Check the settings and network.': [
    'MCP 연결을 확인할 수 없습니다. 설정과 네트워크를 확인하세요.',
    '无法验证 MCP 连接，请检查设置和网络。',
    '無法驗證 MCP 連線，請檢查設定和網路。',
  ],
  'There isn’t enough space in Dropbox. Check your available storage, free up space, then select Update now.':
    [
      'Dropbox의 여유 공간이 부족합니다. 남은 용량을 확인하고 공간을 확보한 다음 ‘지금 업데이트’를 누르세요.',
      'Dropbox 可用空间不足。请检查剩余容量，腾出空间后选择“立即更新”。',
      'Dropbox 可用空間不足。請檢查剩餘容量，騰出空間後選取「立即更新」。',
    ],
  'Cloud MCP sharing could not update. Older content may still be available. Check AI settings.': [
    '클라우드 MCP 공유를 업데이트할 수 없습니다. 이전 내용이 남아 있을 수 있습니다. AI 연동을 확인하세요.',
    '云端 MCP 共享更新失败，旧内容可能仍可访问。请查看 AI 连接。',
    '雲端 MCP 共享更新失敗，舊內容可能仍可存取。請查看 AI 連線。',
  ],
  'Edit sharing settings': ['공유 설정 변경', '更改共享设置', '變更分享設定'],
  'Apply changes': ['변경 사항 적용', '应用更改', '套用變更'],
  'Share with these settings?': ['이 설정으로 공유할까요?', '按这些设置共享吗？', '要套用這些分享設定嗎？'],
  'Keep your connection and update sharing for all connected AI apps. Review the scope before saving.': [
    '연결을 유지하면서 연결된 모든 AI 앱의 공유 설정을 변경합니다. 저장하기 전에 공유 범위를 확인할 수 있습니다.',
    '保持连接并更新所有已连接 AI 应用的共享设置。保存前可确认共享范围。',
    '維持連線並更新所有已連線 AI 應用程式的分享設定。儲存前可確認分享範圍。',
  ],
  'Sharing settings updated. Your connection is unchanged.': [
    '연결을 유지하고 공유 설정을 변경했습니다.',
    '已更新共享设置，当前连接保持不变。',
    '已更新分享設定，現有連線維持不變。',
  ],
  'Unused AI connection codes will expire. Read-only AI connections stay read-only.': [
    '사용하지 않은 AI 연결 코드는 무효화됩니다. 읽기 전용으로 연결한 AI의 권한은 그대로 유지됩니다.',
    '未使用的 AI 连接码将失效。以只读方式连接的 AI 仍为只读。',
    '未使用的 AI 連線碼將失效。以唯讀方式連線的 AI 仍為唯讀。',
  ],
  'Once updated, these settings apply to all connected AI apps. They may keep information already retrieved.':
    [
      '변경 후 연결된 모든 AI 앱에 적용됩니다. AI 앱이 이전에 가져간 정보는 남아 있을 수 있습니다.',
      '更新后会对所有已连接的 AI 应用生效。AI 应用可能保留之前获取的信息。',
      '更新後會套用到所有已連線的 AI 應用程式。AI 應用程式可能保留先前取得的資訊。',
    ],
  'This server cannot change settings while connected. Your existing settings are unchanged.': [
    '이 서버는 연결 중 설정 변경을 지원하지 않습니다. 기존 설정을 유지합니다.',
    '此服务器不支持在连接期间更改设置。当前设置保持不变。',
    '此伺服器不支援在連線期間變更設定。現有設定維持不變。',
  ],
  'Sharing settings changed elsewhere. Review the current settings and try again.': [
    '다른 곳에서 공유 설정이 변경되었습니다. 최신 설정을 확인하고 다시 시도하세요.',
    '已在其他位置更改共享设置。请确认最新设置后重试。',
    '已在其他位置變更分享設定。請確認最新設定後再試一次。',
  ],
  'Could not verify support for image URLs. Check the server or clear the image URL option.': [
    '이미지 URL 공유 지원 여부를 확인할 수 없습니다. 서버를 확인하거나 이미지 URL 선택을 해제하세요.',
    '无法确认服务器是否支持图片 URL 共享。请检查服务器或取消勾选图片 URL。',
    '無法確認伺服器是否支援圖片 URL 分享。請檢查伺服器或取消勾選圖片 URL。',
  ],
  'The new settings were saved on this device. Select Update now to retry. Previous content may still be shared.':
    [
      '새 설정을 이 기기에 저장했습니다. ‘지금 업데이트’를 눌러 다시 시도하세요. 이전 내용이 계속 공유될 수 있습니다.',
      '新设置已保存在此设备。请点击“立即更新”重试。之前的内容可能仍在共享。',
      '新設定已儲存在此裝置。請選取「立即更新」再試一次。先前的內容可能仍在分享。',
    ],
  'Enter an HTTPS server URL without a path.': [
    '경로 없는 HTTPS 서버 URL을 입력하세요.',
    '请输入不含路径的 HTTPS 服务器网址。',
    '請輸入不含路徑的 HTTPS 伺服器網址。',
  ],
  'The official TrueFav server reads shared content temporarily to handle AI searches and change requests. It does not store your cards or notes. Shared files stay in your cloud. The server keeps credentials, expiry dates and file verification data for the connection.':
    [
      'TrueFav 공식 서버는 공유 내용을 일시적으로 읽어 AI 검색과 변경 요청을 처리합니다. 카드나 메모 내용은 공식 서버에 저장하지 않습니다. 공유 파일은 사용자 클라우드에 저장되며 서버는 연결에 필요한 인증 정보, 만료일, 파일 검증 정보 등을 보관합니다.',
      'TrueFav 官方服务器会临时读取共享内容，处理 AI 搜索和更改请求。卡片和笔记内容不会保存在官方服务器上。共享文件保存在您的云端，服务器保留连接所需的凭据、有效期和文件校验信息等。',
      'TrueFav 官方伺服器會暫時讀取分享內容，處理 AI 搜尋及變更請求。卡片和筆記內容不會儲存在官方伺服器上。分享檔案儲存在您的雲端，伺服器會保留連線所需的憑證、有效期限和檔案驗證資訊等。',
    ],
};
