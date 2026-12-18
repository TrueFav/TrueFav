import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { socialTarget } from '../src/content/social';

test('Mastodonの投稿詳細では件数に付いたラベルと保存ボタンを同じ投稿に結び付ける', async () => {
  const url = 'https://mastodon.social/@sample/1234567';
  const win = new Window({ url });
  try {
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <article data-id="1234567">
        <header><a href="/@sample/1234567"><time>昨日</time></a></header>
        <button id="outside" aria-pressed="false">投稿を保存</button>
        <div><footer><div>
          <button id="boost" aria-pressed="false" aria-labelledby="boost-label">10</button>
          <span id="boost-label">ブーストか引用</span>
          <button id="like" aria-pressed="false" aria-labelledby="like-label"><span>123</span></button>
          <span id="like-label">いいね</span>
          <button id="save" aria-pressed="false"><span class="sr-only">投稿を保存</span></button>
        </div></footer></div>
      </article>
      <article data-id="1234568"><span id="other">いいね</span></article>`;
    const target = (selector: string) => socialTarget(doc.querySelector(selector)!);
    assert.equal(target('#boost'), undefined);
    assert.equal(target('#outside'), undefined);
    const like = target('#like span')!;
    const save = target('#save')!;
    assert.equal(like?.url, url);
    assert.equal(save?.url, url);
    assert.equal(like.action, 'like');
    assert.equal(save.action, 'bookmark');
    for (const intent of [like, save]) {
      assert.equal(intent.active(), false);
      intent.element.setAttribute('aria-pressed', 'true');
      assert.equal(intent.active(), true);
    }

    like.element.setAttribute('aria-labelledby', 'other');
    assert.equal(target('#like'), undefined);
    like.element.setAttribute('aria-labelledby', 'missing');
    assert.equal(target('#like'), undefined);
    doc.querySelector('a')!.href = '/@sample/1234568';
    assert.equal(like.current?.(), false);
    assert.equal(save.current?.(), false);
  } finally {
    await win.happyDOM.close();
  }
});
