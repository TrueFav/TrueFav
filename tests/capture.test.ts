import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { extractPost } from '../src/integrations/x/extract';
import { startCapture } from '../src/integrations/x/capture';
import type { CapturedPost, Post } from '../src/lib/types';

const markup = `
<a data-testid="AppTabBar_Profile_Link" href="/myself">プロフィール</a>
<article data-testid="tweet">
  <div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/avatar.jpg"></div>
  <div data-testid="User-Name"><a href="/alice"><span>Alice</span></a><a href="/alice">@alice</a><a href="/alice/status/1900000000000000001"><time datetime="2026-10-30T12:00:00Z">10月30日</time></a></div>
  <div data-testid="tweetText">お気に入り<img alt="🌼" src="https://abs.twimg.com/emoji.svg"><br>記録する <a href="https://example.com/note">example.com</a></div>
  <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/photo.jpg"></div>
  <div role="link" tabindex="0">
    <div data-testid="User-Name"><a href="/bob">Bob</a><a href="/bob/status/1900000000000000002"><time datetime="2026-09-01T00:00:00Z">9月1日</time></a></div>
    <div data-testid="tweetText">引用先は混ぜない</div>
    <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/quote.jpg"></div>
    <button data-testid="like" id="quoted-like">いいね</button>
  </div>
  <button data-testid="like" id="like">いいね</button>
  <button data-testid="bookmark" id="bookmark">ブックマーク</button>
</article>`;

function fixture(url = 'https://x.com/home') {
  const window = new Window({ url });
  window.document.body.innerHTML = markup;
  return { window, document: window.document as unknown as Document };
}

