import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { socialTarget, startSocialCapture } from '../src/content/social';
import { createBookmark } from '../src/lib/bookmark';
import { favoriteResult, watchMisskeyFavorites } from '../src/integrations/misskey/capture';
import {
  socialOrigins,
  socialLabel,
  socialSource,
  socialLink,
  misskeyOrigin,
  networkForOrigin,
} from '../src/lib/social';
import { readPublicPost, verifyMisskey } from '../src/lib/social-api';
import { filterPosts } from '../src/lib/query';
import {
  listPending,
  listPosts,
  markSynced,
  removePosts,
  saveBookmark,
  updateMemo,
  updateTags,
} from '../src/lib/repository';
import { fillSavedSocialPost } from '../src/integrations/revisit/post';
import { parseImport, exportCSV, exportJSON } from '../src/lib/transfer';

const { bluesky, misskey } = socialOrigins;
const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const post = bluesky + '/profile/alice.example/post/3abcxy2';
const server = 'https://social.example';
const note = server + '/notes/9npABC123';
const createdAt = '2026-11-15T05:00:00.000Z';

test('SNS links use exact origins, item paths, and explicit custom Misskey registrations', () => {
  assert.equal(socialLink(bluesky, post + '?ref=foo#like'), post);
  assert.equal(socialLink(bluesky, post.replace('alice.example', did)), post.replace('alice.example', did));
  assert.equal(socialLink(misskey, misskey + '/notes/id9/?x=y'), misskey + '/notes/id9');
  for (const path of [
    '/profile/alice.example',
    '/profile/bad/post/abc',
    '/profile/alice.example/post/3abcxy2/likes',
    '/saved',
    '/profile/foo.example/post/%2f',
  ]) {
    assert.equal(socialLink(bluesky, bluesky + path), undefined);
  }
  assert.equal(socialLink(server, note), undefined);
  assert.equal(socialLink(server, note, 'misskey'), note);
  assert.equal(socialLink(server, misskey + '/notes/abc', 'misskey'), undefined);
  assert.equal(socialLink(server, note + '/reactions', 'misskey'), undefined);
  assert.equal(socialSource('broken', ['like']), undefined);
  assert.equal(socialSource(note, ['like']), undefined);
  assert.equal(socialSource(post, ['like'], { network: 'misskey' })?.network, 'bluesky');
  assert.equal(socialSource(note, ['like'], { network: 'misskey' })?.network, 'misskey');
  assert.equal(misskeyOrigin('Social.Example/'), server);
  assert.equal(misskeyOrigin(server), server);
  for (const invalid of [
    'http://social.example',
    'https://a@social.example',
    'x.com',
    'bsky.app',
    'www.youtube.com',
    '*.example',
    'social.example:443',
    'localhost',
    '127.0.0.1',
    'social.example/notes/x',
    'a.example?q=x',
  ]) {
    assert.equal(misskeyOrigin(invalid), undefined, invalid);
  }
  assert.equal(networkForOrigin(server), undefined);
  assert.equal(networkForOrigin(server, 'misskey'), 'misskey');
});

