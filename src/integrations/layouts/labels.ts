import { translator, uiText } from '../../lib/i18n';

const t = translator({
  Gallery: ['갤러리', '图库', '圖庫'],
  Moodboard: ['무드보드', '灵感板', '靈感板'],
  'Card size': ['카드 크기', '卡片大小', '卡片大小'],
  Automatic: ['자동', '自动', '自動'],
  'Show author': ['작성자 표시', '显示作者', '顯示作者'],
  'Show title': ['제목 표시', '显示标题', '顯示標題'],
  'Show tags': ['태그 표시', '显示标签', '顯示標籤'],
  'Browse images': ['이미지 넘겨 보기', '浏览图片', '瀏覽圖片'],
  'Image unavailable': ['이미지를 표시할 수 없습니다', '图片不可用', '無法顯示圖片'],
  'Target width {0} px': ['기준 너비 {0}px', '目标宽度 {0} 像素', '目標寬度 {0} 像素'],
  'On this device for this layout': [
    '이 기기의 현재 레이아웃에 적용됩니다',
    '只应用于此设备的当前布局',
    '僅套用於此裝置的目前版面',
  ],
});

export const layoutText = {
  gallery: () => t('ギャラリー', 'Gallery'),
  moodboard: () => t('ムードボード', 'Moodboard'),
  size: () => t('カードサイズ', 'Card size'),
  auto: () => t('自動', 'Automatic'),
  width: (n: number) => t('目安の幅 {0}px', 'Target width {0} px', n),
  scope: () => t('この端末の表示形式ごとに記憶します', 'On this device for this layout'),
  author: () => t('投稿者を表示', 'Show author'),
  title: () => t('タイトルを表示', 'Show title'),
  tags: () => t('タグを表示', 'Show tags'),
  view: () => t('画像を続けて見る', 'Browse images'),
  unavailable: () => t('画像を表示できません', 'Image unavailable'),
  previous: () => uiText('前へ', 'Previous'),
  next: () => uiText('次へ', 'Next'),
  close: () => uiText('閉じる', 'Close'),
};