function stored(post: CapturedPost): Post {
  return { ...post, tags: [], savedAt: '2026-10-31T00:00:00Z', updatedAt: '2026-10-31T00:00:00Z' };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// happy-dom の click() はスクリプト操作。利用者のクリックを表す試験イベントだけを区別する。
function userClick(button: Element, mouseButton = 0) {
  const win = button.ownerDocument.defaultView!;
  const event = new win.MouseEvent('click', { bubbles: true, button: mouseButton });
  Object.defineProperty(event, 'isTrusted', { value: true });
  button.dispatchEvent(event);
}

test('extracts primary post, ID string, line breaks and emoji without mixing quoted data', async () => {
  const { document, window } = fixture();
  try {
    const post = extractPost(document.querySelector('article')!);
    assert.equal(post?.id, '1900000000000000001');
    assert.equal(post?.author.name, 'Alice');
    assert.equal(post?.author.handle, 'alice');
    assert.equal(post?.text, 'お気に入り🌼\n記録する example.com');
    assert.deepEqual(post?.media, [{ type: 'image', url: 'https://pbs.twimg.com/photo.jpg' }]);
    assert.deepEqual(post?.links, ['https://example.com/note']);
    assert.equal(post?.postedAt, '2026-10-30T12:00:00.000Z');
  } finally {
    await window.happyDOM.close();
  }
});

test('requires primary status identity and does not fall back to a quoted post', async () => {
  const { document, window } = fixture();
  try {
    document.querySelector('a[href="/alice/status/1900000000000000001"]')!.remove();
    document
      .querySelector('[data-testid="tweetText"] a')!
      .setAttribute('href', 'https://x.com/someone/status/1900000000000000777');
    assert.equal(extractPost(document.querySelector('article')!), null);
  } finally {
    await window.happyDOM.close();
  }
});

test('Xの投稿者名がない時刻リンクは同じ投稿の一意なプロフィールと組み合わせる', async (t) => {
  const { document, window } = fixture();
  t.after(() => window.happyDOM.close());
  const article = document.querySelector('article')!;
  const link = article.querySelector('time')!.closest('a')!;
  for (const href of [
    '/i/web/status/123',
    '/i/status/123?ref=test',
    'https://mobile.twitter.com/i/status/123',
  ]) {
    link.setAttribute('href', href);
    const post = extractPost(article);
    assert.equal(post?.url, 'https://x.com/alice/status/123');
    assert.equal(post.author.name, 'Alice');
  }
  link.setAttribute('href', 'https://example.com/i/web/status/123');
  assert.equal(extractPost(article), null);
  link.setAttribute('href', '/i/web/status/123');
  link.before(Object.assign(document.createElement('a'), { href: '/different' }));
  assert.equal(extractPost(article), null);
  for (const profile of article.querySelectorAll('[data-testid="User-Name"] a:not([href*="/status/"])'))
    profile.remove();
  assert.equal(extractPost(article), null);
});

test('時刻がリンク外なら主投稿と投稿者が一致する一意な写真のURLだけを使う', async (t) => {
  const { document, window } = fixture('https://x.com/other/status/456');
  t.after(() => window.happyDOM.close());
  const article = document.querySelector('article')!;
  const time = article.querySelector('time')!;
  time.closest('a')!.replaceWith(time);
  const photo = article.querySelector('[data-testid="tweetPhoto"]')!;
  const anchor = document.createElement('a');
  photo.before(anchor);
  anchor.append(photo);
  anchor.href = '/other/status/456/photo/1';
  assert.equal(extractPost(article), null);
  anchor.href = '/alice/status/123/photo/1';
  assert.equal(extractPost(article)?.url, 'https://x.com/alice/status/123');
  anchor.insertAdjacentHTML(
    'afterend',
    '<a href="/alice/status/333/photo/2"><div data-testid="tweetPhoto"></div></a>',
  );
  assert.equal(extractPost(article), null);
});

test('captures a full destination exposed on t.co links, falling back to the short URL', async () => {
  const { document, window } = fixture();
  try {
    const link = document.querySelector('[data-testid="tweetText"] a')!;
    const article = document.querySelector('article')!;
    link.setAttribute('href', 'https://t.co/some-link');
    link.setAttribute('title', 'https://example.com/article');
    assert.deepEqual(extractPost(article)?.links, ['https://example.com/article']);
    link.setAttribute('title', 'javascript:alert(1)');
    assert.deepEqual(extractPost(article)?.links, ['https://t.co/some-link']);
  } finally {
    await window.happyDOM.close();
  }
});

test('records visible X labels at their exact offsets even with emoji, repeated labels and hidden spans', async () => {
  const { document, window } = fixture();
  try {
    const body = document.querySelector('[data-testid="tweetText"]')!;
    body.innerHTML = `  <img alt="🌼"><br><a href="https://t.co/a" data-expanded-url="https://example.com/longer?a=1&amp;b=2"><span style="display:none">https://</span>example.com/lo<span>…</span></a>、
      <a href="https://t.co/b" title="https://example.com/lo...">example.com/lo…</a>
      <a href="/hashtag/花">#花</a><a href="javascript:alert(1)">開かない</a>  `;
    const post = extractPost(document.querySelector('article')!)!;
    assert.equal(post.text.startsWith('🌼\nexample.com/lo…、'), true);
    assert.deepEqual(post.links, ['https://example.com/longer?a=1&b=2', 'https://t.co/b']);
    assert.deepEqual(
      post.textLinks?.map((l) => [post.text.slice(l.start, l.end), l.url]),
      [
        ['example.com/lo…', post.links[0]],
        ['example.com/lo…', post.links[1]],
        ['#花', 'https://x.com/hashtag/%E8%8A%B1'],
      ],
    );
  } finally {
    await window.happyDOM.close();
  }
});

test('captures article cards but ignores article cards inside quotes', async () => {
  const { document, window } = fixture();
  try {
    const article = document.querySelector('article')!;
    article.querySelector('[data-testid="tweetText"]')!.remove();
    article.insertAdjacentHTML(
      'beforeend',
      '<div data-testid="card.wrapper"><a href="https://example.org/guide">記事</a></div>',
    );
    article
      .querySelector('[role="link"]')!
      .insertAdjacentHTML(
        'beforeend',
        '<div data-testid="card.wrapper"><a href="https://example.org/quoted">引用</a></div>',
      );
    assert.deepEqual(extractPost(article)?.links, ['https://example.org/guide']);
  } finally {
    await window.happyDOM.close();
  }
});

test('does not preserve executable URLs or ephemeral video URLs', async () => {
  const { document, window } = fixture();
  try {
    const article = document.querySelector('article')!;
    article.querySelector('[data-testid="tweetText"] a')!.setAttribute('href', 'javascript:alert(1)');
    const video = document.createElement('video');
    video.src = 'blob:https://x.com/ephemeral';
    video.setAttribute('poster', 'https://pbs.twimg.com/preview.jpg');
    article.append(video);
    const post = extractPost(article)!;
    assert.deepEqual(post.links, []);
    assert.equal(post.media[0].type, 'video');
    assert.equal(post.media[0].url, post.url);
    assert.equal(post.media[0].previewUrl, 'https://pbs.twimg.com/preview.jpg');
  } finally {
    await window.happyDOM.close();
  }
});

test('a like click only saves after the button changes to unlike and shows the tag prompt', async () => {
  const { document, window } = fixture();
  const posts: CapturedPost[] = [];
  const shown: boolean[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: true, actions: ['like'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved: (_post, _anchor, prompt) => shown.push(prompt),
      failed: (error) => {
        throw error;
      },
    },
    20,
  );
  try {
    const button = document.querySelector<HTMLButtonElement>('#like')!;
    userClick(button);
    await sleep(40);
    assert.equal(posts.length, 0, 'a click alone is not a successful like');
    button.setAttribute('data-testid', 'unlike');
    await sleep(50);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, '1900000000000000001');
    assert.equal(posts[0].source, 'like');
    assert.deepEqual(shown, [true]);
  } finally {
    stop();
    await window.happyDOM.close();
  }
});

