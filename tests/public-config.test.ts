import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicConfig } from '../scripts/public-config';
import example from '../truefav.config.example.json';

test('公開用の設定例には端末固有の値を入れず、片方のサービスだけでも使える', () => {
  assert.deepEqual(example, { googleClientId: '', dropboxAppKey: '' });
  assert.deepEqual(publicConfig(example), example);
  assert.deepEqual(publicConfig({ dropboxAppKey: ' demo123 ' }), { ...example, dropboxAppKey: 'demo123' });
});

test('未知の項目や形式の違う値は、内容をエラーに表示せずビルド前に拒否する', () => {
  for (const invalid of [
    null,
    [],
    { extra: 'private-example' },
    { token: 'private-example' },
    { googleClientId: 'private-example' },
    { dropboxAppKey: ['private-example'] },
    { dropboxAppKey: 'private-example!' },
  ]) {
    assert.throws(
      () => publicConfig(invalid),
      (error) => error instanceof Error && !error.message.includes('private-example'),
    );
  }
});
