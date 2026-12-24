import { translator } from './i18n';

const t = translator({
  'Read offline': ['오프라인에서 읽기', '离线阅读', '離線閱讀'],
  'Saved for offline reading': ['오프라인 저장됨', '已保存供离线阅读', '已儲存供離線閱讀'],
  'Save article text': ['본문 저장', '保存正文', '儲存內文'],
  'Save one preview': ['미리보기 한 장 저장', '保存一张预览图', '儲存一張預覽圖'],
  'Remove offline copy': ['오프라인 사본 삭제', '删除离线副本', '刪除離線副本'],
  'Offline copies stay on this device. They are excluded from sync, AI sharing and backups.': [
    '오프라인 사본은 이 기기에만 저장됩니다. 동기화, AI 공유, 백업에서 제외됩니다.',
    '离线副本仅保存在此设备上，不参与同步、AI 共享或备份。',
    '離線副本僅儲存在此裝置上，不會同步、與 AI 分享或備份。',
  ],
  'Connects to {0} when you save.': [
    '저장할 때 {0}에 연결합니다.',
    '保存时连接到 {0}。',
    '儲存時會連線至 {0}。',
  ],
  'Saved text and attachments are already available offline.': [
    '이미 저장한 본문과 첨부 이미지는 오프라인에서도 볼 수 있습니다.',
    '已保存的正文和附件可直接离线查看。',
    '已儲存的內文與附件可直接離線檢視。',
  ],
  'No supported preview is available, or image loading is off.': [
    '저장할 수 있는 미리보기가 없거나 이미지 표시가 꺼져 있습니다.',
    '没有可保存的预览图，或已关闭图片加载。',
    '沒有可儲存的預覽圖，或已關閉圖片載入。',
  ],
  'Only the first 50,000 characters were saved.': [
    '앞부분 5만 자만 저장했습니다.',
    '仅保存了前 5 万字。',
    '僅儲存了前 5 萬字。',
  ],
  'Saving…': ['저장 중…', '正在保存…', '儲存中…'],
  Retry: ['다시 시도', '重试', '重試'],
  'Retry image': ['이미지 다시 시도', '重新加载图片', '重新載入圖片'],
  'Offline. Reconnect and try again.': [
    '오프라인입니다. 인터넷 연결 후 다시 시도하세요.',
    '当前处于离线状态。请联网后重试。',
    '目前處於離線狀態。請連線後重試。',
  ],
  'Image unavailable. Check your connection or the source.': [
    '이미지를 불러올 수 없습니다. 연결 또는 원본 사이트를 확인하세요.',
    '图片未能加载。请检查网络或来源网站。',
    '無法載入圖片。請檢查網路或來源網站。',
  ],
  'The image exceeds 4 MiB.': ['이미지가 4 MiB를 초과합니다.', '图片超过 4 MiB。', '圖片超過 4 MiB。'],
  'This image could not be converted to a still preview.': [
    '이 이미지를 정지 미리보기로 변환할 수 없습니다.',
    '无法将此图片转换为静态预览图。',
    '無法將此圖片轉換為靜態預覽圖。',
  ],
  'The source did not return a usable image.': [
    '원본 사이트에서 읽을 수 있는 이미지를 받지 못했습니다.',
    '来源网站未返回可用图片。',
    '來源網站未傳回可用圖片。',
  ],
  'Image request timed out.': ['이미지 요청 시간이 초과되었습니다.', '图片请求超时。', '圖片請求逾時。'],
  'Check your connection. Some sites allow display but block saving.': [
    '인터넷 연결을 확인하세요. 일부 사이트에서는 표시만 허용하고 저장을 차단합니다.',
    '请检查网络。某些网站允许显示图片，但禁止保存。',
    '請檢查網路。某些網站允許顯示圖片，但禁止儲存。',
  ],
  'No readable text. The site may block access, or the connection may have failed.': [
    '본문을 읽을 수 없습니다. 사이트의 접근 제한 또는 연결 문제일 수 있습니다.',
    '无法读取正文。可能是网站限制访问或网络连接失败。',
    '無法讀取內文。網站可能限制存取，或網路連線失敗。',
  ],
  'Check free space and reopen the card.': [
    '저장 공간을 확인하고 카드를 다시 여세요.',
    '请检查可用空间并重新打开卡片。',
    '請檢查可用空間並重新開啟卡片。',
  ],
});

export const readingLabel = {
  open: () => t('オフラインで読む', 'Read offline'),
  ready: () => t('オフライン保存済み', 'Saved for offline reading'),
  text: () => t('本文を保存', 'Save article text'),
  preview: () => t('プレビュー画像を1枚保存', 'Save one preview'),
  remove: () => t('オフライン用のコピーを削除', 'Remove offline copy'),
  local: () =>
    t(
      'この端末にだけ保存します。オフライン用のコピーは同期、AI共有、バックアップに含めません。',
      'Offline copies stay on this device. They are excluded from sync, AI sharing and backups.',
    ),
  source: (host: string) => t('保存時に {0} に接続します。', 'Connects to {0} when you save.', host),
  existing: () =>
    t(
      '保存済みの本文や添付画像はそのままオフラインで読めます。',
      'Saved text and attachments are already available offline.',
    ),
  absent: () =>
    t(
      '保存できる画像候補がないか、画像の読み込みがオフです。',
      'No supported preview is available, or image loading is off.',
    ),
  clipped: () => t('先頭5万文字までを保存しました。', 'Only the first 50,000 characters were saved.'),
  saving: () => t('保存中…', 'Saving…'),
  retry: () => t('再試行', 'Retry'),
  retryImage: () => t('画像を再読み込み', 'Retry image'),
  offline: () => t('オフラインです。接続後にもう一度お試しください。', 'Offline. Reconnect and try again.'),
  missing: () =>
    t(
      '画像を表示できません。通信状態や配信元をご確認ください。',
      'Image unavailable. Check your connection or the source.',
    ),
  size: () => t('画像が4 MiBを超えています。', 'The image exceeds 4 MiB.'),
  format: () =>
    t('静止画のプレビューに変換できない画像です。', 'This image could not be converted to a still preview.'),
  unavailable: () =>
    t('配信元から読み込める画像が返りませんでした。', 'The source did not return a usable image.'),
  timeout: () => t('画像の取得がタイムアウトしました。', 'Image request timed out.'),
  network: () =>
    t(
      '通信状態をご確認ください。表示はできても、配信元の制限で画像を保存できない場合があります。',
      'Check your connection. Some sites allow display but block saving.',
    ),
  article: () =>
    t(
      '本文を取り出せませんでした。サイトの制限や通信エラーの可能性があります。',
      'No readable text. The site may block access, or the connection may have failed.',
    ),
  storage: () => t('空き容量を確認し、カードを開き直してください。', 'Check free space and reopen the card.'),
};
