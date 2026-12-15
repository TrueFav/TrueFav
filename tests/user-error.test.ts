import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UserError, userErrorMessage } from '../src/lib/user-error';

test('画面には操作の案内だけを出し、ブラウザの例外や読み込み中のデータは出さない', () => {
  const fallback = 'もう一度お試しください。';
  const detail = 'Unexpected token at https://example.invalid/?private=note';
  for (const error of [
    new Error(detail),
    new SyntaxError(detail),
    new DOMException(detail, 'UnknownError'),
    { name: 'UserError', message: detail },
    detail,
    null,
    new UserError(''),
  ]) {
    assert.equal(userErrorMessage(error, fallback), fallback);
  }

  const message = 'このURLはゴミ箱にあります。復元してから保存してください。';
  assert.equal(userErrorMessage(new UserError(message), fallback), message);
  const full = new DOMException(detail, 'QuotaExceededError');
  assert.match(userErrorMessage(full, fallback), /空き容量/);
  assert.equal(full.message, detail);
});
