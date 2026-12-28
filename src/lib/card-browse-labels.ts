import { translator } from './i18n';
import { recentLimit } from './recent-cards';

const t = translator({
  'Previous card': ['이전 카드', '上一张卡片', '上一張卡片'],
  'Next card': ['다음 카드', '下一张卡片', '下一張卡片'],
  'Recently opened cards': ['최근에 열어 본 카드', '最近打开的卡片', '最近開啟的卡片'],
  'Recording also remembers one position in the unfiltered main list on this device. Clearing history removes it.':
    [
      '기록을 켜면 이 기기에 필터가 없는 메인 목록의 마지막 위치도 한 곳만 저장합니다. 기록을 지우면 위치도 삭제됩니다.',
      '开启记录后，本设备还会记住主个人资料未筛选列表中的最后一个位置。清除记录时也会删除该位置。',
      '開啟記錄後，此裝置還會記住主設定檔未篩選清單中的最後一個位置。清除記錄時也會刪除該位置。',
    ],
  'Remember up to {0} cards opened in this profile on this device. History is not synced or backed up.': [
    '이 기기의 현재 프로필에서 열어 본 카드 최대 {0}개를 기억합니다. 기록은 동기화하거나 백업하지 않습니다.',
    '仅在此设备的当前个人资料中记录最近打开的 {0} 张卡片。历史记录不会同步或备份。',
    '僅在此裝置的目前設定檔中記錄最近開啟的 {0} 張卡片。記錄不會同步或備份。',
  ],
  'Start recording': ['기록 시작', '开始记录', '開始記錄'],
  'Stop and clear history': ['기록 중지 및 삭제', '停止并清空记录', '停止並清除記錄'],
  'Clear history': ['기록 삭제', '清空记录', '清除記錄'],
  'Clear the list of recently opened cards? Your cards will be kept.': [
    '최근에 열어 본 카드 목록을 비울까요? 카드는 그대로 유지됩니다.',
    '清空最近打开的卡片列表吗？卡片会保留。',
    '要清除最近開啟的卡片清單嗎？卡片會保留。',
  ],
  'Cards will appear here when you open their details.': [
    '카드 상세 정보를 열면 여기에 표시됩니다.',
    '打开卡片详情后，卡片会出现在这里。',
    '開啟卡片詳細資料後，卡片會出現在這裡。',
  ],
  'Recording is off.': ['기록이 꺼져 있습니다.', '记录已关闭。', '記錄已關閉。'],
  'Could not access recent cards.': [
    '최근 기록에 접근하지 못했습니다.',
    '无法访问最近记录。',
    '無法存取最近記錄。',
  ],
});

export const browseLabel = {
  previous: () => t('前のカード', 'Previous card'),
  next: () => t('次のカード', 'Next card'),
  recent: () => t('最近開いたカード', 'Recently opened cards'),
  position: () =>
    t(
      '記録を開始すると、この端末でメインの一覧を絞り込まずに見ていた最後の位置も1件覚えます。履歴を消去すると位置も消えます。',
      'Recording also remembers one position in the unfiltered main list on this device. Clearing history removes it.',
    ),
  help: () =>
    t(
      'この端末の現在のプロファイルで詳細を開いたカードを最大{0}件記録します。履歴は同期やバックアップには含みません。',
      'Remember up to {0} cards opened in this profile on this device. History is not synced or backed up.',
      recentLimit,
    ),
  start: () => t('記録を開始', 'Start recording'),
  stop: () => t('記録を停止して消去', 'Stop and clear history'),
  clear: () => t('履歴を消去', 'Clear history'),
  confirm: () =>
    t(
      '最近開いたカードの履歴を消去しますか？ カードは残ります。',
      'Clear the list of recently opened cards? Your cards will be kept.',
    ),
  empty: () =>
    t('カードの詳細を開くと、ここに表示されます。', 'Cards will appear here when you open their details.'),
  off: () => t('記録はオフです。', 'Recording is off.'),
  error: () => t('閲覧履歴を読み書きできませんでした。', 'Could not access recent cards.'),
};
