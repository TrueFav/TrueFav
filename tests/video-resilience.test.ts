import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { socialTarget } from '../src/content/social';

const youtube = 'https://www.youtube.com';
const watch = youtube + '/watch?v=demo1234567';
const shorts = youtube + '/shorts/demo1234567';
const feed = 'https://www.tiktok.com/foryou';
const clip = 'https://www.tiktok.com/@sample/video/123456789';

function fixture(t: TestContext, url: string, html: string) {
  const win = new Window({ url });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  doc.body.innerHTML = html;
  const find = (selector: string) => doc.querySelector(selector)!;
  return { find, pick: (selector: string) => socialTarget(find(selector)) };
}

test('YouTubeで高評価の操作名・状態が別の属性に移っても、操作と状態の両方を確認する', (t) => {
  const { find, pick } = fixture(
    t,
    watch,
    `
    <ytd-watch-flexy video-id="demo1234567"><div id="actions">
      <button id="thumb" data-tooltip="高く評価" data-liked="false"><svg><path/></svg></button>
      <button id="svg" data-state="off"><svg><title>Like this video</title></svg></button>
      <button id="count" data-liked="false">120</button>
      <button id="like" aria-label="Like this video"></button>
    </div></ytd-watch-flexy>`,
  );
  const intent = pick('path')!;
  assert.equal(intent.action, 'like');
  assert.equal(intent.url, watch);
  assert.equal(intent.active(), false);
  assert.equal(intent.followReplacement, true);
  find('#thumb').setAttribute('data-liked', 'true');
  assert.equal(intent.active(), true);
  assert.equal(pick('#svg')?.active(), false);
  find('#svg').setAttribute('data-state', 'on');
  assert.equal(pick('#svg')?.active(), true);
  assert.ok(!pick('#count'));
  assert.ok(!pick('#like'));
});

test('YouTubeの操作欄が #actions だけの場合も、高評価と保存を同じ動画の操作として扱う', (t) => {
  const { pick } = fixture(
    t,
    watch,
    `<div id="actions">
      <button id="thumb" aria-pressed="false" aria-label="他 567 人もこの動画を高く評価しました"><svg aria-hidden="true"><path/></svg></button>
      <button id="save" aria-label="再生リストに保存"><svg aria-hidden="true"><path/></svg></button>
    </div>`,
  );
  const thumb = pick('#thumb path');
  assert.equal(thumb?.url, watch);
  assert.equal(thumb?.action, 'like');
  assert.equal(thumb?.active(), false);
  const save = pick('#save path');
  assert.equal(save?.url, watch);
  assert.equal(save?.menu, true);
});

test('YouTubeの装飾アイコンから操作を辿っても、非表示の操作・コメント・関連動画は除く', (t) => {
  const icon = '<span aria-hidden="true"><svg><path/></svg></span>';
  const { find } = fixture(
    t,
    watch,
    `<ytd-watch-metadata>
      <div id="controls">
        <button id="thumb" aria-pressed="false" aria-label="高評価">${icon}</button>
        <button id="save" aria-label="再生リストに保存">${icon}</button>
        <div id="row" role="menuitem" aria-label="工作, 限定公開, 選択されていません">${icon}</div>
      </div>
    </ytd-watch-metadata>`,
  );
  const container = find('#controls');
  for (const id of ['thumb', 'save', 'row']) {
    const control = find('#' + id);
    const pickIcon = () => socialTarget(control.querySelector('path')!, id === 'row' ? watch : undefined);
    assert.ok(pickIcon(), id);
    for (const element of [control, container]) {
      element.setAttribute('aria-hidden', 'true');
      assert.equal(pickIcon(), undefined, id);
      element.removeAttribute('aria-hidden');
    }
    for (const scope of ['comments', 'related']) {
      container.id = scope;
      assert.equal(pickIcon(), undefined, id + ' in ' + scope);
    }
    container.id = 'controls';
  }
});

test('YouTubeで高評価に似たボタンでも低評価・コメント・関連動画・競合する状態を除く', (t) => {
  const { pick } = fixture(
    t,
    watch,
    `
    <ytd-watch-metadata>
      <like-button-view-model><button id="down" aria-label="低く評価" aria-pressed="false"></button></like-button-view-model>
      <button id="conflict" aria-pressed="false" data-liked="true" title="Like"></button>
      <button id="reply" aria-label="Like this comment" aria-pressed="false"></button>
      <section data-comment-id="12"><button id="comment" aria-label="高評価" aria-pressed="false"></button></section>
      <div id="related"><button id="another" aria-label="Like" aria-pressed="false"></button></div>
      <div data-video-id="other000001"><button id="other" title="高評価" aria-pressed="false"></button></div>
    </ytd-watch-metadata>`,
  );
  for (const id of ['down', 'conflict', 'reply', 'comment', 'another', 'other'])
    assert.ok(!pick('#' + id), id);
});

