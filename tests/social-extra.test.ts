import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import {
  socialOrigins,
  socialLink,
  socialSource,
  instanceOrigin,
  clipPost,
  clipTabTitle,
  selectedMediaText,
} from '../src/lib/social';
import { readPublicPost, verifyMastodon } from '../src/lib/social-api';
import { socialTarget, startSocialCapture } from '../src/content/social';
import { createBookmark } from '../src/lib/bookmark';
import { fillSavedSocialPost } from '../src/integrations/revisit/post';
import { saveBookmark, listPosts, updateTags } from '../src/lib/repository';
import { filterPosts, tagSuggestions } from '../src/lib/query';
import { parseImport, exportCSV, exportJSON } from '../src/lib/transfer';
import { demoPosts } from '../src/ui/demo';

const { niconico, seiga, mastodon, threads, reddit } = socialOrigins;
const movie = niconico + '/watch/sm1234567';
const drawing = seiga + '/seiga/im987654';
const thread = threads + '/@demo.name/post/A-123_';
const topic = reddit + '/r/demo/comments/abc123/';
const server = 'https://mstdn.example',
  status = server + '/@sample/1234567';
const time = '2026-11-05T12:30:00.000Z';

test('new services accept only individual items and keep host selection separate', () => {
  for (const url of [
    movie,
    drawing,
    thread,
    topic,
    mastodon + '/@demo/12345',
    niconico + '/watch/so123',
    niconico + '/watch/123',
  ]) {
    assert.equal(socialLink(new URL(url).origin, url + '?from=list#x'), url);
    assert.ok(socialSource(url, ['like']));
  }
  assert.equal(socialLink(server, status), undefined);
  assert.equal(socialLink(server, status, 'misskey'), undefined);
  assert.equal(socialLink(server, status, 'mastodon'), status);
  assert.equal(clipPost('https://nico.ms/sm1234567?ref=x')?.url, movie);
  assert.equal(clipPost('https://nico.ms/im987654')?.url, drawing);
  assert.equal(clipPost(topic + 'example_title/?q=all')?.url, topic);
  assert.equal(clipPost(thread.replace('.com/', '.net/'))?.url, thread);
  for (const url of [
    movie + '/comments',
    niconico + '/mylist/123',
    niconico + '/watch/im123',
    seiga + '/user/illust/123',
    seiga + '/seiga/sm123',
    thread + '/replies',
    threads + '/@demo.name',
    topic + 'title/def456/',
    reddit + '/r/demo/',
    mastodon + '/@sample',
    mastodon + '/@sample/123/favourites',
    'https://www.nicovideo.jp.example/watch/sm123',
  ]) {
    assert.equal(socialLink(new URL(url).origin, url), undefined, url);
  }
  for (const origin of [threads, seiga, niconico, reddit, 'https://127.0.0.1', 'https://user@a.example']) {
    assert.equal(instanceOrigin(origin, 'mastodon'), undefined);
  }
  assert.equal(instanceOrigin(server, 'mastodon'), server);
  assert.equal(socialLink(niconico, drawing), undefined);
  assert.equal(socialLink(seiga, movie), undefined);
});

