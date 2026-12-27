import type { TranslationTable } from './table';

// 画面内の通知箱は各版で共用する。端末通知の許可や設定は各端末の画面に置く。
export const webNoticeMessages: TranslationTable = {
  Notifications: ['알림함', '通知中心', '通知中心'],
  'Notifications, {0} unread': [
    '알림함, 읽지 않은 알림 {0}개',
    '通知中心，{0} 条未读',
    '通知中心，{0} 則未讀',
  ],
  '{0} unread': ['읽지 않음 {0}개', '{0} 条未读', '{0} 則未讀'],
  'All caught up': ['읽지 않은 알림이 없습니다', '没有未读通知', '沒有未讀通知'],
  'Mark all as read': ['모두 읽음으로 표시', '全部标为已读', '全部標示為已讀'],
  'Choose a reminder date in card details to see it here when it is due.': [
    '카드 상세 화면에서 다시 표시할 날짜를 선택하면 해당 날짜부터 여기에 표시됩니다.',
    '在卡片详情中设置提醒日期，到期后卡片会显示在这里。',
    '在卡片詳細資料中設定提醒日期，到期後卡片會顯示在這裡。',
  ],
};
