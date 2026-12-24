// 一部のブラウザやAndroidは、sRGBで描き直した画像にも色の情報（ICCプロファイル）を付ける。
// WebPは標準でsRGBを使うので、自分の端末で生成した画像からのみ余分な情報を取り除く。
// 取り込み・復元・同期で受け取る画像の検査は緩めない。
export function canvasWebP(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.length < 38 ||
    view.getUint32(12) !== 0x56503858 /* VP8X */ ||
    view.getUint32(16, true) !== 10 ||
    !(bytes[20] & 0x20) ||
    view.getUint32(30) !== 0x49434350 /* ICCP */
  )
    return bytes;

  // WebPはデータを偶数バイト単位で並べる。長さが奇数なら末尾の余白1バイトも飛ばす。
  const length = view.getUint32(34, true);
  const end = 38 + length + (length % 2);
  if (end >= bytes.length) return bytes;

  // 後続のデータを詰め、ヘッダーのファイル長とICCの有無も合わせて直す。
  const result = bytes.subarray(0, bytes.length - (end - 30));
  bytes.copyWithin(30, end);
  view.setUint32(4, result.length - 8, true);
  result[20] &= ~0x20;
  return result;
}