test('Bluesky recognizes feed, thread and saved-post controls, checks the same item after a re-render', async () => {
  const win = new Window({ url: bluesky });
  try {
    const body = win.document.body;
    const target = (selector: string) => socialTarget(body.querySelector(selector) as unknown as Element);
    body.innerHTML =
      '<div data-testid="feedItem-by-alice.example"><a href="/profile/other.example/post/3other">引用</a>' +
      '<a title="昨日" href="/profile/alice.example/post/3abcxy2"></a><button data-testid="likeBtn" aria-label="いいねする（2件のいいね）"><span>+</span></button>' +
      '<button data-testid="postBookmarkBtn" aria-label="保存済投稿へ追加"></button></div>';
    body.querySelector('button')!.setAttribute('aria-pressed', 'true');
    const like = target('span')!,
      save = target('[data-testid="postBookmarkBtn"]')!;
    assert.equal(like.url, post);
    assert.equal(like.action, 'like');
    assert.equal(like.active(), false);
    like.element.setAttribute('aria-pressed', 'false');
    like.element.setAttribute('aria-label', 'いいねを外す（3件のいいね）');
    assert.equal(like.active(), true);
    assert.equal(save.action, 'bookmark');
    assert.equal(save.active(), false);
    save.element.setAttribute('aria-label', '保存済投稿から削除');
    assert.equal(save.active(), true);
    body.querySelector('a[title]')!.setAttribute('href', '/profile/alice.example/post/3other');
    assert.equal(save.current?.(), false);
    win.happyDOM.setURL(post);
    body.innerHTML =
      '<div data-testid="postThreadItem-by-alice.example"><button data-testid="likeBtn" aria-label="Like (2 likes)"></button></div>';
    assert.equal(target('button')?.url, post);
    body.querySelector('div')!.setAttribute('data-testid', 'postThreadItem-by-other.example');
    assert.equal(target('button'), undefined);
    body.innerHTML =
      '<a data-testid="feedItem-by-reply.example" href="/profile/reply.example/post/3reply"><button data-testid="likeBtn" aria-label="Like (0 likes)" aria-pressed="false"></button></a>';
    assert.equal(target('button')?.url, bluesky + '/profile/reply.example/post/3reply');
    body.innerHTML = '<button data-testid="likeBtn" aria-pressed="false"></button>';
    assert.equal(target('button'), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

// The feed wrapper is a div with role=link, and the timestamp's full date
// is exposed as an accessible name. Neither element has a title attribute.
const feedCard = `
  <div role="link" data-testid="feedItem-by-alice.example">
    <div><a href="/profile/alice.example">Alice</a>
      <a role="link" aria-label="2026年12月14日 3:56" href="/profile/alice.example/post/3abcxy2"><span>4時間</span></a>
    </div>
    <div data-testid="contentHider-post">
      <div data-testid="postText"><a aria-label="自分の過去の投稿" href="/profile/alice.example/post/3older">以前の投稿</a></div>
    </div>
    <div>
      <button role="button" data-testid="likeBtn" aria-label="いいねする（54件のいいね）" aria-pressed="false"><svg><path/></svg></button>
      <button role="button" data-testid="postBookmarkBtn" aria-label="保存済投稿へ追加" aria-pressed="false"></button>
    </div>
  </div>`;

test('Bluesky feed uses the accessible timestamp for likes and saves, never a link in the post or quote', async () => {
  const win = new Window({ url: bluesky + '/profile/feeds.example/feed/discover' });
  try {
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = feedCard;
    const quote = doc.createElement('a');
    quote.href = '/profile/alice.example/post/3quote';
    quote.title = '昨日';
    doc.querySelector('[data-testid="contentHider-post"]')!.append(quote);
    const like = socialTarget(doc.querySelector('path')!);
    const save = socialTarget(doc.querySelector('[data-testid="postBookmarkBtn"]')!);
    assert.equal(like?.url, post);
    assert.equal(like?.action, 'like');
    assert.equal(save?.url, post);
    assert.equal(save?.action, 'bookmark');
    const timestamp = doc.querySelector('a[role="link"]')!;
    timestamp.setAttribute('href', '/profile/alice.example/post/3next');
    assert.equal(like?.current?.(), false);
    timestamp.remove();
    assert.equal(socialTarget(doc.querySelector('button')!), undefined);
    // A same-author reply must never inherit the expanded post's URL.
    win.happyDOM.setURL(post);
    const reply = doc.querySelector('div[role="link"]')!;
    reply.setAttribute('data-testid', 'postThreadItem-by-alice.example');
    assert.equal(socialTarget(doc.querySelector('button')!), undefined);
    reply.prepend(timestamp);
    assert.equal(
      socialTarget(doc.querySelector('button')!)?.url,
      bluesky + '/profile/alice.example/post/3next',
    );
  } finally {
    await win.happyDOM.close();
  }
});

test('Blueskyの展開した投稿ではリポスト・引用・いいねの一覧リンクを投稿の固定リンクと区別する', async () => {
  const win = new Window({ url: post + '?ref=thread' });
  try {
    const doc = win.document as unknown as Document;
    const path = new URL(post).pathname;
    doc.body.innerHTML = `
      <div data-testid="postThreadItem-by-alice.example">
        <div data-testid="quotePost"><a title="引用" href="${path}other"></a></div>
        <a aria-label="リポスト" href="${path}/reposted-by"></a>
        <a aria-label="引用" href="${path}/quotes"></a>
        <a aria-label="いいね" href="${path}/liked-by"></a>
        <button data-testid="likeBtn" aria-label="いいねする（1,245件のいいね）"></button>
        <button data-testid="postBookmarkBtn" aria-label="保存済投稿へ追加"></button>
      </div>`;
    const button = doc.querySelector('[data-testid="postBookmarkBtn"]')!;
    const save = socialTarget(button);
    assert.equal(save?.url, post);
    assert.equal(save.action, 'bookmark');
    assert.equal(socialTarget(doc.querySelector('[data-testid="likeBtn"]')!)?.url, post);
    button.setAttribute('aria-label', '保存済投稿から削除');
    assert.equal(save.active(), true);
    assert.equal(save.current?.(), true);

    const item = doc.querySelector('div')!;
    doc.querySelector('[data-testid="quotePost"]')!.append(button);
    assert.equal(socialTarget(button), undefined);
    assert.equal(save.current?.(), false);
    item.append(button);

    // 同じ投稿者の次の投稿に遷移しても、前の投稿のボタンを使わない。
    win.happyDOM.setURL(post + 'next');
    assert.equal(save.current?.(), false);
    assert.equal(socialTarget(button), undefined);
    win.happyDOM.setURL(post);
    const link = doc.querySelector('a[aria-label="引用"]')!;
    for (const href of [
      path + 'other/quotes',
      'https://other.example' + path + '/quotes',
      path + '/unknown',
    ]) {
      link.setAttribute('href', href);
      assert.equal(socialTarget(button), undefined, href);
    }

    // 返信やフィードのカードには、開いている投稿のURLを代用しない。
    link.setAttribute('href', path + '/quotes');
    item.setAttribute('role', 'link');
    assert.equal(socialTarget(button), undefined);
    item.removeAttribute('role');
    item.setAttribute('data-testid', 'feedItem-by-alice.example');
    assert.equal(socialTarget(button), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

const noteHtml =
  '<article><div><header><a href="/notes/9npABC123">time</a></header><a href="/notes/other">quote</a>' +
  '<div><button class="_button"><span>1</span></button></div><footer><button><i class="ti ti-plus"></i></button>' +
  '<button><i class="ti ti-dots"></i></button></footer></div></article>';
test('Misskey reacts only to the selected note and waits for the viewer reaction, including existing chips', async () => {
  const win = new Window({ url: server });
  try {
    const body = win.document.body;
    const target = (selector: string) =>
      socialTarget(body.querySelector(selector) as unknown as Element, undefined, 'misskey');
    body.innerHTML = noteHtml;
    // 同じHTMLでも、独自ドメインの連携先が未確定なら判定しない。
    assert.equal(socialTarget(body.querySelector('.ti-plus') as unknown as Element), undefined);
    const like = target('.ti-plus')!;
    assert.equal(like.url, note);
    assert.equal(like.active(), false);
    assert.equal(target('.ti-dots'), undefined);
    assert.equal(target('span')?.url, note);
    body.querySelector('.ti-plus')!.className = 'ti ti-minus';
    assert.equal(like.active(), true);
    body.querySelector('header a')!.setAttribute('href', '/notes/changed');
    assert.equal(like.current?.(), false);
    body.innerHTML =
      '<article><header></header><footer><div><a href="/notes/9npABC123">time</a></div><button><i class="ti ti-heart"></i></button></footer></article>';
    const heart = target('i')!;
    assert.equal(heart.url, note);
    body.querySelector('i')!.className = 'ti ti-heart-filled';
    assert.equal(heart.active(), true);
  } finally {
    await win.happyDOM.close();
  }
});

test('capture waits for confirmed state and skips synthetic clicks, undo, and recycled timeline cards', async () => {
  const win = new Window({ url: bluesky });
  const doc = win.document as unknown as Document;
  const actions: string[] = [];
  let click!: (event: unknown) => void;
  const events = {
    defaultView: win,
    addEventListener: (type: string, fn: typeof click) => {
      if (type === 'click') click = fn;
    },
    removeEventListener: () => {},
  } as unknown as Document;
  const stop = startSocialCapture(events, {
    async save(url, action) {
      actions.push(action + ' ' + url);
      return createBookmark({ url, title: '', text: '' });
    },
    saved() {},
    failed(error) {
      throw error;
    },
  });
  try {
    for (const state of ['confirmed', 'synthetic', 'undo', 'recycled', 'unchanged']) {
      const item = doc.createElement('div');
      item.innerHTML = feedCard;
      doc.body.append(item);
      const target = item.querySelector('button')!;
      click({ isTrusted: state !== 'synthetic', button: 0, target: target.querySelector('path') });
      target.setAttribute('aria-pressed', 'false');
      if (state !== 'unchanged') target.setAttribute('aria-label', 'いいねを外す（55件のいいね）');
      await Promise.resolve();
      if (state === 'recycled') item.querySelector('a[role="link"]')!.setAttribute('href', post + '2');
      if (state === 'undo') {
        click({ isTrusted: true, button: 0, target });
        target.setAttribute('aria-label', 'いいねする（54件のいいね）');
      }
    }
    assert.deepEqual(actions, []);
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.deepEqual(actions, ['like ' + post]);
  } finally {
    stop();
    await win.happyDOM.close();
  }
});

test('Misskey Favorites require an explicit note menu and a fresh, successful create result on that origin', async () => {
  const entry = (status: number, name = server + '/api/notes/favorites/create', time = 12) =>
    ({ name, startTime: time, responseStatus: status }) as PerformanceResourceTiming;
  assert.equal(favoriteResult(entry(204), server, 10), true);
  assert.equal(favoriteResult(entry(403), server, 10), false);
  assert.equal(favoriteResult(entry(204, undefined, 2), server, 10), undefined);
  assert.equal(favoriteResult(entry(204), misskey, 10), undefined);
  assert.equal(favoriteResult(entry(204, server + '/api/notes/favorites/delete'), server, 10), undefined);
  const win = new Window({ url: server });
  try {
    const doc = win.document as unknown as Document;
    doc.body.innerHTML =
      noteHtml + '<div role="menu"><button role="menuitem"><i class="ti ti-star"></i></button></div>';
    const events = new Map<string, (event: unknown) => void>();
    let notify: ((list: unknown) => void) | undefined;
    const saved: string[] = [];
    const stubDoc = {
      defaultView: win,
      addEventListener: (key: string, cb: (e: unknown) => void) => events.set(key, cb),
      removeEventListener: (key: string) => events.delete(key),
    } as unknown as Document;
    Object.defineProperty(win, 'PerformanceObserver', {
      value: class {
        constructor(cb: (list: unknown) => void) {
          notify = cb;
        }
        observe() {}
        disconnect() {
          notify = undefined;
        }
      },
    });
    const stop = watchMisskeyFavorites(stubDoc, (url) => saved.push(url));
    const fire = (key: string, selector: string, trusted = true) =>
      events.get(key)!({ button: 0, isTrusted: trusted, target: doc.querySelector(selector) });
    fire('click', '.ti-star');
    assert.equal(notify, undefined);
    fire('mousedown', '.ti-dots', false);
    fire('click', '.ti-star');
    assert.equal(notify, undefined);
    for (const status of [403, 204]) {
      fire('mousedown', '.ti-dots');
      fire('mousedown', '.ti-star');
      fire('click', '.ti-star');
      assert.equal(saved.length, 0);
      (notify as unknown as (list: unknown) => void)({
        getEntries: () => [entry(status, undefined, Number.MAX_SAFE_INTEGER)],
      });
    }
    assert.deepEqual(saved, [note]);
    stop();
    assert.equal(events.size, 0);
  } finally {
    await win.happyDOM.close();
  }
});

test('Blueskyの匿名取得では投稿者と対象の投稿の非ログイン表示設定を尊重する', async (t) => {
  const link = post.replace('alice.example', did);
  const uri = 'at://' + did + '/app.bsky.feed.post/3abcxy2';
  const label = { src: did, uri: did, val: '!no-unauthenticated', cts: createdAt };
  const view = {
    uri,
    author: { did, handle: 'alice.example', displayName: 'ありす', labels: [label] as unknown[] },
    record: { $type: 'app.bsky.feed.post', text: '対象の投稿', createdAt },
    labels: [] as unknown[],
    embed: { record: { author: { labels: [label] }, value: { text: '引用先' } } },
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ posts: [view] }));

  assert.equal(await readPublicPost(link, 'bluesky'), undefined);
  view.author.labels = [{ val: 'example' }, { ...label, exp: '2999-01-01T00:00:00Z' }];
  assert.equal(await readPublicPost(link, 'bluesky'), undefined);
  view.author.labels = [{ ...label, exp: '0' }];
  assert.equal(await readPublicPost(link, 'bluesky'), undefined);
  view.author.labels = [];
  view.labels = [{ ...label, uri }];
  assert.equal(await readPublicPost(link, 'bluesky'), undefined);

  // 引用先の指定は親の投稿には適用せず、引用先の本文も取り込まない。
  view.labels = [];
  for (const labels of [
    [],
    [{ val: 'example' }],
    [{ ...label, neg: true }],
    [{ ...label, exp: '2000-01-01T00:00:00Z' }],
  ]) {
    view.author.labels = labels;
    assert.deepEqual(await readPublicPost(link, 'bluesky'), {
      author: { name: 'ありす', handle: 'alice.example' },
      text: '対象の投稿',
      postedAt: createdAt,
    });
  }
});

test('Blueskyの表示制限後の再保存は、以前の本文と手入力を残して操作履歴だけを追加する', async (t) => {
  const url = bluesky + '/profile/alice.example/post/3changed';
  const uri = 'at://' + did + '/app.bsky.feed.post/3changed';
  const view = {
    uri,
    author: { did, handle: 'alice.example', displayName: '公開時の投稿者' },
    record: { $type: 'app.bsky.feed.post', text: '公開時の本文', createdAt },
    labels: [] as { val: string; uri: string }[],
  };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const params = new URL(input).searchParams;
    calls.push(params.toString());
    return Response.json(params.has('handle') ? { did } : { posts: [view] });
  });
  const capture = async (action: 'like' | 'bookmark') => {
    const result = await readPublicPost(url, 'bluesky');
    return saveBookmark(
      { url, title: '', text: result?.text ?? '', postedAt: result?.postedAt },
      'capture',
      undefined,
      action,
      { network: 'bluesky', author: result?.author },
    );
  };
  const first = await capture('like');
  t.after(() => removePosts([first.id]));
  assert.equal(first.text, '公開時の本文');
  assert.equal(first.social?.author?.name, '公開時の投稿者');
  assert.equal(first.postedAt, createdAt);
  const edited = await saveBookmark({ ...first, authorOverride: '手入力の名前', memo: '自分のメモ' }, 'edit');

  // APIが別の内容を返しても、対象の投稿に表示制限が付いた後は補完しない。
  view.labels.push({ val: '!no-unauthenticated', uri });
  view.author.displayName = '制限後の名前';
  view.record.text = '制限後の本文';
  view.record.createdAt = '2026-12-01T10:00:00.000Z';
  const again = await capture('bookmark');
  const lookup = ['handle=alice.example', 'uris=' + encodeURIComponent(uri)];
  assert.deepEqual(calls, [...lookup, ...lookup]);
  assert.deepEqual(again, {
    ...edited,
    updatedAt: again.updatedAt,
    social: { ...first.social, actions: ['like', 'bookmark'] },
  });
});

test('Bluesky reads only one matching public post without credentials and tolerates unavailable metadata', async (t) => {
  const calls: URL[] = [];
  const uri = 'at://' + did + '/app.bsky.feed.post/3abcxy2';
  const view = {
    uri,
    author: { did, handle: 'alice.example', displayName: 'ありす' },
    record: { $type: 'app.bsky.feed.post', text: '海の向こう', createdAt },
  };
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    calls.push(url);
    assert.equal(url.origin, 'https://public.api.bsky.app');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    if (url.pathname.endsWith('resolveHandle')) return Response.json({ did });
    assert.deepEqual(url.searchParams.getAll('uris'), [uri]);
    return Response.json({ posts: [view] });
  });
  assert.deepEqual(await readPublicPost(post, 'bluesky'), {
    author: { name: 'ありす', handle: 'alice.example' },
    text: '海の向こう',
    postedAt: createdAt,
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].searchParams.get('handle'), 'alice.example');
  view.uri += 'wrong';
  assert.equal(await readPublicPost(post.replace('alice.example', did), 'bluesky'), undefined);
  assert.equal(await readPublicPost(note, 'bluesky'), undefined);
  assert.equal(calls.length, 3);
});

test('Misskey accepts anonymously visible public and home notes, excludes hidden, restricted and unrelated notes', async (t) => {
  const received = {
    id: '9npABC123',
    visibility: 'public',
    text: '野鳥',
    cw: '散歩',
    user: { username: 'tori', host: 'remote.example', name: '鳥' },
    createdAt,
    isHidden: false,
    renote: { text: '引用先' },
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'POST');
    if (url === server + '/api/meta') return Response.json({ uri: server, version: '1.0', langs: ['ja'] });
    assert.equal(url, server + '/api/notes/show');
    assert.deepEqual(JSON.parse(String(init.body)), { noteId: received.id });
    return Response.json(received);
  });
  assert.ok(await verifyMisskey(server));
  assert.equal(await verifyMisskey('https://other.example'), false);
  for (const visibility of ['public', 'home']) {
    received.visibility = visibility;
    received.isHidden = false;
    assert.deepEqual(await readPublicPost(note, 'misskey'), {
      text: '散歩\n野鳥',
      author: { name: '鳥', handle: 'tori@remote.example' },
      postedAt: createdAt,
    });
    received.isHidden = true;
    assert.equal(await readPublicPost(note, 'misskey'), undefined);
  }
  received.isHidden = false;
  for (const visibility of ['followers', 'specified', 'private', '']) {
    received.visibility = visibility;
    assert.equal(await readPublicPost(note, 'misskey'), undefined);
  }
  received.visibility = 'public';
  assert.equal(await readPublicPost(server + '/notes/other', 'misskey'), undefined);
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline');
  });
  assert.equal(await readPublicPost(note, 'misskey'), undefined);
  assert.equal(await readPublicPost(post, 'bluesky'), undefined);
});