test('Nico and Seiga use matching tab titles and selection; both links land in media with separate tags', async () => {
  for (const [url, site, title, domain] of [
    [movie, 'ニコニコ動画', '雨の散歩 - ニコニコ動画', 'nicovideo.jp'],
    [drawing, 'ニコニコ静画', '雨の散歩 - ニコニコ静画 (イラスト)', 'seiga.nicovideo.jp'],
  ]) {
    const tab = { url: url + '?from=share', title };
    assert.equal(clipTabTitle(url, tab), '雨の散歩');
    assert.equal(clipTabTitle(url + '1', tab), '');
    assert.equal(selectedMediaText({ pageUrl: url, selectionText: '説明' }, url + '1'), undefined);
    const selection = selectedMediaText({ pageUrl: url, selectionText: ' 説明 ' }, tab.url)!;
    const first = await saveBookmark({ url: tab.url, title: '雨の散歩', text: '', memo: '手書き' }, 'new');
    assert.equal(first.url, url);
    assert.deepEqual(first.tags, [domain]);
    await updateTags([first.id], ['旅'], 'add');
    await saveBookmark({ url, title: '差し替え', text: '' }, 'capture', undefined, 'like');
    await saveBookmark(selection, 'append-description');
    const item = await saveBookmark({ url, title: '', text: '' }, 'capture', undefined, 'bookmark');
    assert.equal(item.id, first.id);
    assert.equal(item.savedAt, first.savedAt);
    assert.deepEqual(item.social?.actions, ['like', 'bookmark']);
    assert.deepEqual(
      filterPosts([item], {
        text: site + ' 雨の散歩 説明 手書き',
        kind: url === movie ? 'video' : 'image',
        tags: [domain],
      }),
      [item],
    );
    assert.deepEqual(filterPosts([item], { kind: 'links' }), []);
    assert.deepEqual(filterPosts([item], { kind: url === movie ? 'image' : 'video' }), []);
    assert.deepEqual(tagSuggestions([item]), ['旅']);
    for (const [fmt, encode] of [
      ['json', exportJSON],
      ['csv', exportCSV],
    ] as const)
      assert.deepEqual(parseImport(encode([item]), fmt).posts, [item]);
  }
});

