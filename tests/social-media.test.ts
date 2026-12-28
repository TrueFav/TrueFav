import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import {
  mediaPost,
  selectedMediaText,
  socialLink,
  socialOrigins,
  socialSource,
  misskeyOrigin,
} from '../src/lib/social';
import { socialTarget } from '../src/content/social';
import { createBookmark } from '../src/lib/bookmark';
import { filterPosts, tagSuggestions } from '../src/lib/query';
import { bookmarkCardTitle } from '../src/lib/pixiv';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { saveBookmark, updateTags, listPending, listArticleIndexes } from '../src/lib/repository';
import { demoPosts } from '../src/ui/demo';

const { instagram, tiktok } = socialOrigins;
const reel = instagram + '/reel/Abc_123-xy/';
const video = tiktok + '/@demo.name/video/7123456789012345678';
const photo = video.replace('/video/', '/photo/');

test('Instagram and TikTok normalize only same-site post URLs, without tracking or carousel positions', () => {
  assert.equal(socialLink(instagram, reel + '?igsh=share#t'), reel);
  assert.equal(socialLink(instagram, instagram + '/demo.name/reels/Abc_123-xy'), reel);
  assert.equal(socialLink(instagram, instagram + '/p/XYZ?img_index=2'), instagram + '/p/XYZ/');
  for (const url of [photo, video]) assert.equal(socialLink(tiktok, url + '/?lang=ja'), url);
  for (const [origin, urls] of [
    [
      instagram,
      [
        video,
        '/stories/a/123/',
        '/direct/t/123',
        '/p/',
        '/p/abc/c/1',
        '/reels/',
        '/demo/saved/',
        '/reel/abc%2Fdef',
      ],
    ],
    [
      tiktok,
      [
        reel,
        '/@demo',
        '/@demo/live',
        '/@demo/video/xyz',
        '/@demo/video/0',
        '/@demo/video/123/comment',
        '/t/example',
      ],
    ],
  ] as const) {
    assert.equal(misskeyOrigin(origin), undefined);
    for (const value of urls) {
      const url = value.startsWith('/') ? origin + value : value;
      assert.equal(socialLink(origin, url, 'misskey'), undefined, url);
    }
  }
  for (const url of [
    reel.replace('instagram.com', 'instagram.com.example'),
    video.replace('https://', 'https://name@'),
    video.replace('https:', 'http:'),
    'https://example.org/?next=' + reel,
  ]) {
    assert.equal(mediaPost(url), undefined);
  }
  assert.equal(socialSource(reel + '?igsh=abc', ['like']), undefined);
  assert.deepEqual(
    socialSource(video, ['like', 'bookmark'], {
      network: 'instagram',
      author: { name: 'Fake', handle: 'bad' },
    }),
    { network: 'tiktok', actions: ['like', 'bookmark'] },
  );
});