test('Misskey revisit completes a link-only card once without changing personal data, and queues it for sync', async (t) => {
  const url = misskey + '/notes/fixturehome';
  const signal = new AbortController().signal;
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (href: string, init: RequestInit) => {
    requests++;
    assert.equal(href, misskey + '/api/notes/show');
    assert.equal(init.credentials, 'omit');
    assert.deepEqual(JSON.parse(String(init.body)), { noteId: 'fixturehome' });
    return Response.json({
      id: 'fixturehome',
      visibility: 'home',
      user: { username: 'tester' },
      text: 'テスト本文',
      createdAt,
    });
  });
  const load = () => readPublicPost(url, 'misskey', signal);
  await fillSavedSocialPost(url, load, signal);
  const first = await saveBookmark(
    { url, title: '入力したタイトル', text: '', memo: '自分のメモ' },
    'capture',
    undefined,
    'like',
  );
  await updateTags([first.id], ['あとで見る']);
  const stored = async () => (await listPosts()).find((p) => p.id === first.id);
  await markSynced(first.id, (await stored())!.updatedAt);
  assert.equal(requests, 0);
  await fillSavedSocialPost(url, load, signal);
  const updated = await stored();
  assert.ok(updated?.kind === 'bookmark');
  assert.equal(updated.savedAt, first.savedAt);
  assert.equal(updated.memo, first.memo);
  assert.equal(updated.title, first.title);
  assert.deepEqual(updated.tags, ['あとで見る']);
  assert.deepEqual(updated.social?.actions, ['like']);
  assert.equal(updated.postedAt, createdAt);
  assert.equal(filterPosts([updated], { text: 'テスト本文 @tester@misskey.io' }).length, 1);
  assert.ok((await listPending()).some((p) => p.id === first.id && p.updatedAt === updated.updatedAt));
  await fillSavedSocialPost(url, load, signal);
  await saveBookmark({ ...updated, text: '' }, 'edit');
  await fillSavedSocialPost(url, load, signal);
  assert.equal(requests, 1);
  assert.equal((await stored())?.text, '');
});

