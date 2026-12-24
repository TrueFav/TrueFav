import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { captureHealth, type CaptureRecovery } from '../src/content/capture-health';
import { startSocialCapture } from '../src/content/social';
import { captureOrigins, type CaptureService, type SocialAction } from '../src/lib/social';

function fixture(t: TestContext, site: CaptureService = 'x', path = '/') {
  const win = new Window({ url: captureOrigins[site] + path });
  const doc = win.document as unknown as Document;
  const enabled = new Set<SocialAction>(['like', 'bookmark', 'later']);
  const notices: string[] = [];
  const recoveries: CaptureRecovery[] = [];
  const health = captureHealth(
    doc,
    site,
    (action) => enabled.has(action),
    (recovery) => {
      recoveries.push(recovery);
      notices.push('show');
      return () => {
        notices.push('hide');
      };
    },
  );
  t.after(() => {
    health.stop();
    return win.happyDOM.close();
  });

  // MutationObserverには実際の属性変更を渡し、確定待ちのタイマーだけを進める。
  const schedule = t.mock.method(win, 'setTimeout');
  const clear = t.mock.method(win, 'clearTimeout');
  async function tick(delay = 1600) {
    await new Promise((resolve) => setTimeout(resolve, 15));
    for (const call of schedule.mock.calls.slice()) {
      if (call.arguments[1] !== delay || clear.mock.calls.some((c) => c.arguments[0] === call.result))
        continue;
      const fire = call.arguments[0];
      assert.ok(typeof fire === 'function');
      fire();
    }
  }
  function add(attr = 'aria-label="Like" aria-pressed="false"', parent = 'article') {
    const container = doc.createElement('div');
    container.innerHTML =
      '<' + parent + '><button ' + attr + '><span></span></button></' + parent.split(' ')[0] + '>';
    doc.body.append(container);
    return container.querySelector('button')!;
  }
  function select(button = add()) {
    health.watch(button.querySelector('span')!);
    button.setAttribute('aria-pressed', 'true');
    return button;
  }
  return { win, doc, health, enabled, notices, recoveries, tick, add, select };
}

test('SNSの再描画は同じ投稿の同じ位置にある1ボタンだけを追い、通常保存後の警告は出さない', async (t) => {
  for (const action of ['known', 'handled', 'other', 'ambiguous', 'off', 'cancelled']) {
    const { add, health, tick, recoveries } = fixture(t);
    const button = add();
    button.insertAdjacentHTML('beforebegin', '<header><a href="/sample/status/123">投稿</a></header>');
    const parent = button.parentElement!;
    health.watch(button);
    const live = button.cloneNode(true) as HTMLButtonElement;
    button.replaceWith(live);
    if (action === 'other') parent.querySelector('a')!.href = '/sample/status/124';
    if (action === 'ambiguous') parent.append(live.cloneNode(true));
    await tick(1);
    if (action !== 'off') live.setAttribute('aria-pressed', 'true');
    await tick(1);
    if (action === 'handled') health.handled(live, 'like');
    if (action === 'cancelled') live.setAttribute('aria-pressed', 'false');
    await tick();
    assert.equal(recoveries.length, action === 'known' ? 1 : 0, action);
    if (action === 'known') assert.equal(recoveries[0].candidate(), 'https://x.com/sample/status/123');
  }
});

test('通知からの復旧は選択時と確認時のリンクが一致し、有効な操作が継続している場合だけ候補を返す', async (t) => {
  const { add, select, tick, recoveries, enabled } = fixture(t);
  const button = add();
  button.insertAdjacentHTML(
    'beforebegin',
    '<header><a href="/sample/status/123?ref=private#pos">投稿</a></header>',
  );
  const anchor = button.parentElement!.querySelector('a')!;
  select(button);
  await tick();
  assert.equal(recoveries.length, 1);
  const { action, candidate } = recoveries[0];
  assert.equal(action, 'like');
  assert.equal(candidate(), 'https://x.com/sample/status/123');
  anchor.href = '/other/status/234';
  assert.equal(candidate(), undefined);
  anchor.href = '/sample/status/123';
  enabled.clear();
  assert.equal(candidate(), undefined);
  enabled.add('like');
  button.setAttribute('aria-pressed', 'false');
  assert.equal(candidate(), undefined);
});

test('操作後に同じ枠へ新しい投稿のリンクが現れても、最初に押した投稿とは見なさない', async (t) => {
  const { select, tick, recoveries } = fixture(t);
  const button = select();
  button.insertAdjacentHTML('beforebegin', '<a href="/sample/status/123"><time>昨日</time></a>');
  await tick();
  assert.equal(recoveries[0].candidate(), undefined);
});

test('投稿の特定に失敗しても選択済みへの変化を判定し、同じ操作の回復・期限切れで診断を消す', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(t);
  const button = f.select();
  assert.equal(f.health.refresh(), false);
  await f.tick();
  assert.deepEqual(f.notices, ['show']);
  f.health.handled(button, 'bookmark');
  assert.equal(f.health.refresh(), true);
  f.select();
  await f.tick();
  assert.deepEqual(f.notices, ['show', 'hide']);
  f.health.handled(button, 'like');
  assert.equal(f.health.refresh(), false);
  now += 300_001;
  f.select();
  await f.tick();
  assert.deepEqual(f.notices, ['show', 'hide', 'show']);
  now += 600_001;
  assert.equal(f.health.refresh(), false);
});

