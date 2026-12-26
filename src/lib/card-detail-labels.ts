import { translator } from './i18n';

const t = translator({
  'Could not load the image.': ['이미지를 불러올 수 없습니다.', '无法加载图片。', '無法載入圖片。'],
  'Saved article text': ['저장한 기사 본문', '已保存的文章正文', '已儲存的文章內容'],
  Saved: ['저장했습니다', '已保存', '已儲存'],
  'Card details': ['카드 상세 정보', '卡片详情', '卡片詳細資料'],
  'Copy internal link': ['내부 링크 복사', '复制内部链接', '複製內部連結'],
  'Copy original URL': ['원본 URL 복사', '复制原始网址', '複製原始網址'],
  'Copy short URL': ['단축 URL 복사', '复制短网址', '複製短網址'],
  'Copy URL from note': ['메모의 URL 복사', '复制笔记中的网址', '複製筆記中的網址'],
  'URL copied': ['URL을 복사했습니다', '已复制网址', '已複製網址'],
  'Internal link copied': ['내부 링크를 복사했습니다', '已复制内部链接', '已複製內部連結'],
  'Expand view': ['크게 보기', '全屏显示', '全螢幕顯示'],
  'Restore size': ['원래 크기로', '还原大小', '還原大小'],
  Forward: ['앞으로', '前进', '下一頁'],
  Back: ['뒤로', '返回', '返回'],
  'Links from this card': ['이 카드에서 참조', '此卡片引用的内容', '這張卡片參照的內容'],
  'Links to this card': ['이 카드를 참조', '引用此卡片的内容', '參照這張卡片的內容'],
  'Related cards': ['관련 카드', '相关卡片', '相關卡片'],
  'This card is no longer available.': [
    '이 카드를 더 이상 열 수 없습니다.',
    '此卡片已不可用。',
    '無法再開啟這張卡片。',
  ],
  'Discard unsaved changes?': [
    '저장하지 않은 변경사항을 버릴까요?',
    '要放弃未保存的更改吗？',
    '要捨棄未儲存的變更嗎？',
  ],
  'Return to the open editor to change this card.': [
    '열려 있는 편집기로 돌아가 이 카드를 수정하세요.',
    '请返回已打开的编辑器修改此卡片。',
    '請回到開啟中的編輯器修改這張卡片。',
  ],
  'Open original': ['원본 열기', '打开原文', '開啟原文'],
  'Edit my note and tags': ['내 메모와 태그 편집', '编辑我的笔记和标签', '編輯我的筆記和標籤'],
  'Discard changes to {0} cards and close?': [
    '카드 {0}개의 변경 사항을 버리고 닫을까요?',
    '要放弃对 {0} 张卡片的更改并关闭吗？',
    '要捨棄對 {0} 張卡片的變更並關閉嗎？',
  ],
});

export const detailLabel = {
  imageError: () => t('画像を読み込めませんでした。', 'Could not load the image.'),
  article: () => t('保存した記事本文', 'Saved article text'),
  saved: () => t('保存しました', 'Saved'),
  details: () => t('カードの詳細', 'Card details'),
  copy: () => t('内部リンクをコピー', 'Copy internal link'),
  copyOriginal: () => t('元のURLをコピー', 'Copy original URL'),
  copyShortUrl: () => t('短縮URLをコピー', 'Copy short URL'),
  copyNoteUrl: () => t('メモのURLをコピー', 'Copy URL from note'),
  urlCopied: () => t('URLをコピーしました', 'URL copied'),
  copied: () => t('内部リンクをコピーしました', 'Internal link copied'),
  expand: () => t('全画面で表示', 'Expand view'),
  shrink: () => t('元の大きさに戻す', 'Restore size'),
  back: () => t('戻る', 'Back'),
  forward: () => t('進む', 'Forward'),
  outgoing: () => t('参照先', 'Links from this card'),
  incoming: () => t('このカードを参照', 'Links to this card'),
  related: () => t('関連カード', 'Related cards'),
  missing: () => t('このカードは開けなくなりました。', 'This card is no longer available.'),
  discard: () => t('未保存の変更を破棄しますか？', 'Discard unsaved changes?'),
  editing: () =>
    t(
      'このカードの変更は、開いている編集画面に戻って行ってください。',
      'Return to the open editor to change this card.',
    ),
  original: () => t('元のページを開く', 'Open original'),
  annotate: () => t('自分のメモとタグを編集', 'Edit my note and tags'),
  close: (count: number) =>
    t('{0}件のカードの変更を破棄して閉じますか？', 'Discard changes to {0} cards and close?', count),
};
