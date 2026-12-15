import assert from 'node:assert/strict';
import test from 'node:test';
import { fileTerms, possibleFileTerm } from '../src/lib/file-terms';

test('全角英数字・半角カナ・濁点・絵文字も同じ方法で正規化し、語の途中から探せる', () => {
  const terms = fileTerms('秘密の喫茶店　Ｃａｆｅ １２３　ｶﾞｲﾄﾞと☕の地図🗾');
  assert.equal(terms.length, 128);
  for (const word of ['秘', '密の', '喫茶店', '店 cafe １２', 'AFE', 'ガイド', 'ガイ', '地図🗾']) {
    assert.ok(possibleFileTerm(terms, word), word);
  }
  assert.equal(possibleFileTerm(terms, '別の図書館'), false);
  assert.equal(possibleFileTerm(terms, ''), false);
  assert.equal(Buffer.from(terms.buffer).includes('秘密の喫茶店'), false);
});

test('本文の長さに応じて大きさを変え、先頭10万字と256KiBを上限にする', () => {
  assert.equal(fileTerms('').byteLength, 512);
  assert.equal(fileTerms('漢'.repeat(500)).length, 512);
  const full = fileTerms('a'.repeat(99_996) + '湖畔の宿' + '上限以降の記録');
  assert.equal(full.byteLength, 256 * 1024);
  assert.ok(possibleFileTerm(full, 'aaa湖畔の宿'));
  assert.equal(possibleFileTerm(full, '上限以降の記録'), false);
  assert.equal(possibleFileTerm(full, 'a'.repeat(100_001)), false);
});

test('未対応の形式や不正なサイズは一致扱いしない', () => {
  const terms = fileTerms('本文'.repeat(130));
  assert.equal(possibleFileTerm(terms.subarray(0, 64), '本文'), false);
  assert.equal(possibleFileTerm(terms.subarray(0, 333), '本文'), false);
  terms[0] = 0;
  assert.equal(possibleFileTerm(terms, '本文'), false);
});

test('異なる漢字の多い10万字でも、存在しない文字が大量に一致しない', () => {
  let state = 1;
  const text = Array.from({ length: 100_000 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return String.fromCharCode(0x4e00 + ((state >>> 8) % 12_000));
  }).join('');
  const terms = fileTerms(text);
  let incorrect = 0;
  for (let i = 0; i < 4096; i++) {
    if (possibleFileTerm(terms, String.fromCharCode(0x8200 + i))) incorrect++;
    assert.ok(possibleFileTerm(terms, text.slice(i, i + 7)));
  }
  assert.ok(incorrect / 4096 < 0.04, '誤検出 ' + incorrect + '/4096');
});
