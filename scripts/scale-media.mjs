// 両版の一覧で同じ密度の負荷をかける。画像は外部参照を持たない8pxの試験用WebP。
const data = 'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=';
const longMemo = '窓辺に置いた本と花の記録。'.repeat(320);
export function withReadingData(card, index) {
  if (process.env.TRUEFAV_MIXED_SCALE !== '1') return card;
  if (index % 10 === 0) card.attachments = { images: [{ data }] };
  if (index % 20 === 0) card.memo += '\n' + longMemo;
  if (index % 5 === 0) card.memo += '\n[[資料 ' + (index + 1) + ']]';
  return card;
}