test('Xの日本語表示で選択後に件数だけのラベルになった場合と、ブックマークの追加済み表示を区別する', async (t) => {
  const f = fixture(t);
  const like = f.add('aria-label="3件のいいね。いいねする" aria-pressed="false"');
  const bookmark = f.add('aria-label="ブックマーク"');
  f.health.watch(like);
  like.setAttribute('aria-label', '4件のいいね');
  await f.tick();
  assert.equal(f.health.refresh(), false);
  like.setAttribute('aria-pressed', 'true');
  await f.tick();
  assert.equal(f.health.refresh(), true);
  f.health.watch(bookmark);
  bookmark.setAttribute('aria-label', '3件のブックマーク。ブックマークに追加済み');
  await f.tick();
  f.health.handled(like, 'like');
  assert.equal(f.health.refresh(), true);
  f.health.handled(bookmark, 'bookmark');
  assert.equal(f.health.refresh(), false);
});

test('手動保存専用のサイト、解除、対象外、無効な操作、矛盾した状態や件数の変化には反応しない', async (t) => {
  const f = fixture(t);
  f.enabled.delete('bookmark');
  for (const parent of [
    'aside',
    'article hidden',
    'article data-quote',
    'article data-comment-id="1"',
    'article role="menu"',
  ])
    f.select(f.add(undefined, parent));
  for (const attrs of [
    'aria-label="Bookmark"',
    'aria-label="Dislike"',
    'data-testid="bookmark" aria-label="Like"',
    'aria-label="Like" aria-checked="false"',
    'aria-label="Like" disabled',
  ])
    f.select(f.add(attrs + ' aria-pressed="false"'));
  const undo = f.add('aria-pressed="true" aria-label="Unlike"');
  f.health.watch(undo);
  undo.setAttribute('aria-pressed', 'false');
  const count = f.add('aria-label="12 likes. Like"');
  f.health.watch(count);
  count.setAttribute('aria-label', '13 likes. Like');
  const manual = fixture(t, 'instagram');
  manual.select();
  await Promise.all([f.tick(), manual.tick()]);
  assert.equal(f.health.refresh(), false);
  assert.equal(manual.health.refresh(), false);
});

test('操作の取り消し、保存処理への引き渡し、監視の終了、移動後には警告しない', async (t) => {
  const f = fixture(t);
  const rollback = f.select();
  const saved = f.select();
  f.health.handled(saved.querySelector('span')!, 'like');
  f.select().remove();
  const expired = f.add();
  f.health.watch(expired);
  await new Promise((resolve) => setTimeout(resolve, 15));
  rollback.setAttribute('aria-pressed', 'false');
  await f.tick();
  await f.tick(8000);
  expired.setAttribute('aria-pressed', 'true');
  await f.tick();
  f.select();
  f.win.history.pushState({}, '', '/other');
  await f.tick();
  f.select();
  f.enabled.delete('like');
  f.health.refresh();
  f.enabled.add('like');
  await f.tick();
  f.select();
  f.health.stop();
  await f.tick();
  assert.deepEqual(f.notices, []);
  assert.equal(f.health.refresh(), false);
});

test('各SNSでボタンが選択済みになったときだけ、該当する設定に対応した警告を出す', async (t) => {
  const cases: [CaptureService, string, string, string, SocialAction][] = [
    ['x', '/home', 'article', 'data-engagement-action="bookmark"', 'bookmark'],
    ['youtube', '/watch?v=01234567890', 'ytd-watch-metadata', 'aria-label="高評価"', 'like'],
    ['tiktok', '/@example/video/123', 'article', 'aria-label="Favorite"', 'bookmark'],
    ['mastodon', '/home', 'article', 'title="Favorite"', 'like'],
    ['misskey', '/', 'article', 'aria-label="リアクション"', 'like'],
    ['pixiv', '/artworks/123', 'main', 'data-ga4-label="bookmark_button"', 'bookmark'],
    ['niconico', '/watch/sm12', 'main', 'title="あとで見る"', 'later'],
    ['seiga', '/seiga/im12', 'main', 'title="クリップ"', 'bookmark'],
  ];
  await Promise.all(
    cases.map(async ([site, path, parent, attrs, action]) => {
      const f = fixture(t, site, path);
      f.enabled.clear();
      f.enabled.add(action);
      const button = f.add(attrs + ' data-state="off"', parent);
      f.health.watch(button);
      button.setAttribute('data-state', 'on');
      await f.tick();
      assert.equal(f.health.refresh(), true, site);
      f.enabled.clear();
      assert.equal(f.health.refresh(), false, site);
      assert.deepEqual(f.notices, ['show', 'hide'], site);
    }),
  );
});

test('Blueskyで固定リンクが消えた場合、押している間の変化は無視し、確定後にだけ警告する', async (t) => {
  const f = fixture(t, 'bluesky');
  const stop = startSocialCapture(f.doc, {
    health: f.health,
    async save() {
      throw new Error('URLを推測してはいけない');
    },
    saved() {
      assert.fail();
    },
    failed(error) {
      throw error;
    },
  });
  t.after(stop);
  const click = (button: Element) => {
    const event = new f.win.MouseEvent('click', { bubbles: true, button: 0 });
    Object.defineProperty(event, 'isTrusted', { value: true });
    button.dispatchEvent(event as unknown as Event);
  };
  const button = f.add('aria-label="Like" data-testid="likeBtn"');
  click(button);
  button.setAttribute('aria-pressed', 'true');
  await f.tick();
  assert.equal(f.health.refresh(), false);
  button.setAttribute('aria-pressed', 'false');
  click(button);
  button.setAttribute('aria-label', 'Unlike');
  await f.tick();
  assert.deepEqual(f.notices, ['show']);
  assert.equal(f.health.refresh(), true);
});