test('Instagram controls never identify an automatic capture target', async () => {
  const win = new Window({ url: reel });
  try {
    win.document.body.innerHTML =
      '<article><a href="/p/abc/"></a><button aria-label="Like"></button><button aria-label="保存"></button></article>';
    for (const button of win.document.querySelectorAll('button'))
      assert.equal(socialTarget(button as unknown as Element), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('TikTok detail and feed controls require a post and a readable state, including favorites', async () => {
  const win = new Window({ url: video + '?lang=ja' });
  const body = win.document.body;
  const target = (sel: string) => socialTarget(body.querySelector(sel) as unknown as Element);
  try {
    body.innerHTML =
      '<button aria-pressed="false"><span data-e2e="browse-like-icon"><svg><path/></svg></span></button>' +
      '<button id="save" aria-label="Add to Favorites"><span data-e2e="browse-collect-icon"></span></button>' +
      '<button id="unknown"><span data-e2e="like-icon"></span></button>' +
      '<div data-e2e="comment-list"><button aria-label="Like" aria-pressed="false"></button></div>';
    const heart = target('path')!,
      save = target('#save')!;
    assert.equal(heart.url, video);
    assert.equal(heart.active(), false);
    heart.element.setAttribute('aria-pressed', 'true');
    assert.equal(heart.active(), true);
    assert.equal(save.action, 'bookmark');
    assert.equal(save.active(), false);
    save.element.setAttribute('aria-label', 'Remove from Favorites');
    assert.equal(save.active(), true);
    assert.equal(target('#unknown'), undefined);
    assert.equal(target('[data-e2e="comment-list"] button'), undefined);
    win.happyDOM.setURL(tiktok + '/foryou');
    assert.equal(heart.current?.(), false);
    assert.equal(target('path'), undefined);
    body.innerHTML =
      '<article data-e2e="recommend-list-item-container"><a href="' +
      photo +
      '?src=fyp"></a>' +
      '<button id="fav" aria-pressed="false"><span data-e2e="favorite-icon"></span></button></article>' +
      '<article data-video-id="7123456789012345678"><a href="/@demo.name" data-e2e="video-author-uniqueid"></a>' +
      '<div data-e2e="like-icon" aria-pressed="false"></div></article>';
    assert.equal(target('#fav')?.url, photo);
    assert.equal(target('#fav')?.action, 'bookmark');
    assert.equal(target('[data-e2e="like-icon"]')?.url, video);
    const fav = target('#fav')!;
    fav.element.setAttribute('aria-pressed', 'true');
    assert.equal(fav.active(), true);
    body.querySelector('article a')!.setAttribute('href', video);
    assert.equal(fav.current?.(), false);
  } finally {
    await win.happyDOM.close();
  }
});

test('selected text requires the matching item in the top frame and never follows a new tab URL', () => {
  for (const url of [video, reel]) {
    const click = { pageUrl: url + '?src=share', selectionText: '  選択した部分  ', frameId: 0 };
    assert.deepEqual(selectedMediaText(click, url), { url, title: '', text: '選択した部分' });
    assert.equal(selectedMediaText({ ...click, frameId: 1 }, url), undefined);
    assert.equal(selectedMediaText({ ...click, selectionText: ' ' }, url), undefined);
    assert.equal(selectedMediaText(click, url === video ? reel : video), undefined);
    assert.equal(selectedMediaText(click, url.replace('123', '456')), undefined);
  }
});

test('both actions, manual caption, tags and edits share one media card across sync and backups', async () => {
  for (const [network, url] of [
    ['instagram', reel],
    ['tiktok', video],
  ] as const) {
    const draft = { url, title: '', text: '' };
    const saved = await saveBookmark({ ...draft, url: url + '?shared=1' }, 'new');
    assert.equal(saved.url, url);
    assert.deepEqual(saved.tags, []);
    assert.deepEqual(filterPosts([saved], { sourceSite: network + '.com' }), [saved]);
    assert.equal(tagSuggestions([saved]).length, 0);
    assert.notEqual(bookmarkCardTitle(saved), url);
    await saveBookmark({ ...draft, title: '自分の名前', memo: 'あとで確認' }, 'edit');
    await updateTags([saved.id], ['資料'], 'add');
    await saveBookmark(draft, 'capture', { text: 'ページ全体', truncated: false }, 'like');
    const text = '手動で選択した紹介文 ' + url + '?utm_source=social';
    const same = await saveBookmark({ ...draft, text }, 'append-description');
    assert.deepEqual(filterPosts([same], { kind: 'links' }), []);
    const extra = 'https://example.org/read';
    await saveBookmark({ ...draft, text: extra }, 'append-description');
    await saveBookmark({ ...draft, text: extra }, 'append-description');
    const both = await saveBookmark(draft, 'capture', undefined, 'bookmark');
    assert.equal(both.id, saved.id);
    assert.equal(both.savedAt, saved.savedAt);
    assert.equal(both.title, '自分の名前');
    assert.equal(both.memo, 'あとで確認');
    assert.deepEqual(both.tags, ['資料']);
    assert.deepEqual(both.social, { network, actions: ['like', 'bookmark'] });
    assert.equal(both.text, text + '\n\n' + extra);
    assert.equal((await listArticleIndexes()).has(both.id), false);
    assert.deepEqual(filterPosts([both], { kind: 'video', text: '紹介文 いいね ' + network }), [both]);
    assert.deepEqual(filterPosts([both], { kind: 'links' }), [both]);
    assert.deepEqual(filterPosts([both], { kind: 'image' }), []);
    assert.ok((await listPending()).some((p) => p.id === both.id));
    for (const [fmt, encode] of [
      ['json', exportJSON],
      ['csv', exportCSV],
    ] as const) {
      assert.deepEqual(parseImport(encode([both]), fmt).posts, [both]);
    }
  }
  const pages = await Promise.all(
    [instagram + '/user/', tiktok + '/@demo'].map((url) => createBookmark({ url, title: '', text: '' })),
  );
  assert.equal(filterPosts(pages, { kind: 'all' }).length, 2);
  assert.deepEqual(filterPosts(pages, { kind: 'video' }), []);
  assert.deepEqual(filterPosts(pages, { kind: 'image' }), []);
});

test('Instagram and TikTok use the permalink format without reading the embedded content', async () => {
  const make = (url: string) => createBookmark({ url, title: '', text: '' });
  const images = await Promise.all([instagram + '/p/photo123/', photo].map(make));
  const videos = await Promise.all(
    [instagram + '/tv/clip/', instagram + '/user/reels/reel123/', reel, video].map(make),
  );
  const items = [...images, ...videos];
  assert.deepEqual(new Set(filterPosts(items, { kind: 'image' })), new Set(images));
  assert.deepEqual(new Set(filterPosts(items, { kind: 'video' })), new Set(videos));
});

test('demo includes a media card for each new network and no title or description from a feed', () => {
  const posts = demoPosts();
  for (const sourceSite of ['instagram.com', 'tiktok.com']) {
    assert.equal(filterPosts(posts, { kind: 'video', sourceSite }).length, 1);
    assert.deepEqual(filterPosts(posts, { kind: 'links', sourceSite }), []);
  }
});