test('Japanese Nico actions reject other video controls, comments, already active and wrong pages', async () => {
  const win = new Window({ url: movie });
  try {
    const body = win.document.body;
    body.innerHTML =
      '<button title="いいね！"><svg><path/></svg></button><button id="later" aria-pressed="false">あとで見る</button>' +
      '<div data-video-id="sm999"><button>いいね！</button></div><aside><button>いいね！</button></aside><div class="comment"><button>いいね！</button></div>';
    const target = (selector: string) => socialTarget(body.querySelector(selector) as unknown as Element);
    assert.equal(target('aside button'), undefined);
    assert.equal(target('div button'), undefined);
    assert.equal(target('.comment button'), undefined);
    const like = target('path')!;
    assert.equal(like.action, 'like');
    assert.equal(like.url, movie);
    assert.equal(like.active(), false);
    like.element.setAttribute('title', 'いいね！を取り消す');
    assert.equal(like.active(), true);
    const later = target('#later')!;
    assert.equal(later.action, 'later');
    later.element.setAttribute('aria-pressed', 'true');
    assert.equal(later.active(), true);
    win.happyDOM.setURL(drawing);
    body.innerHTML = '<a class="clip_button">クリップする</a>';
    const clip = target('a')!;
    assert.equal(clip.action, 'bookmark');
    assert.equal(clip.active(), false);
    clip.element.classList.add('clipped');
    assert.equal(clip.active(), true);
    win.happyDOM.setURL(seiga + '/illust/');
    assert.equal(target('a'), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('Mastodon timeline actions stay bound to the correct status on the selected server', async () => {
  const win = new Window({ url: server + '/home' });
  try {
    const body = win.document.body;
    body.innerHTML =
      '<div class="status" data-id="1234567"><a href="/@sample/1234567" class="status__relative-time"></a>' +
      '<button aria-label="お気に入り" aria-pressed="false"></button><button class="status__action-bar__bookmark" title="Bookmark"></button></div>';
    const target = (sel: string) =>
      socialTarget(body.querySelector(sel) as unknown as Element, undefined, 'mastodon');
    const fav = target('button')!;
    assert.equal(fav.url, status);
    assert.equal(fav.action, 'like');
    assert.equal(fav.active(), false);
    fav.element.setAttribute('aria-pressed', 'true');
    assert.equal(fav.active(), true);
    const save = target('[title]')!;
    assert.equal(save.action, 'bookmark');
    save.element.classList.add('active');
    assert.equal(save.active(), true);
    body.querySelector('a')!.setAttribute('href', 'https://remote.example/@hello/789');
    assert.equal(fav.current?.(), false);
    assert.equal(target('button')?.url, server + '/@hello@remote.example/1234567');
    body.querySelector('.status')!.removeAttribute('data-id');
    assert.equal(target('button'), undefined);
    win.happyDOM.setURL(status);
    body.innerHTML = '<div class="detailed-status__action-bar"><button title="Favourite"></button></div>';
    assert.equal(target('button')?.url, status);
  } finally {
    await win.happyDOM.close();
  }
});

test('Mastodon anonymous metadata stays text only and excludes private, boosted or mismatched statuses', async (t) => {
  const post = {
    id: '1234567',
    visibility: 'public',
    account: { acct: 'sample', display_name: '紙の手帖' },
    created_at: time,
    spoiler_text: 'お知らせ',
    content:
      '<p>文庫 &amp; 手帖<br />朝&#x2600;</p><p><a href="https://example.org/">https://example.org/</a></p><script>hidden</script>',
  };
  let data: unknown = post;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls++;
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.referrerPolicy, 'no-referrer');
    if (url === server + '/api/v2/instance')
      return Response.json({ domain: 'mstdn.example', version: '4.5', configuration: { statuses: {} } });
    assert.equal(url, server + '/api/v1/statuses/1234567');
    return Response.json(data);
  });
  assert.equal(await verifyMastodon(server), true);
  assert.equal(await readPublicPost(movie, 'mastodon'), undefined);
  assert.equal(calls, 1);
  const info = await readPublicPost(status, 'mastodon');
  assert.deepEqual(info, {
    author: { name: '紙の手帖', handle: 'sample@mstdn.example' },
    postedAt: time,
    text: 'お知らせ\n文庫 & 手帖\n朝☀\nhttps://example.org/',
  });
  for (const change of [
    { visibility: 'private' },
    { visibility: 'direct' },
    { id: '987' },
    { account: { acct: 'another' } },
    { reblog: { id: '123' } },
  ]) {
    data = { ...post, ...change };
    assert.equal(await readPublicPost(status, 'mastodon'), undefined);
  }
  data = { ...post, visibility: 'unlisted' };
  assert.ok(await readPublicPost(status, 'mastodon'));
  const empty = await saveBookmark(
    { url: status, title: '', text: '', memo: '残す' },
    'capture',
    undefined,
    'bookmark',
    { network: 'mastodon' },
  );
  await fillSavedSocialPost(status, async () => info, new AbortController().signal, 'mastodon');
  const item = (await listPosts()).find((p) => p.id === empty.id)!;
  assert.equal(item.memo, '残す');
  assert.equal(item.savedAt, empty.savedAt);
  assert.deepEqual(filterPosts([item], { kind: 'links', text: '紙の手帖 朝☀' }), [item]);
  assert.deepEqual(parseImport(exportJSON([item]), 'json').posts, [item]);
  assert.deepEqual(parseImport(exportCSV([item]), 'csv').posts, [item]);
});

test('Threads and Reddit never observe feed clicks, even on previously enabled sites', async () => {
  for (const url of [threads + '/', reddit + '/', topic, 'https://old.reddit.com/', 'https://redd.it/abcd']) {
    const win = new Window({ url });
    const doc = win.document as unknown as Document;
    try {
      doc.body.innerHTML =
        '<shreddit-post permalink="/r/demo/comments/abc123/example/"><button aria-label="Upvote"></button>' +
        '<button title="Save"></button><div role="menuitem">Save</div></shreddit-post>';
      for (const node of doc.querySelectorAll('button,[role="menuitem"]'))
        assert.equal(socialTarget(node), undefined);
      const stub = {
        defaultView: win,
        addEventListener() {
          assert.fail('registered click handler');
        },
      } as unknown as Document;
      const stop = startSocialCapture(stub, {
        async save() {
          return assert.fail();
        },
        saved() {},
        failed() {
          assert.fail();
        },
      });
      stop();
    } finally {
      await win.happyDOM.close();
    }
  }
});

test('Reddit uses only the selected text from the same post and ignores the tab title', async () => {
  const tab = { url: topic + 'example/?utm_campaign=test', title: 'このタイトルは保存しない - Reddit' };
  assert.equal(clipTabTitle(topic, tab), '');
  const selection = { pageUrl: tab.url, selectionText: ' 自分で選択した部分 ' };
  assert.deepEqual(selectedMediaText(selection, tab.url), {
    url: topic,
    title: '',
    text: '自分で選択した部分',
  });
  assert.equal(selectedMediaText(selection, reddit + '/r/other/comments/def456/'), undefined);
  assert.equal(selectedMediaText({ ...selection, frameId: 4 }, tab.url), undefined);
  assert.equal(clipPost(tab.url.replace('www.', 'old.'))?.url, topic);
  const sample = demoPosts().find((p) => p.url.includes('reddit.com'));
  assert.ok(sample?.kind === 'bookmark');
  assert.equal(sample.social, undefined);
  assert.equal(sample.authorOverride, 'u/truefav_sample');
});

test('Nico actions wait for a fresh confirmation', async () => {
  await Promise.all(
    [
      [movie, '<button>マイリストに追加</button>', 'マイリストに追加しました'],
      [drawing, '<button>クリップする</button>', 'クリップしました'],
    ].map(async ([url, html, message], i) => {
      const win = new Window({ url });
      const doc = win.document as unknown as Document;
      const actions: string[] = [];
      let click!: (event: unknown) => void;
      const stub = {
        defaultView: win,
        addEventListener: (name: string, fn: typeof click) => {
          if (name === 'click') click = fn;
        },
        removeEventListener() {},
      } as unknown as Document;
      const stop = startSocialCapture(stub, {
        async save(link, action) {
          actions.push(action + ' ' + link);
          return createBookmark({ url: link, title: '', text: '' });
        },
        saved() {},
        failed(err) {
          throw err;
        },
      });
      const fire = (selector: string) =>
        click({ isTrusted: true, button: 0, target: doc.querySelector(selector) });
      try {
        doc.body.innerHTML = html + '<div role="status">' + message + '</div>';
        fire('button');
        doc.body.insertAdjacentHTML(
          'beforeend',
          '<div role="alert">Post not saved</div><div role="status">登録しました</div>',
        );
        await new Promise((r) => setTimeout(r, 750));
        assert.deepEqual(actions, []);
        doc.body.insertAdjacentHTML('beforeend', '<div role="alert">' + message + '</div>');
        await new Promise((r) => setTimeout(r, 850));
        assert.deepEqual(actions, ['bookmark ' + [movie, drawing][i]]);
      } finally {
        stop();
        await win.happyDOM.close();
      }
    }),
  );
});

test('a second quick action does not interrupt the confirmation of the first one', async () => {
  const win = new Window({ url: movie });
  const doc = win.document as unknown as Document;
  const actions: string[] = [];
  let click!: (event: unknown) => void;
  const stub = {
    defaultView: win,
    addEventListener: (name: string, fn: typeof click) => {
      if (name === 'click') click = fn;
    },
    removeEventListener() {},
  } as unknown as Document;
  const stop = startSocialCapture(stub, {
    async save(link, action) {
      actions.push(action);
      return createBookmark({ url: link, title: '', text: '' });
    },
    saved() {},
    failed(err) {
      throw err;
    },
  });
  try {
    doc.body.innerHTML = '<button aria-pressed="false">いいね！</button><button>あとで見る</button>';
    const [like, later] = doc.querySelectorAll('button');
    click({ isTrusted: true, button: 0, target: like });
    like.setAttribute('aria-pressed', 'true');
    click({ isTrusted: true, button: 0, target: later });
    doc.body.insertAdjacentHTML('beforeend', '<div role="alert">あとで見るに追加しました</div>');
    await new Promise((r) => setTimeout(r, 850));
    assert.deepEqual(actions.sort(), ['later', 'like']);
  } finally {
    stop();
    await win.happyDOM.close();
  }
});

test('all five sample networks are searchable and keep metadata through backups', () => {
  const items = demoPosts();
  for (const name of ['ニコニコ動画', 'ニコニコ静画', 'Mastodon', 'Threads', 'Reddit']) {
    const results = filterPosts(items, { text: name });
    assert.equal(results.length, 1, name);
    assert.equal(results[0].kind, 'bookmark');
  }
});