test('rapid rollback and quoted-post like buttons do not save the outer post', async () => {
  const { document, window } = fixture();
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: true, actions: ['like'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved: () => {},
      failed: (error) => {
        throw error;
      },
    },
    40,
  );
  try {
    const quoted = document.querySelector<HTMLButtonElement>('#quoted-like')!;
    userClick(quoted);
    quoted.setAttribute('data-testid', 'unlike');
    await sleep(60);
    assert.equal(posts.length, 0);
    const button = document.querySelector<HTMLButtonElement>('#like')!;
    userClick(button);
    button.setAttribute('data-testid', 'unlike');
    await sleep(10);
    button.setAttribute('data-testid', 'like');
    await sleep(70);
    assert.equal(posts.length, 0);
  } finally {
    stop();
    await window.happyDOM.close();
  }
});

test('recycled article identity cannot save the previous post', async () => {
  const { document, window } = fixture();
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: true, actions: ['like'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved: () => {},
      failed: (error) => {
        throw error;
      },
    },
    25,
  );
  try {
    const button = document.querySelector<HTMLButtonElement>('#like')!;
    userClick(button);
    document
      .querySelector('a[href="/alice/status/1900000000000000001"]')!
      .setAttribute('href', '/alice/status/1900000000000000999');
    button.setAttribute('data-testid', 'unlike');
    await sleep(60);
    assert.equal(posts.length, 0);
  } finally {
    stop();
    await window.happyDOM.close();
  }
});

test('bookmark-only X capture ignores likes, removals, rollbacks and quoted posts', async () => {
  const { document, window } = fixture();
  const settings = { captureEnabled: true, tagPromptEnabled: true, actions: ['bookmark' as const] };
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => settings,
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    20,
  );
  const toggle = (id: string, next: string) => {
    const button = document.querySelector<HTMLButtonElement>(id)!;
    userClick(button);
    button.dataset.testid = next;
  };
  try {
    toggle('#like', 'unlike');
    const quoted = document.querySelector<HTMLButtonElement>('#quoted-like')!;
    quoted.dataset.testid = 'bookmark';
    toggle('#quoted-like', 'removeBookmark');
    toggle('#bookmark', 'removeBookmark');
    toggle('#bookmark', 'bookmark');
    await sleep(55);
    assert.equal(posts.length, 0);
    toggle('#bookmark', 'removeBookmark');
    await sleep(55);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].source, 'bookmark');
    assert.equal(posts[0].author.handle, 'alice');
    toggle('#bookmark', 'bookmark');
    await sleep(55);
    assert.equal(posts.length, 1);
    toggle('#bookmark', 'removeBookmark');
    settings.actions = [];
    await sleep(55);
    assert.equal(posts.length, 1);
  } finally {
    stop();
    await window.happyDOM.close();
  }
});

