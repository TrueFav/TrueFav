import test from 'node:test';
import assert from 'node:assert/strict';
import { cardDetailHistory } from '../src/lib/card-detail-history';
import { detailTarget } from '../src/lib/card-detail-target';
import { detailLabel } from '../src/lib/card-detail-labels';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import type { Favorite } from '../src/lib/types';

test('戻る・進むは訪問ごとに復帰位置を保持し、分岐するとその先だけを破棄する', () => {
  const a = { id: 'a', scroll: 10 };
  const s = cardDetailHistory(a);
  assert.equal(s.back(), a);
  s.visit({ id: 'b', scroll: 80 });
  s.visit({ id: 'a', scroll: 34 });
  assert.equal(s.back().scroll, 80);
  assert.equal(s.back().scroll, 10);
  assert.equal(s.forward().scroll, 80);
  s.visit({ id: 'c', scroll: 0 });
  assert.equal(s.canForward, false);
  assert.equal(s.forward().id, 'c');
  s.reset(a);
  assert.equal(s.canBack, false);
  assert.equal(s.canForward, false);
  for (let i = 0; i < 300; i++) s.visit({ id: String(i), scroll: i });
  for (let i = 0; i < 64; i++) s.back();
  assert.equal(s.current.scroll, 236);
});
test('ゴミ箱・削除済みや、同じURLの保存し直しに古い履歴が移動しない', () => {
  const target = { id: 'id', savedAt: '2026-11-15' };
  const post = { ...target } as Favorite;
  assert.equal(detailTarget([post], target), post);
  for (const state of [
    { trashedAt: '2026-11-16' },
    { deletedAt: '2026-11-16' },
    { savedAt: '2026-11-23' },
    { purged: true as const },
  ]) {
    assert.equal(detailTarget([{ ...post, ...state }], target), undefined);
  }
});
test('詳細の共通ボタンと確認文に5言語の表示がある', () => {
  const before = currentLanguage();
  try {
    for (const label of Object.values(detailLabel)) {
      const names = ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'].map((lang) => {
        setLanguage(lang);
        return label(2);
      });
      for (const text of names) assert.ok(text.length > 0 && !text.includes('{0}'));
      for (const text of names.slice(2)) assert.notEqual(text, names[1]);
    }
  } finally {
    setLanguage(before);
  }
});
