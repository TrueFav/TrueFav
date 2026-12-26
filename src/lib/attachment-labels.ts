import { translator } from './i18n';

const t = translator({
  'Thumbnail (link)': ['미리보기 이미지(링크)', '缩略图（链接）', '縮圖（連結）'],
  'X images (links): {0}': ['X 이미지 {0}장(링크)', 'X 图片 {0} 张（链接）', 'X 圖片 {0} 張（連結）'],
  'Attached images: {0}': ['첨부 이미지 {0}장', '附件图片 {0} 张', '附加圖片 {0} 張'],
  'Added manually: {0}': ['직접 첨부 {0}장', '手动添加 {0} 张', '手動附加 {0} 張'],
  'X images use links only. The limit, size and sharing settings apply to files you add.': [
    'X 이미지는 링크만 저장합니다. 수량 제한, 용량 및 공유 설정은 직접 첨부한 파일에만 적용됩니다.',
    'X 图片只保存链接。数量上限、大小和共享设置仅适用于手动添加的文件。',
    'X 圖片只儲存連結。數量上限、容量和分享設定僅適用於手動附加的檔案。',
  ],
});

export function thumbnailLabel() {
  return t('サムネイル（リンク）', 'Thumbnail (link)');
}

export function xImageLabel(count: number) {
  return t('Xの画像{0}枚（リンク）', 'X images (links): {0}', count);
}

// 表示用の合計。ファイルの追加上限、容量、共有やバックアップには実体のある画像の数を使う。
export function attachmentTotal(linked: number, local: number) {
  return t('添付画像 {0}枚', 'Attached images: {0}', linked + local);
}

export function manualImageLabel(count: number, limit?: number) {
  return t('手動添付 {0}枚', 'Added manually: {0}', limit === undefined ? count : count + ' / ' + limit);
}

export function linkedImageHint() {
  return t(
    'Xの画像はリンクだけを保存します。枚数の上限・容量・共有設定は手動添付の画像に適用されます。',
    'X images use links only. The limit, size and sharing settings apply to files you add.',
  );
}