test('Misskey revisit ignores manual links, unavailable notes, closed tabs and changes during fetch', async () => {
  const url = server + '/notes/revisit';
  const draft = { url, title: '', text: '' };
  const post = { author: { name: '空', handle: 'sora@social.example' }, text: '海岸線' };
  const signal = new AbortController().signal;
  const manual = await saveBookmark(draft, 'new');
  const saved = async () => (await listPosts()).find((p) => p.id === manual.id);
  await fillSavedSocialPost(url, async () => assert.fail('manual URL'), signal);
  const first = await saveBookmark(draft, 'capture', undefined, 'bookmark', { network: 'misskey' });
  await fillSavedSocialPost(url, async () => undefined, signal);
  const abort = new AbortController();
  await fillSavedSocialPost(
    url,
    async () => {
      abort.abort();
      return post;
    },
    abort.signal,
  );
  assert.deepEqual(await saved(), first);
  await fillSavedSocialPost(
    url,
    async () => {
      await updateMemo(first.id, '編集中');
      return post;
    },
    signal,
  );
  assert.equal((await saved())?.memo, '編集中');
  assert.equal((await saved())?.text, '');
  await fillSavedSocialPost(
    url,
    async () => {
      await removePosts([first.id]);
      return post;
    },
    signal,
  );
  await fillSavedSocialPost(url, async () => assert.fail('deleted item'), signal);
  assert.equal(await saved(), undefined);
});

