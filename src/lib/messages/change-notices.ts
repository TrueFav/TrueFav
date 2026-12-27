import type { TranslationTable } from './table';
export const changeNoticeMessages: TranslationTable = {
  'Use the bell above your Main library for AI change history, reasons for review, reminders and sync issues. You can also ask a supported AI app to check a change.':
    [
      '메인 목록 상단의 종에서 AI 변경 기록, 보류 사유, 알림과 동기화 문제를 확인하세요. 지원하는 AI에 반영 결과를 물어볼 수도 있습니다.',
      '点击主列表顶部的铃铛，查看 AI 更改历史、待确认原因、提醒和同步问题。也可以让支持的 AI 查询更改结果。',
      '點選主清單上方的鈴鐺，查看 AI 變更記錄、待確認原因、提醒和同步問題。也可以讓支援的 AI 查詢變更結果。',
    ],
  'This change arrived before automatic updates began.': [
    '자동 반영을 시작하기 전에 받은 변경입니다.',
    '这是启用自动应用前收到的更改。',
    '這是啟用自動套用前收到的變更。',
  ],
  'The sender or submission time could not be verified.': [
    '보낸 곳이나 전송 시각을 확인할 수 없습니다.',
    '无法验证来源或发送时间。',
    '無法驗證來源或傳送時間。',
  ],
  'The version of the note read by AI could not be verified.': [
    'AI가 읽은 메모의 버전을 확인할 수 없습니다.',
    '无法验证 AI 读取的笔记版本。',
    '無法驗證 AI 讀取的筆記版本。',
  ],
  'The local card has changed or was deleted.': [
    '이 기기의 카드가 변경되거나 삭제되었습니다.',
    '本地卡片已更改或删除。',
    '本機卡片已變更或刪除。',
  ],
  'Current sharing settings do not allow this change.': [
    '현재 공유 범위 또는 권한에서는 이 변경을 적용할 수 없습니다.',
    '当前共享范围或权限不允许此更改。',
    '目前的分享範圍或權限不允許此變更。',
  ],
  'This content is already saved.': ['이미 저장된 내용입니다.', '已保存相同内容。', '已儲存相同內容。'],
  'This would exceed the note or tag limit.': [
    '메모 또는 태그 한도를 초과합니다.',
    '此更改将超出笔记或标签上限。',
    '此變更將超出筆記或標籤上限。',
  ],
  'Cloud sync did not finish. Check sync status.': [
    '클라우드 동기화가 완료되지 않았습니다. 동기화 상태를 확인하세요.',
    '云同步未完成。请检查同步状态。',
    '雲端同步未完成。請檢查同步狀態。',
  ],
  'Background AI updates are off. Enable them again to apply changes while the app is closed.': [
    'AI 변경의 백그라운드 반영이 꺼졌습니다. 앱을 닫은 동안에도 반영하려면 다시 켜세요.',
    'AI 后台更新已关闭。如需在应用关闭时应用更改，请重新启用。',
    'AI 背景更新已關閉。如需在應用程式關閉時套用變更，請重新啟用。',
  ],
  'The last confirmed backup on this device was at least 30 days ago.': [
    '이 기기에서 마지막으로 확인된 백업 이후 30일 이상 지났습니다.',
    '此设备上次确认备份距今已满 30 天。',
    '此裝置上次確認備份距今已滿 30 天。',
  ],
  'AI sharing has expired. Check your AI connection.': [
    'AI 공유가 만료되었습니다. AI 연결을 확인하세요.',
    'AI 共享已过期。请检查 AI 连接。',
    'AI 分享已到期。請檢查 AI 連線。',
  ],
  'AI updates are incomplete. Check the connection and change history.': [
    'AI 업데이트가 완료되지 않았습니다. 연결과 변경 기록을 확인하세요.',
    'AI 更新未完成。请检查连接和更改历史记录。',
    'AI 更新未完成。請檢查連線和變更記錄。',
  ],
  'Review an AI change · {0}': ['AI 변경 확인 · {0}', '检查 AI 更改 · {0}', '檢查 AI 變更 · {0}'],
  'Applied {0} AI changes. Open history': [
    'AI 변경 {0}건을 반영했습니다. 기록 열기',
    '已应用 {0} 项 AI 更改。打开历史记录',
    '已套用 {0} 項 AI 變更。開啟記錄',
  ],
  'Before the change': ['변경 전', '更改前', '變更前'],
  'Only whitespace or line breaks differ.': [
    '공백 또는 줄바꿈만 다릅니다.',
    '仅空白或换行有变化。',
    '僅空白或換行有變化。',
  ],
  'Changes to note text': ['메모 본문 변경 내용', '笔记正文更改', '筆記內文變更'],
  'Last AI change received': ['마지막 AI 변경 수신', '上次收到 AI 更改', '上次收到 AI 變更'],
  'Last AI change applied on this device': [
    '이 기기의 마지막 AI 변경 반영',
    '此设备上次应用 AI 更改',
    '此裝置上次套用 AI 變更',
  ],
};
