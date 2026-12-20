import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { socialTarget, startSocialCapture } from '../src/content/social';
import { socialOrigins } from '../src/lib/social';
import { createBookmark } from '../src/lib/bookmark';

const artwork = socialOrigins.pixiv + '/artworks/101';
const movie = socialOrigins.niconico + '/watch/sm123';
const drawing = socialOrigins.seiga + '/seiga/im456';

function fixture(t: TestContext, url: string) {
  const win = new Window({ url });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  function target(html: string, selector = 'button') {
    doc.body.innerHTML = html;
    const element = doc.querySelector(selector);
    assert.ok(element, html);
    return socialTarget(element);
  }
  return { win, doc, target };
}

test('pixivは計測属性の改名、操作名のアイコンへの移動、文字のない状態表示に対応する', (t) => {
  const { target } = fixture(t, artwork);
  const bookmark = target(
    '<div data-artwork-id="101"><button aria-pressed="false"><span data-testid="bookmark-button"><svg/></span></button></div>',
    'svg',
  );
  assert.equal(bookmark?.action, 'bookmark');
  assert.equal(bookmark.url, artwork);
  assert.equal(bookmark.active(), false);
  bookmark.element.setAttribute('aria-pressed', 'true');
  assert.equal(bookmark.active(), true);

  const like = target('<button data-action="like_button" data-state="off"></button>');
  assert.equal(like?.action, 'like');
  assert.equal(like.active(), false);
  like.element.setAttribute('data-state', 'on');
  assert.equal(like.active(), true);
  like.element.setAttribute('data-liked', 'false');
  assert.equal(like.active(), false);
  assert.equal(target('<button data-bookmarked="false"></button>')?.action, 'bookmark');
  assert.equal(target('<button data-liked="true"></button>')?.active(), true);
});

test('pixivは作品IDや操作の矛盾、関連作品とコメント、解除後に色が残るハートを除外する', (t) => {
  const { target } = fixture(t, artwork);
  for (const html of [
    '<div data-illust-id="102"><button data-artwork-id="101">いいね！</button></div>',
    '<button data-illust-id="101" data-novel-id="101">ブックマーク</button>',
    '<div data-testid="recommend-item"><button data-action="like"></button></div>',
    '<div data-action="comment-list"><button data-bookmarked="false"></button></div>',
    '<button aria-label="ブックマーク" data-testid="like-button"></button>',
    '<button data-liked="false" data-bookmarked="false"></button>',
    '<button aria-label="シェア" data-bookmarked="false"></button>',
  ])
    assert.ok(!target(html), html);
  const removed = target(
    '<button data-action="like" aria-label="いいねを解除しました"><svg fill="#ff4060"/></button>',
  );
  assert.equal(removed?.active(), false);
});

test('pixivのいいねが無効化や描き直しで確定しても、別の作品に替わったボタンは引き継がない', async (t) => {
  const { win, doc } = fixture(t, artwork);
  let click!: (event: unknown) => void;
  const stub = {
    defaultView: win,
    addEventListener(name: string, fn: typeof click) {
      if (name === 'click') click = fn;
    },
    removeEventListener() {},
  } as unknown as Document;
  const saved: string[] = [];
  const stop = startSocialCapture(stub, {
    async save(url, action) {
      assert.equal(url, artwork);
      assert.equal(action, 'like');
      return createBookmark({ url, title: '', text: '' });
    },
    saved(_, element) {
      saved.push(element.id);
    },
    failed(error) {
      assert.fail(String(error));
    },
  });
  t.after(stop);
  doc.body.innerHTML = '<div><button aria-label="いいね！"></button></div>'.repeat(3);
  const [disabled, replaced, other] = doc.querySelectorAll('button');
  for (const target of [disabled, replaced, other]) click({ isTrusted: true, button: 0, target });
  disabled.id = 'disabled';
  disabled.disabled = true;
  replaced.outerHTML = '<button id="replacement" data-testid="like-button" data-liked="true"></button>';
  other.outerHTML = '<button id="other" data-artwork-id="102" aria-label="いいね済み"></button>';
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.deepEqual(saved.sort(), ['disabled', 'replacement']);
});

test('ニコニコ動画は操作名の属性・位置と文言の違いに対応し、別作品や操作の混在は見送る', (t) => {
  const { target } = fixture(t, movie);
  const later = target(
    '<button aria-pressed="false"><span data-testid="watch_later_button"></span></button>',
    'span',
  );
  assert.equal(later?.action, 'later');
  assert.equal(later.url, movie);
  assert.equal(later.active(), false);
  later.element.setAttribute('aria-pressed', 'true');
  assert.equal(later.active(), true);
  later.element.setAttribute('data-video-id', 'sm999');
  assert.equal(later.current?.(), false);
  assert.equal(target('<button data-action="watch-mylist-btn"></button>')?.action, 'bookmark');
  assert.equal(target('<button>マイリストに登録済み</button>')?.active(), true);
  assert.equal(target('<button><i data-anchor="watch-like-button"></i></button>')?.action, 'like');
  for (const html of [
    '<button data-testid="watch-later-button">マイリスト</button>',
    '<button data-anchor="watch-like-button" data-action="mylist-button"></button>',
    '<a href="/watch/sm999"><button>あとで見る</button></a>',
    '<div data-video-id="sm999"><button data-video-id="sm123">いいね！</button></div>',
    '<div data-testid="related-videos"><button>マイリストに追加</button></div>',
  ])
    assert.ok(!target(html), html);
});

test('ニコニコ静画はクリップのクラス変更を補い、他作品やコメントと解除は拾わない', (t) => {
  const { target } = fixture(t, drawing);
  const clip = target(
    '<div data-illust-id="456"><button><span data-action="clip_btn"></span></button></div>',
  );
  assert.equal(clip?.action, 'bookmark');
  assert.equal(clip.url, drawing);
  assert.equal(clip.active(), false);
  clip.element.setAttribute('data-clipped', 'true');
  assert.equal(clip.active(), true);
  clip.element.setAttribute('data-state', 'off');
  assert.equal(clip.active(), false);
  assert.equal(target('<button>このイラストをクリップに追加する</button>')?.action, 'bookmark');
  assert.equal(target('<button>このイラストにいいね！</button>')?.action, 'like');
  for (const html of [
    '<button data-testid="clip-button">いいね！</button>',
    '<button data-illust-id="im457" data-testid="clip-button"></button>',
    '<div data-href="/seiga/im999"><button>クリップする</button></div>',
    '<div data-testid="comment-item"><button>いいね！</button></div>',
    '<button data-testid="clip-button-extra"></button>',
  ])
    assert.ok(!target(html), html);
});
