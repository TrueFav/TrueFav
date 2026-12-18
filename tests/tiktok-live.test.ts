import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { socialTarget } from '../src/content/social';

test('TikTokで押下属性のないお気に入りボタンは日本語の操作名から状態を判定する', async () => {
  const video = 'https://www.tiktok.com/@sample/video/7123456789012345678';
  const win = new Window({ url: video + '?lang=ja' });
  try {
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <article data-e2e="recommend-list-item-container">
        <div role="button" data-e2e="favorite-icon" aria-label="お気に入りに追加します。669人がお気に入りに追加しています">
          <strong data-e2e="favorite-count">669</strong>
        </div>
      </article>`;
    const control = doc.querySelector('[role=button]')!;
    const save = socialTarget(doc.querySelector('strong')!);
    assert.equal(save?.url, video);
    assert.equal(save.action, 'bookmark');
    assert.equal(save.active(), false);
    assert.equal(save.current?.(), true);

    // 他の人の追加で件数だけが増えても、保存済みとは扱わない。
    control.setAttribute('aria-label', 'お気に入りに追加します。670人がお気に入りに追加しています');
    assert.equal(save.active(), false);
    control.setAttribute('aria-label', 'お気に入りから削除します。671人がお気に入りに追加しています');
    assert.equal(save.active(), true);
    control.setAttribute('aria-label', 'お気に入りに追加します');
    assert.equal(save.active(), false);
    control.setAttribute('aria-label', '670人がお気に入りに追加しています');
    assert.equal(socialTarget(control), undefined);
    control.setAttribute('aria-label', 'お気に入りに追加します');
    control.setAttribute('data-e2e', 'like-icon');
    assert.equal(socialTarget(control), undefined);
  } finally {
    await win.happyDOM.close();
  }
});