test('X independently tracks like and bookmark changes for the same post', async () => {
  const { document, window } = fixture();
  const actions: string[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like', 'bookmark'] }),
      save: async (post) => {
        actions.push(post.source);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    20,
  );
  try {
    for (const id of ['like', 'bookmark']) {
      const button = document.querySelector<HTMLButtonElement>('#' + id)!;
      userClick(button);
      button.setAttribute('aria-pressed', 'true');
    }
    await sleep(55);
    assert.deepEqual(actions.sort(), ['bookmark', 'like']);
  } finally {
    stop();
    await window.happyDOM.close();
  }
});

test('Xはスクリプトや主ボタン以外のクリック、無効なボタンを保存の根拠にしない', async (t) => {
  const { document, window } = fixture();
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    10,
  );
  t.after(async () => {
    stop();
    await window.happyDOM.close();
  });

  const button = document.querySelector<HTMLButtonElement>('#like')!;
  for (const click of [
    () => button.click(),
    () => userClick(button, 1),
    () => {
      button.setAttribute('aria-disabled', 'true');
      userClick(button);
    },
  ]) {
    click();
    button.dataset.testid = 'unlike';
    await sleep(45);
    assert.equal(posts.length, 0);
    button.dataset.testid = 'like';
  }
});

test('Xは別のボタンでの選択を無視し、押したボタンが描き直されたときは同じ投稿か確かめる', async (t) => {
  const { document, window } = fixture();
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    10,
  );
  t.after(async () => {
    stop();
    await window.happyDOM.close();
  });

  const button = document.querySelector<HTMLButtonElement>('#like')!;
  const copy = document.createElement('button');
  copy.dataset.testid = 'unlike';
  userClick(button);
  button.after(copy);
  await sleep(45);
  assert.equal(posts.length, 0);

  copy.remove();
  userClick(button);
  button.replaceWith(copy);
  await sleep(45);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].id, '1900000000000000001');
});

test('Xは非表示の複製を除外し、複数表示中の候補や非表示の切り替えでは保存しない', async (t) => {
  const { document, window } = fixture();
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like', 'bookmark'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    10,
  );
  t.after(async () => {
    stop();
    await window.happyDOM.close();
  });
  const button = document.getElementById('bookmark')!;
  const twin = document.createElement('button');
  twin.dataset.testid = 'bookmark';
  button.after(twin);
  userClick(button);
  button.dataset.testid = 'removeBookmark';
  await sleep(45);
  assert.equal(posts.length, 0);
  button.dataset.testid = 'bookmark';
  twin.hidden = true;
  userClick(button);
  twin.dataset.testid = 'removeBookmark';
  await sleep(45);
  assert.equal(posts.length, 0);
  const replacement = document.createElement('button');
  replacement.dataset.testid = 'removeBookmark';
  button.replaceWith(replacement);
  await sleep(45);
  assert.deepEqual(
    posts.map((post) => post.source),
    ['bookmark'],
  );
  const like = document.getElementById('like')!;
  like.insertAdjacentHTML('afterend', '<div style="display:none"><button data-testid="like"></button></div>');
  userClick(like);
  like.setAttribute('aria-checked', 'true');
  await sleep(45);
  assert.deepEqual(
    posts.map((post) => post.source),
    ['bookmark', 'like'],
  );
});

test('Xのボタン名を使う場合も、件数・解除・メニューや引用内の操作だけでは取り込まない', async (t) => {
  const { document, window } = fixture();
  const actions: string[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like', 'bookmark'] }),
      save: async (post) => {
        actions.push(post.source);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    10,
  );
  t.after(async () => {
    stop();
    await window.happyDOM.close();
  });
  const article = document.querySelector('article')!;
  article.removeAttribute('data-testid');
  const toggle = (button: Element, before: string, after: string) => {
    button.removeAttribute('data-testid');
    button.setAttribute('aria-label', before);
    userClick(button);
    button.setAttribute('aria-label', after);
  };
  const like = document.getElementById('like')!;
  const bookmark = document.getElementById('bookmark')!;
  toggle(like, '1件のいいね。いいねする', '2件のいいね。いいねする');
  toggle(bookmark, '2件のブックマーク。ブックマークに追加済み', 'ブックマーク');
  toggle(document.getElementById('quoted-like')!, 'Like', 'Unlike');
  article.insertAdjacentHTML('afterbegin', '<div role="menu"><button></button></div>');
  toggle(article.querySelector('[role="menu"] button')!, 'Bookmark', 'Remove Bookmark');
  await sleep(55);
  assert.deepEqual(actions, []);
  toggle(like, '2 Likes. Like', '3 Likes. Unlike');
  toggle(bookmark, 'ブックマーク', '3件のブックマーク。ブックマークに追加済み');
  await sleep(55);
  assert.deepEqual(actions.sort(), ['bookmark', 'like']);
});

test('X cannot capture existing or newly loaded likes without a click', async () => {
  const { document, window } = fixture('https://x.com/myself/likes');
  document.querySelector('#like')!.setAttribute('data-testid', 'unlike');
  const posts: CapturedPost[] = [];
  let prompts = 0;
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: true, actions: ['like'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved: () => {
        prompts++;
      },
      failed: (error) => {
        throw error;
      },
    },
    20,
  );
  try {
    await sleep(320);
    assert.equal(posts.length, 0);
    const next = document.querySelector('article')!.cloneNode(true) as HTMLElement;
    next.querySelector('a[href*="/status/"]')!.setAttribute('href', '/alice/status/1900000000000000003');
    document.body.append(next);
    document.dispatchEvent(new window.Event('scroll') as unknown as Event);
    await sleep(320);
    assert.equal(posts.length, 0);
    assert.equal(prompts, 0);
  } finally {
    stop();
    await window.happyDOM.close();
  }
});

