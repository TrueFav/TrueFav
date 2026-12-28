import type { TranslationTable } from './table';

export const aiAutoMessages: TranslationTable = {
  'Search by receipt ID or card name': [
    '접수 번호 또는 카드 이름으로 검색',
    '按回执编号或卡片名称搜索',
    '依收件編號或卡片名稱搜尋',
  ],
  'Showing {1} of {0} changes': [
    '변경 내역 {0}건 중 {1}건 표시',
    '共 {0} 条更改，显示 {1} 条',
    '共 {0} 筆變更，顯示 {1} 筆',
  ],
  'No matching changes.': ['일치하는 변경 내역이 없습니다.', '没有匹配的更改。', '沒有符合的變更。'],
  'Post or summary excerpt': ['게시물 또는 요약 발췌', '帖子或摘要节选', '貼文或摘要節錄'],
  'Note excerpt': ['메모 발췌', '笔记节选', '筆記節錄'],
  'What AI can read': ['AI가 읽을 수 있는 항목', 'AI 可读取的内容', 'AI 可讀取的內容'],
  'Changes to this card': ['이 카드에서 가능한 변경', '可对此卡片进行的更改', '可對此卡片進行的變更'],
  'This connection cannot verify the entire note, so AI cannot change its checkboxes.': [
    '이 연결에서는 메모 전문을 확인할 수 없어 AI가 체크 상태를 변경할 수 없습니다.',
    '此连接无法核对笔记全文，因此 AI 无法更改勾选状态。',
    '此連線無法核對筆記全文，因此 AI 無法變更勾選狀態。',
  ],
  'Only part of this note is in the search index, so AI cannot replace the text.': [
    '검색 색인에 메모의 일부만 있어 AI가 본문을 교체할 수 없습니다.',
    '搜索索引中只有部分笔记内容，因此 AI 无法替换正文。',
    '搜尋索引中只有部分筆記內容，因此 AI 無法取代內文。',
  ],
  'These are your sharing permissions. Each connected AI app also needs write access.': [
    '공유 설정에서 허용한 작업입니다. 연결된 AI 앱마다 쓰기 권한도 필요합니다.',
    '这些是共享设置中允许的操作。每个连接的 AI 应用还需要写入权限。',
    '這些是分享設定中允許的操作。每個已連線的 AI 應用程式也需要寫入權限。',
  ],
  'Both the local inbox and the AI tool must allow the action. Each note replacement requires approval.': [
    'PC의 수신 파일과 AI 도구에서 모두 허용한 작업만 가능합니다. 메모 교체는 매번 확인합니다.',
    '仅可执行电脑收件文件和 AI 工具都允许的操作。每次替换笔记都需确认。',
    '僅可執行電腦收件檔與 AI 工具皆允許的操作。每次取代筆記都需確認。',
  ],
  'Receipt ID {0}': ['접수 번호 {0}', '回执编号 {0}', '收件編號 {0}'],
  'To allow only checkbox changes, share notes and enable task checkboxes. Replace note includes checkbox changes and allows rewriting the full text and formatting if the version AI read still matches.':
    [
      '체크만 변경하려면 메모를 공유하고 체크 항목 변경을 허용하세요. 메모 교체를 허용하면 체크 변경 외에도 AI가 읽은 버전과 일치할 때 본문과 서식 전체를 바꿀 수 있습니다.',
      '如只允许更改勾选状态，请共享笔记并允许勾选操作。「替换笔记」包含勾选操作，还允许在版本与 AI 读取时一致的情况下改写全文及格式。',
      '如只允許變更勾選狀態，請分享筆記並允許勾選操作。「取代筆記」包含勾選操作，還允許在版本與 AI 讀取時一致的情況下改寫全文及格式。',
    ],
  'This does not allow replacing note text or formatting.': [
    '메모 본문이나 서식의 교체는 허용되지 않습니다.',
    '不允许替换笔记的正文或格式。',
    '不允許取代筆記的內文或格式。',
  ],
  'Only checkbox changes are allowed. Dismiss this unapplied replacement and update any checkboxes in the note yourself.':
    [
      '체크 변경만 허용됩니다. 반영되지 않은 교체는 건너뛰고 필요한 체크는 메모에서 직접 변경하세요.',
      '仅允许更改勾选状态。请跳过未能自动应用的替换，在笔记中手动更改勾选状态。',
      '僅允許變更勾選狀態。請略過未能自動套用的取代操作，在筆記中手動變更勾選狀態。',
    ],
  'This server does not support checkbox-only permission. Update the server or turn off checkbox changes.': [
    '이 서버에서는 체크 변경만 허용할 수 없습니다. 서버를 업데이트하거나 체크 변경 권한을 끄세요.',
    '该服务器不支持仅允许更改勾选状态。请更新服务器或关闭勾选权限。',
    '此伺服器不支援僅允許變更勾選狀態。請更新伺服器或關閉勾選權限。',
  ],
  'Connected AI apps can also see the source app ({0}), when sharing was updated and when it expires.': [
    '연결한 AI에는 공유한 앱의 종류({0}), 공유 업데이트 시각 및 만료 시각도 전달됩니다.',
    '已连接的 AI 也能看到共享来源类型（{0}）、共享更新和到期时间。',
    '已連線的 AI 也能看到分享來源類型（{0}）、分享更新和到期時間。',
  ],
  'No source app is recorded. Review and apply your sharing settings to register it.': [
    '공유한 앱의 종류가 등록되지 않았습니다. 공유 설정을 확인하고 적용하면 등록할 수 있습니다.',
    '尚未记录共享来源类型。检查并应用共享设置即可登记。',
    '尚未記錄分享來源類型。檢查並套用分享設定即可登記。',
  ],
  'When sharing notes, you can allow just checkbox changes (set_checklist_item). Replace note (replace_memo) includes checkbox changes. The official MCP server requires readVersion to verify the version the AI read before replacing text.':
    [
      '메모를 공유하면 체크 변경(set_checklist_item)만 허용할 수 있습니다. 메모 교체(replace_memo)는 체크 변경도 포함합니다. 공식 MCP에서 본문을 교체하려면 AI가 읽은 버전을 확인하는 readVersion이 필요합니다.',
      '共享笔记后可仅允许更改勾选状态（set_checklist_item）。替换笔记（replace_memo）也允许更改勾选状态。在官方 MCP 服务器上替换正文时，需要用 readVersion 核对 AI 读取的版本。',
      '分享筆記後可僅允許變更勾選狀態（set_checklist_item）。取代筆記（replace_memo）也允許變更勾選狀態。在官方 MCP 伺服器上取代內文時，需要用 readVersion 核對 AI 讀取的版本。',
    ],
  'Update now refreshes the cards shared with AI. It does not refresh the AI app’s tool list.': [
    '지금 업데이트는 AI에 공유한 카드를 갱신합니다. AI 앱의 도구 목록은 갱신하지 않습니다.',
    '「立即更新」会刷新与 AI 共享的卡片，不会刷新 AI 应用的操作列表。',
    '「立即更新」會重新整理與 AI 分享的卡片，不會重新整理 AI 應用程式的操作清單。',
  ],
  'Check which tools AI can use': [
    'AI가 사용할 수 있는 도구 확인',
    '查看 AI 可用的操作',
    '查看 AI 可用的操作',
  ],
  'Tools vary by connection. Paste this question into the chat with the AI app you want to check.': [
    '연결에 따라 사용할 수 있는 도구가 다릅니다. 확인하려는 AI와의 대화에 다음 질문을 붙여넣으세요.',
    '不同连接可用的操作可能不同。请将以下问题粘贴到想要检查的 AI 对话中。',
    '不同連線可用的操作可能不同。請將以下問題貼到想要檢查的 AI 對話中。',
  ],
  'Copy question': ['확인 질문 복사', '复制检查问题', '複製檢查問題'],
  'Question copied.': ['질문을 복사했습니다.', '已复制问题。', '已複製問題。'],
  'Select and copy the question below.': [
    '아래 질문을 선택해 복사하세요.',
    '请选择并复制下方的问题。',
    '請選取並複製下方的問題。',
  ],
  'A tool listed only by the server may be disabled or missing from an outdated list in the AI app. If both lists omit it, check the connection and sharing settings. No write access is needed to compare the lists.':
    [
      '서버에만 있는 도구는 AI 앱에서 꺼져 있거나 목록이 오래되었을 수 있습니다. 양쪽에 없으면 연결과 공유 설정을 확인하세요. 확인을 위해 쓰기를 허용할 필요는 없습니다.',
      '只在服务器列出的操作，可能在 AI 应用中已停用或列表过旧。若两边都没有，请检查连接和共享设置。无需为此授予写入权限。',
      '只在伺服器列出的操作，可能在 AI 應用程式中已停用或清單過舊。若兩邊都沒有，請檢查連線和分享設定。無須為此授予寫入權限。',
    ],
  'Call only get_statistics on TrueFav MCP. For each connection, report serverVersion, toolRevision and the source, updatedAt and expiresAt fields in sharing. Compare the server’s availableTools and toolInputs with the TrueFav tools and inputs callable in this chat. Report differences, especially the presence of get_change_status, set_checklist_item and the readVersion input to replace_memo on each side. Distinguish a possibly outdated list from anything you cannot verify. Do not show statistics or card contents or write anything. Also compare retryKey on write tools. If an input is missing from the chat only, explain that changing sharing settings or retrying the write will not add it.':
    [
      'TrueFav MCP에서 get_statistics만 호출하세요. 연결별로 serverVersion, toolRevision과 sharing의 source, updatedAt, expiresAt을 알려 주세요. 서버의 availableTools 및 toolInputs와 이 대화에서 호출할 수 있는 TrueFav 도구 및 인수를 비교하고 차이를 알려 주세요. 특히 양쪽의 get_change_status, set_checklist_item 및 replace_memo의 readVersion 인수가 있는지 확인하고, 오래된 목록일 가능성과 확인할 수 없는 점을 구분하세요. 통계 수치나 카드 내용을 표시하거나 데이터를 변경하지 마세요. 쓰기 작업의 retryKey도 비교하세요. 채팅에서만 입력 항목이 빠진 경우 공유 설정 변경이나 재전송으로는 추가되지 않는다고 알려 주세요.',
      '只调用 TrueFav MCP 的 get_statistics。请按连接报告 serverVersion、toolRevision 以及 sharing 中的 source、updatedAt 和 expiresAt。比较服务器的 availableTools、toolInputs 和当前对话可调用的 TrueFav 操作及参数，列出差异。特别核对两边是否有 get_change_status、set_checklist_item，以及 replace_memo 是否包含 readVersion 参数。区分列表可能过旧和无法确认的情况。不要显示统计数字或卡片内容，也不要写入数据。同时比较写入操作的 retryKey。若仅对话中缺少参数，请说明更改共享设置或重试写入无法补上该参数。',
      '只呼叫 TrueFav MCP 的 get_statistics。請依連線列出 serverVersion、toolRevision 以及 sharing 中的 source、updatedAt 和 expiresAt。比較伺服器的 availableTools、toolInputs 和目前對話可呼叫的 TrueFav 操作及參數，列出差異。特別核對兩邊是否有 get_change_status、set_checklist_item，以及 replace_memo 是否包含 readVersion 參數。區分清單可能過舊和無法確認的情況。不要顯示統計數字或卡片內容，也不要寫入資料。也請比較寫入操作的 retryKey。若只有對話缺少參數，請說明變更分享設定或重新送出無法補上該參數。',
    ],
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
  'On the official MCP server, AI apps with write access can check the outcome of changes with get_change_status.':
    [
      '공식 MCP 서버에서 쓰기 권한이 있는 AI는 get_change_status로 변경 결과를 확인할 수 있습니다.',
      '在官方 MCP 服务器上，有写入权限的 AI 可通过 get_change_status 查看更改结果。',
      '在官方 MCP 伺服器上，有寫入權限的 AI 可透過 get_change_status 查看變更結果。',
    ],
  'If you added the connection directly in ChatGPT, open TrueFav MCP under Plugins, select Refresh if available, then check in a new chat.':
    [
      'ChatGPT에 직접 등록했다면 플러그인에서 TrueFav MCP를 열고 Refresh(새로고침)가 있으면 선택한 뒤 새 채팅에서 확인하세요.',
      '如果直接在 ChatGPT 中添加了连接，请在插件中打开 TrueFav MCP，选择 Refresh（刷新，如有），再在新对话中确认。',
      '如果直接在 ChatGPT 中新增了連線，請在外掛程式中開啟 TrueFav MCP，選擇 Refresh（重新整理，如有），再在新對話中確認。',
    ],
  'Allowed actions': ['허용할 작업', '允许的操作', '允許的操作'],
  'Leave all off for read-only access. All AI apps with write access on this connection can perform allowed actions without further approval.':
    [
      '모두 끄면 읽기 전용입니다. 이 연결에서 쓰기 권한이 있는 모든 AI 앱이 허용된 작업을 추가 확인 없이 수행할 수 있습니다.',
      '全部关闭即为只读。此连接中有写入权限的所有 AI 应用都能执行获准的操作，无需再次确认。',
      '全部關閉即為唯讀。此連線中有寫入權限的所有 AI 應用程式都能執行獲准的操作，無須再次確認。',
    ],
  'Apply AI changes automatically': ['AI 변경 사항 자동 반영', '自动应用 AI 更改', '自動套用 AI 變更'],
  'Check or uncheck Markdown tasks': [
    'Markdown 할 일 체크 또는 해제',
    '勾选或取消勾选 Markdown 任务',
    '勾選或取消勾選 Markdown 工作項目',
  ],
  'Allowed actions from all AI apps with write access on this connection apply automatically without further approval. Even mistakes can sync and be shared under your usual settings.':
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
