import type { TranslationTable } from './table';

export const aiAutoMessages: TranslationTable = {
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
  'Review changes manually.': ['변경 사항을 직접 검토합니다.', '手动确认更改。', '手動確認變更。'],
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