test('repeat saves enrich one bookmark, keep edits, allow author search and JSON/CSV round trips', async () => {
  for (const [network, url, handle] of [
    ['bluesky', post, 'alice.example'],
    ['misskey', note, 'alice@remote.example'],
  ] as const) {
    const author = { name: 'あおい', handle };
    const first = await saveBookmark({ url, title: '', text: '' }, 'capture', undefined, 'like', { network });
    const next = await saveBookmark(
      { url, title: '', text: 'あさがお', postedAt: createdAt },
      'capture',
      undefined,
      'bookmark',
      { network, author },
    );
    assert.deepEqual(next.social, { network, author, actions: ['like', 'bookmark'] });
    assert.equal(first.id, next.id);
    assert.equal(next.savedAt, first.savedAt);
    assert.deepEqual(next.tags, []);
    assert.deepEqual(filterPosts([next], { sourceSite: new URL(url).hostname }), [next]);
    assert.equal(filterPosts([next], { text: '@' + handle + ' あおい あさがお ' + network }).length, 1);
    assert.equal(
      socialLabel(next.social!),
      network === 'bluesky' ? 'Bluesky · いいね・保存' : 'Misskey · リアクション・お気に入り',
    );
    await saveBookmark({ url, title: '編集したタイトル', text: '変更後', memo: '自分のメモ' }, 'edit');
    const last = await saveBookmark({ url, title: '', text: '' }, 'capture', undefined, 'like', { network });
    assert.deepEqual(last.social, next.social);
    assert.equal(last.memo, '自分のメモ');
    assert.equal(last.text, '変更後');
    assert.equal(last.title, '編集したタイトル');
    for (const fmt of ['csv', 'json'] as const) {
      assert.deepEqual(parseImport(fmt === 'csv' ? exportCSV([last]) : exportJSON([last]), fmt).posts, [
        last,
      ]);
    }
  }
});