test('Shortsでタイトルのクラスや階層が変わっても同じ動画だけを特定する', (t) => {
  const { find, pick } = fixture(
    t,
    shorts,
    `
    <ytd-reel-video-renderer>
      <div id="shorts-player"><div><a href="/shorts/demo1234567?feature=share">動画</a></div></div>
      <button id="save" title="保存"></button>
    </ytd-reel-video-renderer>
    <ytd-reel-video-renderer data-video-id="demo1234567">
      <button id="like" aria-label="Like" aria-pressed="false"></button>
    </ytd-reel-video-renderer>`,
  );
  assert.equal(pick('#save')?.menu, true);
  assert.equal(pick('#like')?.url, watch);
  find('#shorts-player').insertAdjacentHTML('beforeend', '<a href="/shorts/other000001">別の動画</a>');
  find('[data-video-id]').setAttribute('is-active', 'false');
  assert.ok(!pick('#save'));
  assert.ok(!pick('#like'));
  find('[data-video-id]').setAttribute('is-active', '');
  find('[data-video-id]').setAttribute('data-video-id', 'other000001');
  assert.ok(!pick('#like'));
});

test('TikTokでボタンや投稿枠の属性名が変わっても同じ投稿と操作を識別する', (t) => {
  const { find, pick } = fixture(
    t,
    feed,
    `
    <section data-testid="recommend-list-item-container">
      <a href="${clip}?lang=en"></a>
      <div><button data-bookmarked="false"><span data-testid="favorite-icon"><svg><path/></svg></span></button></div>
      <button data-tooltip="Like this video" data-liked="false"></button>
    </section>`,
  );
  const save = pick('path')!;
  assert.equal(save.action, 'bookmark');
  assert.equal(save.url, clip);
  assert.ok(save.element === find('[data-bookmarked]'));
  assert.equal(save.followReplacement, true);
  assert.equal(save.active(), false);
  save.element.setAttribute('data-bookmarked', 'true');
  assert.equal(save.active(), true);
  const like = pick('[data-liked]')!;
  assert.equal(like.action, 'like');
  assert.equal(like.active(), false);
  find('[data-liked]').setAttribute('data-liked', 'true');
  assert.equal(like.active(), true);
  find('a').setAttribute('href', '/@sample/video/123');
  assert.equal(like.current?.(), false);
});

test('TikTokで投稿リンクがなくても投稿IDと投稿者が一意なら補い、矛盾時は見送る', (t) => {
  const { pick, find } = fixture(
    t,
    feed,
    `
    <section data-video-id="123456789">
      <a data-testid="video-author-uniqueid" href="/@sample"></a>
      <button aria-label="Save" aria-pressed="false"></button>
    </section>`,
  );
  assert.equal(pick('button')?.url, clip);
  find('section').insertAdjacentHTML('beforeend', '<a data-e2e="video-author-avatar" href="/@other"></a>');
  assert.ok(!pick('button'));
  find('section').insertAdjacentHTML('beforeend', '<a href="/@sample/video/111"></a>');
  assert.ok(!pick('button'));
});

test('TikTokで操作・押下状態・動画IDが競合する場合やコメントの操作は保存しない', (t) => {
  const { pick } = fixture(
    t,
    clip,
    `
    <article data-video-id="123456789">
      <button id="mixed" data-e2e="like-icon" data-testid="favorite-icon" aria-pressed="false"></button>
      <button id="both" aria-pressed="false"><span data-e2e="like-icon"></span><span data-e2e="favorite-icon"></span></button>
      <button id="conflict" aria-label="Like" aria-pressed="false" data-liked="true"></button>
      <button id="reply" data-e2e="like-icon" aria-label="Like this comment" aria-pressed="false"></button>
      <button id="none" data-testid="favorite-icon">12</button>
      <div data-testid="comments"><button id="comment" title="Like" aria-pressed="false"></button></div>
    </article>
    <article data-video-id="123"><button id="other" title="Like" aria-pressed="false"></button></article>`,
  );
  for (const id of ['mixed', 'both', 'conflict', 'reply', 'none', 'comment', 'other'])
    assert.ok(!pick('#' + id), id);
});