test('Xでdata-testidがなくても主投稿のいいねとブックマークだけを保存する', async (t) => {
  const { document, window } = fixture();
  document.body.innerHTML = `
    <section role="group"><article>
      <a href="/alice"><img alt="" src="https://pbs.twimg.com/avatar.jpg"></a>
      <a href="/alice">Alice</a><a href="/alice">@alice</a>
      <a href="/alice/status/123"><time datetime="2026-10-30T03:00:00Z">1時間</time></a>
      <div dir="auto" lang="ja">主投稿の本文</div>
      <div role="link" tabindex="0">
        <a href="/bob">Bob</a>
        <a href="/bob/status/456"><time datetime="2026-10-30T02:00:00Z">2時間</time></a>
        <div dir="auto" lang="ja">引用元の本文</div>
        <div role="group">
          <button id="quoted" aria-label="0件のいいね。いいねする" aria-pressed="false"></button>
        </div>
      </div>
      <div role="group" aria-label="1件の返信、2件のいいね">
        <button id="like" aria-label="2件のいいね。いいねする" aria-pressed="false"></button>
        <button id="bookmark" aria-label="ブックマーク" aria-pressed="false"></button>
      </div>
    </article></section>`;
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like', 'bookmark'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    10,
  );
  t.after(async () => {
    stop();
    await window.happyDOM.close();
  });

  const toggle = (id: string, pressed: boolean, label: string) => {
    const button = document.getElementById(id)!;
    userClick(button);
    button.setAttribute('aria-pressed', String(pressed));
    button.setAttribute('aria-label', label);
  };
  toggle('quoted', true, '1件のいいね');
  await sleep(45);
  assert.equal(posts.length, 0, '引用元の操作は保存しない');

  toggle('like', true, '3件のいいね');
  toggle('bookmark', true, '1件のブックマーク。ブックマークに追加済み');
  await sleep(45);
  assert.deepEqual(posts.map((post) => post.source).sort(), ['bookmark', 'like']);
  for (const post of posts) {
    assert.equal(post.id, '123');
    assert.equal(post.url, 'https://x.com/alice/status/123');
    assert.equal(post.author.handle, 'alice');
    assert.equal(post.author.name, 'Alice');
    assert.equal(post.text, '主投稿の本文');
  }

  toggle('like', false, '2件のいいね。いいねする');
  toggle('bookmark', false, 'ブックマーク');
  await sleep(45);
  assert.equal(posts.length, 2, '解除は保存しない');

  document
    .querySelector('a[href="/alice/status/123"]')!
    .insertAdjacentHTML(
      'afterend',
      '<a href="/alice/status/789"><time datetime="2026-10-30T03:10:00Z">50分</time></a>',
    );
  toggle('like', true, '3件のいいね');
  await sleep(45);
  assert.equal(posts.length, 2, '同じ投稿者でも主投稿の時刻リンクが競合したら保存しない');
});

