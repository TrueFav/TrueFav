import { FILE_CACHE_WORDS, FILE_TERMS_FORMAT } from './file-cache';
import { fold } from './query';

// 先頭2ワードは形式の識別子と文書ごとに変えるハッシュの初期値。残りはブルームフィルター。
// 一致は候補を示すだけで、原文・抜粋・文字の位置・出現回数は記録しない。
const limit = 100_000;
const header = 2;

// MurmurHash3 の最終混合で、似た文字列でもビットの位置が偏らないようにする。
function mix(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return value ^ (value >>> 16);
}

function checkFragment(bits: Uint32Array, hash: number, add: boolean) {
  const count = (bits.length - header) * 32;
  const step = mix(hash ^ 0x9e3779b9) | 1;
  let value = mix(hash);
  for (let i = 0; i < 6; i++) {
    const index = (value >>> 0) % count;
    const word = header + (index >>> 5);
    const mask = 1 << (index & 31);
    if (add) bits[word] |= mask;
    else if (!(bits[word] & mask)) return false;
    value += step;
  }
  return true;
}

function fragments(bits: Uint32Array, text: string, add: boolean) {
  const codes = Array.from(text, (char) => char.codePointAt(0)!);
  for (let start = 0; start < codes.length; start++) {
    let hash = bits[1];
    let ascii = true;
    // 日本語は1～3文字の部分一致を調べる。英数字では短い断片が頻出するので4～5文字でも照合する。
    for (let i = start; i < codes.length && i < start + 5; i++) {
      if (codes[i] > 127) ascii = false;
      const length = i - start + 1;
      if (length > 3 && !ascii) break;
      hash = Math.imul(hash ^ codes[i], 0x01000193);
      if (!checkFragment(bits, hash, add)) return false;
    }
  }
  return true;
}

export function fileTerms(text: string): Uint32Array {
  const value = fold(text.slice(0, limit)).slice(0, limit);
  const words = 2 ** Math.ceil(Math.log2(Math.max(128, value.length)));
  const bits = new Uint32Array(Math.min(FILE_CACHE_WORDS, words));
  bits[0] = FILE_TERMS_FORMAT;
  crypto.getRandomValues(bits.subarray(1, header));
  fragments(bits, value, true);
  return bits;
}

export function possibleFileTerm(bits: Uint32Array, term: string) {
  const size = bits.length;
  if (size < 128 || size > FILE_CACHE_WORDS || (size & (size - 1)) !== 0 || bits[0] !== FILE_TERMS_FORMAT)
    return false;
  if (!term || term.length > limit) return false;
  return fragments(bits, fold(term), false);
}
