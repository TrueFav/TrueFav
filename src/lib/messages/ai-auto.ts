import type { TranslationTable } from './table';

export const aiAutoMessages: TranslationTable = {
  'The connection to MCP timed out before sending. Try again on a different network.': [
    '전송 전에 MCP 연결 시간이 초과됐습니다. 다른 네트워크에서 다시 시도하세요.',
    '发送前连接 MCP 超时。请切换网络后重试。',
    '傳送前連線至 MCP 逾時。請切換網路後再試一次。',
  ],
  'MCP timed out. Try again on a stable connection.': [
    'MCP 응답 시간이 초과됐습니다. 연결이 안정되면 다시 시도하세요.',
    '等待 MCP 响应超时。请在网络稳定后重试。',
    '等候 MCP 回應逾時。請在網路穩定後重試。',
  ],
  'No response from MCP. Check the network and server address.': [
    'MCP 응답을 받지 못했습니다. 네트워크와 서버 주소를 확인하세요.',
    '未收到 MCP 响应。请检查网络和服务器地址。',
    '未收到 MCP 回應。請檢查網路與伺服器位址。',
  ],
  'The device could not start the MCP request. Check the app version.': [
    '기기에서 MCP 요청을 시작할 수 없습니다. 앱 버전을 확인하세요.',
    '设备无法发起 MCP 请求。请检查应用版本。',
    '裝置無法發出 MCP 要求。請檢查應用程式版本。',
  ],
  'Could not read the MCP response. Check the result of the operation.': [
    'MCP 응답을 읽지 못했습니다. 처리 결과를 확인하세요.',
    '无法读取 MCP 响应。请确认操作结果。',
    '無法讀取 MCP 回應。請確認操作結果。',
  ],
  'Device storage is full. Free up space and try again.': [
    '기기 저장 공간이 부족합니다. 공간을 확보한 후 다시 시도하세요.',
    '设备存储空间不足。请腾出空间后重试。',
    '裝置儲存空間不足。請清出空間後重試。',
  ],
  'MCP could not authenticate this connection (HTTP 401). Check the AI connection.': [
    'MCP에서 연결을 인증하지 못했습니다(HTTP 401). AI 연결 상태를 확인하세요.',
    'MCP 无法验证此连接（HTTP 401）。请检查 AI 连接状态。',
    'MCP 無法驗證此連線（HTTP 401）。請檢查 AI 連線狀態。',
  ],
  'MCP denied access (HTTP 403). Check the app and server address.': [
    'MCP에서 접근을 거부했습니다(HTTP 403). 앱과 서버 주소를 확인하세요.',
    'MCP 拒绝访问（HTTP 403）。请检查应用和服务器地址。',
    'MCP 拒絕存取（HTTP 403）。請檢查應用程式與伺服器位址。',
  ],
  'MCP sharing conflict (HTTP 409). Check the latest state before retrying.': [
    'MCP 공유 상태가 일치하지 않습니다(HTTP 409). 최신 상태를 확인한 후 다시 시도하세요.',
    'MCP 共享状态不一致（HTTP 409）。请确认最新状态后重试。',
    'MCP 分享狀態不一致（HTTP 409）。請確認最新狀態後重試。',
  ],
  'MCP rate limit reached (HTTP 429). Wait before trying again.': [
    'MCP 요청 한도에 도달했습니다(HTTP 429). 잠시 후 다시 시도하세요.',
    '已达到 MCP 请求频率上限（HTTP 429）。请稍后重试。',
    '已達 MCP 要求頻率上限（HTTP 429）。請稍後重試。',
  ],
  'The MCP server could not complete the operation (HTTP {0}). Try again later.': [
    'MCP 서버에서 처리하지 못했습니다(HTTP {0}). 잠시 후 다시 시도하세요.',
    'MCP 服务器无法完成操作（HTTP {0}）。请稍后重试。',
    'MCP 伺服器無法完成操作（HTTP {0}）。請稍後重試。',
  ],
  'The MCP request was rejected (HTTP {0}).': [
    'MCP 요청이 거부되었습니다(HTTP {0}).',
    'MCP 请求被拒绝（HTTP {0}）。',
    'MCP 要求遭拒（HTTP {0}）。',
  ],
  'The update failed. Previous sharing was paused. Select Update now to resume.': [
    '업데이트에 실패해 이전 공유를 일시 중지했습니다. ‘지금 업데이트’를 선택하면 재개할 수 있습니다.',
    '更新失败，之前的共享已暂停。请选择“立即更新”恢复共享。',
    '更新失敗，先前的分享已暫停。請選取「立即更新」恢復分享。',
  ],
  'Updated the data shared with AI.': [
    'AI 공유 데이터를 업데이트했습니다.',
    '已更新与 AI 共享的数据。',
    '已更新與 AI 分享的資料。',
  ],
  'Connected, but automatic changes could not start. Use Review changes to apply them manually. Check server support and your connection.':
    [
      '연결되었지만 자동 반영을 시작할 수 없습니다. ‘변경 사항 검토’에서 직접 반영하세요. 서버 지원 여부와 연결 상태를 확인하세요.',
      '已连接，但无法启用自动应用。请在“查看更改”中手动应用，并确认服务器是否支持此功能及网络连接是否正常。',
      '已連線，但無法啟用自動套用。請在「檢視變更」中手動套用，並確認伺服器是否支援此功能及網路連線是否正常。',
    ],
  'Changes to review: {0} (as of {1}, up to 20 shown)': [
    '검토할 변경 사항 {0}개({1} 기준, 최대 20개 표시)',
    '待确认的更改 {0} 项（截至 {1}，最多显示 20 项）',
    '待確認的變更 {0} 項（截至 {1}，最多顯示 20 項）',
  ],
  'Automatic changes have not started yet. Review earlier changes manually.': [
    '자동 반영이 아직 시작되지 않았습니다. 시작 전에 받은 변경 사항은 직접 검토하세요.',
    '自动应用尚未开始。请手动确认开始前收到的更改。',
    '自動套用尚未開始。請手動確認開始前收到的變更。',
  ],
  'If AI says a change is awaiting approval': [
    'AI가 승인 대기 중이라고 답한다면',
    'AI 提示等待批准时',
    'AI 表示正在等待核准時',
  ],
  'An accepted change may apply automatically. Check notifications and AI change history before sending it again.':
    [
      '접수한 변경 사항이 자동으로 반영될 수 있습니다. 다시 보내기 전에 알림과 AI 변경 기록을 확인하세요.',
      '已受理的更改可能会自动应用。再次发送前，请先查看通知和 AI 更改历史记录。',
      '已受理的變更可能會自動套用。再次傳送前，請先查看通知和 AI 變更紀錄。',
    ],
  'How permissions map to AI tools': [
    '권한과 AI 도구의 관계',
    '权限与 AI 工具的对应关系',
    '權限與 AI 工具的對應關係',
  ],
  'These names appear on the AI side. They have no separate switches here. You can check them without granting more access.':
    [
      '아래 이름은 AI 쪽에 표시됩니다. 여기에는 별도 스위치가 없으며 확인을 위해 권한을 추가할 필요가 없습니다.',
      '以下名称显示在 AI 端。此处没有单独的开关，确认时无需扩大权限。',
      '以下名稱顯示在 AI 端。這裡沒有個別開關，確認時無須擴大權限。',
    ],
  'On the official MCP server, AI apps with write access can check the outcome of changes with get_change_status.':
    [
      '공식 MCP 서버에서 쓰기 권한이 있는 AI는 get_change_status로 변경 결과를 확인할 수 있습니다.',
      '在官方 MCP 服务器上，有写入权限的 AI 可通过 get_change_status 查看更改结果。',
      '在官方 MCP 伺服器上，有寫入權限的 AI 可透過 get_change_status 查看變更結果。',
    ],
  'Allowing both note sharing and Replace note lets AI change checkboxes (set_checklist_item) and replace text (replace_memo). The readVersion field identifies the version AI read before replacing text.':
    [
      '메모 공유와 메모 교체를 모두 허용하면 AI가 체크 항목을 변경하고(set_checklist_item) 본문을 교체할 수 있습니다(replace_memo). readVersion은 교체 전에 AI가 읽은 버전인지 확인하는 정보입니다.',
      '同时允许共享笔记和替换笔记后，AI 可更改勾选项（set_checklist_item）和替换正文（replace_memo）。readVersion 是替换前用于核对 AI 所读笔记版本的信息。',
      '同時允許分享筆記和取代筆記後，AI 可變更勾選項目（set_checklist_item）和取代內文（replace_memo）。readVersion 是取代前用於核對 AI 所讀筆記版本的資訊。',
    ],
  'If you added the connection directly in ChatGPT, open TrueFav MCP under Plugins, select Refresh if available, then check in a new chat.':
    [
      'ChatGPT에 직접 등록했다면 플러그인에서 TrueFav MCP를 열고 Refresh(새로고침)가 있으면 선택한 뒤 새 채팅에서 확인하세요.',
      '如果直接在 ChatGPT 中添加了连接，请在插件中打开 TrueFav MCP，选择 Refresh（刷新，如有），再在新对话中确认。',
      '如果直接在 ChatGPT 中新增了連線，請在外掛程式中開啟 TrueFav MCP，選擇 Refresh（重新整理，如有），再在新對話中確認。',
    ],
  'Look for set_checklist_item to edit tasks and the readVersion field of replace_memo for automatic text replacement.':
    [
      '체크 항목을 수정하는 set_checklist_item과 본문 자동 교체에 필요한 replace_memo의 readVersion 필드를 확인하세요.',
      '请检查是否有用于修改勾选项的 set_checklist_item，以及自动替换正文所需的 replace_memo 的 readVersion 字段。',
      '請確認是否有用於修改勾選項目的 set_checklist_item，以及自動取代內文所需的 replace_memo 的 readVersion 欄位。',
    ],
  'Allowed actions': ['허용할 작업', '允许的操作', '允許的操作'],
  'Leave all off for read-only access. All AI apps with write access on this connection can perform allowed actions without further approval.':
    [
      '모두 끄면 읽기 전용입니다. 이 연결에서 쓰기 권한이 있는 모든 AI 앱이 허용된 작업을 추가 확인 없이 수행할 수 있습니다.',
      '全部关闭即为只读。此连接中有写入权限的所有 AI 应用都能执行获准的操作，无需再次确认。',
      '全部關閉即為唯讀。此連線中有寫入權限的所有 AI 應用程式都能執行獲准的操作，無須再次確認。',
    ],
  'Apply AI changes automatically': ['AI 변경 사항 자동 반영', '自动应用 AI 更改', '自動套用 AI 變更'],
  'Sharing notes and allowing replacements also lets AI toggle checkboxes. Text or formatting changes apply automatically only when the note matches the version AI read.':
    [
      '메모를 공유하고 바꾸기를 허용하면 AI가 체크 표시도 변경할 수 있습니다. 본문과 서식 변경은 AI가 읽은 버전과 일치할 때만 자동으로 반영됩니다.',
      '共享笔记并允许替换后，AI 也可以勾选或取消勾选复选框。只有笔记与 AI 读取的版本一致时，才会自动应用正文或格式更改。',
      '分享筆記並允許取代後，AI 也可以勾選或取消勾選核取方塊。只有筆記與 AI 讀取的版本相符時，才會自動套用內文或格式變更。',
    ],
  'Check or uncheck Markdown tasks': [
    'Markdown 할 일 체크 또는 해제',
    '勾选或取消勾选 Markdown 任务',
    '勾選或取消勾選 Markdown 工作項目',
  ],
  'Allowed actions from all AI apps with write access on this connection apply without further approval. Even mistakes can sync and be shared under your usual settings.':
    [
      '이 연결에서 쓰기 권한이 있는 모든 AI 앱의 허용된 작업은 추가 확인 없이 반영됩니다. 잘못된 변경도 기존 설정에 따라 동기화되고 공유될 수 있습니다.',
      '此连接中有写入权限的所有 AI 应用执行的获准操作都会直接生效，无需再次确认。错误的更改也可能按现有设置同步和共享。',
      '此連線中有寫入權限的所有 AI 應用程式執行的獲准操作都會直接生效，無須再次確認。錯誤的變更也可能依現有設定同步和分享。',
    ],
  'When you open your library or sync, this device applies changes received after activation. Use Review changes for earlier changes, conflicts and unverified changes.':
    [
      '이 기기에서 목록을 열거나 동기화하면 활성화 후에 도착한 변경 사항을 반영합니다. 이전 변경 사항, 충돌, 출처를 확인할 수 없는 변경 사항은 ‘변경 사항 검토’에서 확인하세요.',
      '在此设备打开列表或同步时，会应用启用后收到的更改。请在“查看更改”中确认之前的更改、冲突和未经验证的更改。',
      '在此裝置開啟清單或同步時，會套用啟用後收到的變更。請在「檢視變更」中確認先前的變更、衝突和未經驗證的變更。',
    ],
  'Remove permissions in Edit sharing settings. You can undo a change in AI change history if the card has not been edited since.':
    [
      '‘공유 설정 변경’에서 권한을 해제할 수 있습니다. 반영 후 편집하지 않은 카드는 ‘AI 변경 내역’에서 변경을 취소할 수 있습니다.',
      '可以在“更改共享设置”中撤销权限。若卡片在应用更改后未被编辑，可以在“AI 更改历史记录”中撤销更改。',
      '可在「變更分享設定」中撤銷權限。若卡片在套用變更後未經編輯，可在「AI 變更記錄」中復原變更。',
    ],
  'Use Review changes to apply or skip remaining changes before reducing write permissions.': [
    '쓰기 권한을 줄이기 전에 ‘변경 사항 검토’에서 남은 변경 사항을 반영하거나 건너뛰세요.',
    '请先在“查看更改”中应用或跳过剩余的更改，再减少写入权限。',
    '請先在「檢視變更」中套用或略過剩餘的變更，再減少寫入權限。',
  ],
};