test('Xの時刻要素がない一覧で、投稿のリンクと操作の種類を照合して保存する', async (t) => {
  const { document, window } = fixture();
  const timeline = `
    <div role="article" data-href="/alice/status/123">
      <a aria-hidden="true" href="/alice/status/123"></a>
      <article role="none">
        <a href="/alice">Alice</a><a href="/alice">@alice</a>
        <span><a id="base-ui-stamp" href="/alice/status/123">1時間</a></span>
        <div lang="ja" dir="auto">時刻リンクのある投稿</div>
        <div role="group" aria-label="2 réponses, 3 mentions J’aime">
          <div data-engagement-action="like">
            <button id="base-ui-like" aria-pressed="false" aria-label="J’aime"></button>
          </div>
          <div data-engagement-action="bookmark">
            <button id="base-ui-bookmark" aria-pressed="false" aria-label="Ajouter aux signets"></button>
          </div>
        </div>
      </article>
    </div>`;
  const posts: CapturedPost[] = [];
  const stop = startCapture(
    document,
    {
      settings: () => ({ captureEnabled: true, tagPromptEnabled: false, actions: ['like', 'bookmark'] }),
      save: async (post) => {
        posts.push(post);
        return stored(post);
      },
      saved() {},
      failed(error) {
        throw error;
      },
    },
    10,
  );
  t.after(async () => {
    stop();
    await window.happyDOM.close();
  });

  document.body.innerHTML = timeline;
  const like = document.getElementById('base-ui-like')!;
  userClick(like);
  like.setAttribute('aria-label', '4 mentions J’aime');
  await sleep(45);
  assert.equal(posts.length, 0, '件数の変化だけでは選択したとみなさない');

  userClick(like);
  like.setAttribute('aria-pressed', 'true');
  const bookmark = document.getElementById('base-ui-bookmark')!;
  userClick(bookmark);
  const replacement = bookmark.cloneNode(true) as Element;
  replacement.setAttribute('aria-label', 'Retirer des signets');
  replacement.setAttribute('aria-pressed', 'true');
  bookmark.replaceWith(replacement);
  await sleep(45);
  assert.deepEqual(posts.map((post) => post.source).sort(), ['bookmark', 'like']);
  for (const post of posts) {
    assert.equal(post.url, 'https://x.com/alice/status/123');
    assert.equal(post.author.handle, 'alice');
    assert.equal(post.text, '時刻リンクのある投稿');
  }

  // 一覧のコンテナに残ったリンクを、再描画中の別の投稿に使わない。
  document.body.innerHTML = timeline;
  document.getElementById('base-ui-stamp')!.setAttribute('href', '/alice/status/789');
  const mismatch = document.getElementById('base-ui-like')!;
  userClick(mismatch);
  mismatch.setAttribute('aria-pressed', 'true');
  await sleep(45);
  assert.equal(posts.length, 2, 'data-hrefと時刻リンクが異なる');

  document.body.innerHTML = timeline;
  document.getElementById('base-ui-stamp')!.parentElement!.outerHTML = `
    <div role="link" tabindex="0">
      <a href="/bob">Bob</a>
      <span><a id="base-ui-quoted" href="/bob/status/456">2時間</a></span>
    </div>`;
  const quoted = document.getElementById('base-ui-bookmark')!;
  userClick(quoted);
  quoted.setAttribute('aria-pressed', 'true');
  await sleep(45);
  assert.equal(posts.length, 2, '時刻リンクが引用先にしかない');
});

test('Xの単独投稿で時刻の文字を直接含む現在ページのリンクを識別する', async (t) => {
  const { document, window } = fixture('https://x.com/alice/status/123');
  t.after(() => window.happyDOM.close());
  document.body.innerHTML = `
    <article>
      <a href="/alice">Alice</a><a href="/alice">@alice</a>
      <div lang="ja" dir="auto">単独表示した投稿</div>
      <a href="/alice/status/123/photo/1"><img src="https://pbs.twimg.com/media/own.jpg"></a>
      <a href="/alice/status/456/photo/1"><img src="https://pbs.twimg.com/media/other.jpg"></a>
      <a id="base-ui-current" aria-current="page" href="/alice/status/123">午後3:00 · 2026年12月20日</a>
    </article>`;
  const post = extractPost(document.querySelector('article')!);
  assert.equal(post?.url, 'https://x.com/alice/status/123');
  assert.equal(post.author.handle, 'alice');
  assert.equal(post.text, '単独表示した投稿');
  assert.deepEqual(post.media, [{ type: 'image', url: 'https://pbs.twimg.com/media/own.jpg' }]);
});
