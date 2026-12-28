import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { pixivArtworkId, socialLink, socialOrigins, socialOrigin } from '../src/lib/social';
import { createBookmark } from '../src/lib/bookmark';
import { socialTarget, startSocialCapture } from '../src/content/social';
import { matchesMcpTag } from '../src/lib/mcp-scope';
import type { CapturedPost } from '../src/lib/types';
import { domainTag, sourceSite, unorganized } from '../src/lib/domain-tags';
import { youtubeDescriptionDraft, youtubeTabTitle } from '../src/lib/youtube';
import { filterPosts, tagGroups, tagSuggestions } from '../src/lib/query';
import { demoPosts } from '../src/ui/demo';
import {
  getMeta,
  setMeta,
  listPending,
  markSynced,
  saveBookmark,
  updateTags,
  savePost,
  removePosts,
  mergeRemote,
  listPosts,
} from '../src/lib/repository';
import { exportJSON, exportCSV, parseImport } from '../src/lib/transfer';
const { youtube, pixiv } = socialOrigins;
const video = youtube + '/watch?v=demo1234567';

test('allow only canonical pixiv works, novels and YouTube video URLs, without unrelated parameters', () => {
  assert.equal(socialLink(pixiv, pixiv + '/en/artworks/123?tracking=id#pic'), pixiv + '/artworks/123');
  assert.equal(socialLink(pixiv, pixiv + '/novel/show.php?x=y&id=13'), pixiv + '/novel/show.php?id=13');
  for (const path of ['/users/123/bookmarks/artworks', '/artworks/0', '/novel/show.php?id=abc'])
    assert.equal(socialLink(pixiv, pixiv + path), undefined);
  for (const path of ['/shorts/demo1234567', '/live/demo1234567?t=2', '/watch?list=abc&v=demo1234567&t=90'])
    assert.equal(socialLink(youtube, youtube + path), video);
  for (const path of ['/watch?v=bad', '/playlist?list=WL', '/@video', '/feed/history'])
    assert.equal(socialLink(youtube, youtube + path), undefined);
  assert.equal(socialLink(youtube, 'https://user:pass@www.youtube.com/watch?v=demo1234567'), undefined);
  assert.equal(socialLink(pixiv, video), undefined);
  assert.throws(() => socialOrigin('https://www.pixiv.net.example.com'));
});

test('pixiv previews use just the artwork ID from a supported work URL', () => {
  for (const href of [
    pixiv + '/artworks/123?utm_source=app#p3',
    pixiv + '/en/artworks/123/',
    'https://pixiv.net/i/123',
    'https://m.pixiv.net/zh-tw/artworks/123',
    'http://www.pixiv.net/member_illust.php?mode=medium&illust_id=123',
  ])
    assert.equal(pixivArtworkId(href), '123', href);
  for (const href of [
    pixiv + '/novel/show.php?id=123',
    pixiv + '/users/123/bookmarks/artworks',
    pixiv + '/artworks/123/recommendations',
    pixiv + '/artworks/0',
    pixiv + '/artworks/123%26url=foo',
    pixiv + '/member_illust.php?illust_id=123&illust_id=456',
    pixiv + '/artworks/123456789012345678901',
    pixiv + '.example/artworks/123',
    pixiv + '@example.org/artworks/123',
    'https://a@www.pixiv.net/artworks/123',
    'https://example.org/?next=' + pixiv + '/artworks/123',
    video,
    'invalid',
  ])
    assert.equal(pixivArtworkId(href), undefined, href);
  assert.equal(socialLink(pixiv, pixiv + '/i/123'), undefined);
});

test('existing pixiv bookmarks appear in media without storing a second URL or image data', async () => {
  const make = (path: string) => createBookmark({ url: pixiv + path, title: 'スケッチ', text: '' });
  const saved = await make('/en/artworks/123?source=share');
  const liked = {
    ...(await make('/artworks/456')),
    social: { network: 'pixiv' as const, actions: ['like' as const] },
  };
  const profile = await make('/users/123');
  const novel = await make('/novel/show.php?id=123');
  const items = [saved, liked, novel, profile];
  const before = JSON.stringify(items);
  assert.deepEqual(new Set(filterPosts(items, { kind: 'image', text: 'スケッチ' })), new Set([saved, liked]));
  assert.deepEqual(filterPosts(items, { kind: 'video' }), []);
  assert.deepEqual(filterPosts(items, { kind: 'text' }), [novel]);
  assert.deepEqual(filterPosts(items, { kind: 'links' }), []);
  assert.equal(JSON.stringify(items), before);
});

test('YouTube videos count as media independently of tags and capture method, not as page links', async () => {
  const make = (url: string) => createBookmark({ url, title: '動画', text: '' });
  const liked = {
    ...(await make(video)),
    social: { network: 'youtube' as const, actions: ['like' as const] },
  };
  const clips = [
    liked,
    ...(await Promise.all(
      [
        youtube + '/watch?v=demo1234567&list=test',
        'https://youtube.com/shorts/demo1234567',
        'https://m.youtube.com/live/demo1234567?t=20',
        'https://youtu.be/demo1234567?si=abc',
        youtube + '/embed/demo1234567',
      ].map(make),
    )),
  ];
  const pages = await Promise.all(
    [
      youtube + '/@demo',
      youtube + '/playlist?list=WL',
      youtube + '/watch?v=bad',
      youtube + '.example/watch?v=demo1234567',
      'https://example.org/?next=' + video,
    ].map(make),
  );
  const items = [...clips, ...pages];
  assert.deepEqual(new Set(filterPosts(items, { kind: 'video' })), new Set(clips));
  assert.deepEqual(filterPosts(items, { kind: 'links' }), []);
  assert.deepEqual(filterPosts(items, { kind: 'image' }), []);
  assert.equal(socialLink(youtube, youtube + '/embed/demo1234567'), undefined);
  assert.equal(socialLink(youtube, 'https://youtu.be/demo1234567'), undefined);
});

test('only additional links in a video description or social post qualify, while URL-only saves are bookmarks', async () => {
  const clip = await createBookmark({
    url: video,
    title: '本棚',
    text: '再生 https://youtu.be/demo1234567?t=90',
    memo: 'https://example.org',
  });
  const linked = { ...clip, text: '設計図 https://example.org/plan' };
  assert.deepEqual(filterPosts([clip], { kind: 'links' }), []);
  assert.deepEqual(filterPosts([linked], { kind: 'links' }), [linked]);
  assert.deepEqual(filterPosts([linked], { kind: 'video' }), [linked]);
  for (const network of ['bluesky', 'misskey'] as const) {
    const url =
      network === 'bluesky' ? 'https://bsky.app/profile/me.example/post/abc' : 'https://misskey.io/notes/abc';
    const saved = {
      ...(await createBookmark({ url, title: '', text: '' })),
      social: { network, actions: ['like' as const] },
    };
    const captured = {
      ...saved,
      text: '今日のメモ',
      social: { ...saved.social, author: { name: 'Me', handle: 'me.example' } },
    };
    const shared = { ...captured, text: '紹介 https://example.org/article' };
    assert.deepEqual(filterPosts([saved], { kind: 'links' }), []);
    assert.deepEqual(filterPosts([saved], { kind: 'all' }), [saved]);
    assert.deepEqual(filterPosts([saved, captured, shared], { kind: 'text' }), [captured]);
    assert.deepEqual(filterPosts([captured], { kind: 'links' }), []);
    assert.deepEqual(filterPosts([shared], { kind: 'links' }), [shared]);
  }
});

test('sample source sites narrow media and link filters without adding tags', () => {
  const items = demoPosts();
  for (const sourceSite of ['youtube.com', 'pixiv.net']) {
    const saved = filterPosts(items, { sourceSite });
    assert.equal(saved.length, 1);
    assert.deepEqual(filterPosts(items, { tags: [sourceSite] }), []);
    assert.deepEqual(
      filterPosts(items, { kind: sourceSite === 'pixiv.net' ? 'image' : 'video', sourceSite }),
      saved,
    );
    assert.deepEqual(
      filterPosts(items, { kind: sourceSite === 'pixiv.net' ? 'video' : 'image', sourceSite }),
      [],
    );
    assert.deepEqual(filterPosts(items, { kind: 'links', sourceSite }), []);
  }
});

test('sample sites have their own counts and filters, separate from personal tags and suggestions', () => {
  const items = demoPosts();
  const before = JSON.stringify(items);
  const { tags, sites } = tagGroups(items);
  const suggestions = tagSuggestions(items);
  const xPosts = items.filter((p) => p.kind === 'post');
  assert.ok(xPosts.length);
  assert.deepEqual(filterPosts(items, { sourceSite: 'x.com' }), xPosts);
  assert.equal(sites.find((t) => t.tag === 'x.com')?.count, xPosts.length);
  for (const domain of new Set(items.map((p) => domainTag(p.url)))) {
    assert.ok(sites.some((t) => t.tag === domain));
    assert.ok(!tags.some((t) => t.tag === domain));
    assert.ok(!suggestions.includes(domain));
  }
  assert.ok(suggestions.includes('読書'));
  assert.equal(JSON.stringify(items), before);
});

test('suggestions use normalized source domains, retain dotted personal tags and ignore deleted cards', async () => {
  const make = async (url: string, tags: string[]) => ({
    ...(await createBookmark({ url, title: '', text: '' })),
    tags,
  });
  const domains = [
    await make('https://www.twitter.com/demo/status/1', ['x.com']),
    await make('https://youtu.be/demo1234567', ['YouTube.com']),
    await make('https://docs.example.com/guide', ['docs.example.com']),
  ];
  assert.deepEqual(tagSuggestions(domains), []);
  const items = [
    ...domains,
    await make('https://www.note.com/a', ['note.com', '技術', 'Node.js']),
    await make('https://www.note.com/b', ['技術', 'X.COM']),
    { ...(await make('https://node.js/', ['削除済み'])), deletedAt: '2026-12-14T00:00:00Z' },
  ];
  assert.deepEqual(tagSuggestions(items), ['技術', 'Node.js']);
  const withUrl = [...items, await make('https://node.js/manual', [])];
  assert.deepEqual(tagSuggestions(withUrl), ['技術', 'Node.js']);
  assert.deepEqual(filterPosts(withUrl, { sourceSite: 'node.js' }), [withUrl.at(-1)]);
  assert.deepEqual(filterPosts(withUrl, { tags: ['Node.js'] }), [items[3]]);
});

test('site filters count canonical URL matches only, including imported mixed-case aliases', async () => {
  const page = async (url: string, tags: string[]) => ({
    ...(await createBookmark({ url, title: '記録', text: '' })),
    tags,
  });
  const a = await page('https://www.twitter.com/user/status/5', ['twitter.com', 'X.COM']);
  const b = await page('https://x.com/person/status/6', ['www.x.com', '手動']);
  const c = await page('https://note.com/story', ['note.com', 'X.COM', 'Node.js']);
  const d = await page('https://x.com/person/status/7', []);
  const deleted = { ...(await page('https://x.com/gone', ['x.com'])), deletedAt: new Date().toISOString() };
  const items = [a, b, c, d, deleted];
  const { tags, sites } = tagGroups(items);
  assert.deepEqual(sites, [
    { tag: 'x.com', count: 3 },
    { tag: 'note.com', count: 1 },
  ]);
  assert.deepEqual(tags.map((item) => item.tag).sort(), ['Node.js', '手動']);
  assert.deepEqual(new Set(filterPosts(items, { sourceSite: 'x.com' })), new Set([a, b, d]));
  assert.deepEqual(filterPosts(items, { sourceSite: 'x.com', text: '記録', tags: ['手動'] }), [b]);
  assert.ok(unorganized(a));
  assert.ok(!unorganized(b));
  assert.equal(matchesMcpTag(a, 'X.COM'), false);
  assert.equal(matchesMcpTag(c, 'X.COM'), true);
  assert.equal(matchesMcpTag(d, 'x.com'), false);
});

test('mobile, short and desktop sources group by service without rewriting saved URLs or personal tags', async () => {
  const variants = [
    [
      'youtube.com',
      [
        'https://www.youtube.com/watch?v=demo1234567',
        'https://m.youtube.com/watch?v=demo1234567&t=50&list=music',
        'https://music.youtube.com/watch?v=demo1234567',
        'https://youtu.be/demo1234567?si=abcd',
        'https://www.youtube-nocookie.com/embed/demo1234567',
      ],
    ],
    [
      'nicovideo.jp',
      [
        'https://www.nicovideo.jp/watch/sm987',
        'https://sp.nicovideo.jp/watch/sm987?from=share',
        'https://m.nicovideo.jp/watch/sm987',
        'https://nico.ms/sm987?t=25',
      ],
    ],
    [
      'seiga.nicovideo.jp',
      [
        'https://seiga.nicovideo.jp/seiga/im987',
        'https://sp.seiga.nicovideo.jp/seiga/#!/im987',
        'https://m.seiga.nicovideo.jp/seiga/im987',
        'https://nico.ms/im987?ref=share',
      ],
    ],
    [
      'x.com',
      [
        'https://x.com/alice/status/123',
        'https://twitter.com/alice/status/123',
        'https://mobile.twitter.com/alice/status/124',
        'https://mobile.x.com/alice/status/125',
      ],
    ],
    ['pixiv.net', ['https://www.pixiv.net/artworks/63127', 'https://m.pixiv.net/artworks/63128']],
    [
      'tiktok.com',
      [
        'https://www.tiktok.com/@p/video/987',
        'https://m.tiktok.com/@p/video/988',
        'https://vm.tiktok.com/ZTest1/',
        'https://vt.tiktok.com/ZTest2/',
      ],
    ],
    [
      'instagram.com',
      [
        'https://www.instagram.com/p/Test123/',
        'https://m.instagram.com/reel/Test124/',
        'https://instagr.am/p/Test125/',
      ],
    ],
    [
      'reddit.com',
      [
        'https://www.reddit.com/r/test/comments/demo1/',
        'https://old.reddit.com/r/test/comments/demo2/',
        'https://redd.it/demo3',
      ],
    ],
    [
      'threads.com',
      [
        'https://www.threads.com/@p/post/Test1',
        'https://www.threads.net/@p/post/Test2',
        'https://threads.net/@p',
      ],
    ],
  ] as const;
  const groups = await Promise.all(
    variants.map(async ([site, urls]) => {
      const pages = await Promise.all(
        urls.map(async (url) => {
          assert.equal(domainTag(url), site);
          assert.equal(sourceSite({ url }), site);
          const item = await createBookmark({ url, title: '試験', text: '' }, true);
          item.tags = [new URL(url).hostname.toUpperCase()];
          assert.equal(sourceSite(item), site);
          assert.ok(unorganized(item));
          return item;
        }),
      );
      return { site, pages };
    }),
  );
  const items = groups.flatMap((group) => group.pages);
  items[1].tags.push('youtube.com', '旅行');
  const before = JSON.stringify(items);
  const { tags, sites } = tagGroups(items);
  assert.equal(sites.length, variants.length);
  assert.deepEqual(tags, [{ tag: '旅行', count: 1 }]);
  assert.deepEqual(tagSuggestions(items), ['旅行']);
  for (const { site, pages } of groups) {
    assert.equal(sites.find((row) => row.tag === site)?.count, pages.length);
    assert.deepEqual(new Set(filterPosts(items, { sourceSite: site })), new Set(pages));
  }
  assert.equal(JSON.stringify(items), before);
  assert.ok(items[1].url.includes('&t=50&list=music'));
  const untagged = { ...items[1], tags: [] };
  assert.deepEqual(filterPosts([untagged], { sourceSite: 'youtube.com' }), [untagged]);
});

test('site aliases do not combine unrelated domains, other Nico services or arbitrary mobile hosts', () => {
  for (const host of [
    'm.youtube.com.example',
    'notyoutube.com',
    'sp.nicovideo.jp.example',
    'm.example.org',
    'live.nicovideo.jp',
    'dic.nicovideo.jp',
    'docs.example.org',
    't.co',
    'bsky.app',
    'bsky.social',
    'misskey.io',
    'misskey.design',
    'mastodon.social',
    'm.example.social',
    'mastodon.jp',
    'mstdn.jp',
    'mobile.x.com.example',
    'm.pixiv.net.example',
    'vt.tiktok.com.example',
    'notinstagr.am',
    'old.reddit.com.example',
    'threads.net.example',
    'i.redd.it',
    'l.instagram.com',
  ]) {
    assert.equal(domainTag('https://' + host + '/?next=https://youtube.com'), host);
  }
  assert.equal(domainTag('https://M.YOUTUBE.COM.:443/shorts/demo1234567'), 'youtube.com');
  assert.equal(domainTag('https://nico.ms/im777/'), 'seiga.nicovideo.jp');
});

test('selectors exclude reactions on comments, unrelated works, dislikes, and inactive Shorts', async () => {
  const window = new Window({ url: youtube + '/shorts/demo1234567' });
  try {
    const body = window.document.body;
    const select = (selector: string) => socialTarget(body.querySelector(selector) as unknown as Element);
    body.innerHTML =
      '<ytd-reel-video-renderer><like-button-view-model><button aria-pressed="false">Like</button></like-button-view-model><button aria-label="Dislike" aria-pressed="false">Dislike</button><ytd-comment-view-model><button aria-label="Like" aria-pressed="false">Like</button></ytd-comment-view-model></ytd-reel-video-renderer>';
    assert.equal(select('button'), undefined);
    body.firstElementChild!.setAttribute('is-active', '');
    assert.equal(select('button')?.url, video);
    assert.equal(select('[aria-label="Dislike"]'), undefined);
    assert.equal(select('ytd-comment-view-model button'), undefined);
    window.happyDOM.setURL(pixiv + '/novel/show.php?id=777');
    body.innerHTML =
      '<button aria-label="ブックマーク" aria-pressed="false"></button><aside><button aria-label="いいね！"></button></aside>';
    assert.equal(select('button')?.action, 'bookmark');
    assert.equal(select('aside button'), undefined);
  } finally {
    await window.happyDOM.close();
  }
});

test('Shortsで操作欄がプレーヤーの外にあるときは同じ動画のタイトルリンクを照合する', async () => {
  const win = new Window({ url: youtube + '/shorts/demo1234567?si=test' });
  try {
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <ytd-reel-video-renderer>
        <div id="shorts-player"><a class="ytp-title-link" href="/shorts/demo1234567"></a></div>
        <reel-action-bar-view-model>
          <like-button-view-model><button aria-pressed="false" aria-label="他 1.7万 人もこの動画を高く評価しました"></button></like-button-view-model>
          <button aria-label="保存"></button>
        </reel-action-bar-view-model>
      </ytd-reel-video-renderer>
      <ytd-reel-video-renderer><button aria-pressed="false" aria-label="高評価"></button></ytd-reel-video-renderer>`;
    const [like, menu, next] = doc.querySelectorAll('button');
    assert.equal(socialTarget(like)?.url, video);
    assert.equal(socialTarget(like)?.action, 'like');
    assert.equal(socialTarget(menu)?.menu, true);
    assert.equal(socialTarget(next), undefined);

    const title = doc.querySelector('a')!;
    for (const href of ['/shorts/other000001', 'https://other.example/shorts/demo1234567', '/shorts/']) {
      title.href = href;
      assert.equal(socialTarget(like), undefined);
      assert.equal(socialTarget(menu), undefined);
    }
    title.remove();
    assert.equal(socialTarget(like), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('pixiv reads the bookmark icon but respects explicit state and excludes other works', async () => {
  const win = new Window({ url: pixiv + '/artworks/101' });
  const doc = win.document as unknown as Document;
  try {
    doc.body.innerHTML = `<main>
      <div class="gtm-main-bookmark"><button><svg><path fill="#ff4060"/></svg></button></div>
      <button data-tooltip="ブックマークを解除"></button>
      <button data-click-label="bookmark"><svg class="hover:text-[#ff4060]"></svg></button>
      <button id="unnamed" aria-pressed="false"><svg fill="#ff4060"></svg></button>
      <button class="gtm-main-bookmark" aria-label="ブックマークを解除しました"><svg fill="#ff4060"></svg></button>
      <button aria-label="シェア"><svg fill="#ff4060"></svg></button>
      <a href="/artworks/102"><button><svg fill="#ff4060"></svg></button></a>
      <div data-illust-id="102"><button aria-label="ブックマーク"></button></div>
      <div data-comment-id="3"><button class="gtm-main-bookmark"></button></div>
      <li><button aria-label="ブックマーク"></button></li>
    </main>`;
    const select = (selector: string) => socialTarget(doc.querySelector(selector)!);
    const heart = select('path')!;
    assert.equal(heart.action, 'bookmark');
    assert.equal(heart.active(), true);
    heart.element.setAttribute('aria-pressed', 'false');
    assert.equal(heart.active(), false);
    heart.element.removeAttribute('aria-pressed');
    heart.element.setAttribute('data-bookmarked', 'false');
    assert.equal(heart.active(), false);
    assert.equal(select('[data-tooltip]')?.active(), true);
    assert.equal(select('[data-click-label]')?.active(), false);
    assert.equal(select('[aria-label="ブックマークを解除しました"]')?.active(), false);
    const unnamed = select('#unnamed')!;
    assert.equal(unnamed.active(), false);
    unnamed.element.removeAttribute('aria-pressed');
    assert.equal(unnamed.active(), true);
    for (const selector of [
      '[aria-label="シェア"] svg',
      'a button',
      '[data-illust-id] button',
      '[data-comment-id] button',
      'li button',
    ])
      assert.equal(select(selector), undefined, selector);
  } finally {
    await win.happyDOM.close();
  }
});

test('pixiv の赤いハートは表示中のイラストに対応する編集リンクだけを認める', async () => {
  const url = pixiv + '/artworks/101';
  const win = new Window({ url });
  const doc = win.document as unknown as Document;
  try {
    doc.body.innerHTML = `<main><div><a href="/bookmark_add.php?type=illust&amp;illust_id=101">
      <svg class="fill-current text-[#ff4060]"><g><path class="fill-[#ff4060]"/></g></svg>
    </a></div></main>`;
    const link = doc.querySelector('a')!;
    const heart = () => socialTarget(doc.querySelector('path')!);
    assert.equal(heart()?.action, 'bookmark');
    assert.equal(heart()?.url, url);
    assert.equal(heart()?.element, link);
    assert.equal(heart()?.active(), true);
    for (const href of [
      '/bookmark_add.php?type=illust&illust_id=102',
      '/bookmark_add.php?type=novel&illust_id=101',
      '/bookmark_add.php?type=illust&illust_id=101&illust_id=102',
      'https://example.org/bookmark_add.php?type=illust&illust_id=101',
    ]) {
      link.href = href;
      assert.equal(heart(), undefined, href);
    }
  } finally {
    await win.happyDOM.close();
  }
});

test('pixiv follows a replaced heart only for the same work and anchors the review to the new button', async () => {
  const url = pixiv + '/artworks/101';
  const win = new Window({ url });
  const doc = win.document as unknown as Document;
  const actions: string[] = [];
  const anchors: Element[] = [];
  let click!: (event: unknown) => void;
  const stub = {
    defaultView: win,
    addEventListener(name: string, fn: typeof click) {
      if (name === 'click') click = fn;
    },
    removeEventListener() {},
  } as unknown as Document;
  const stop = startSocialCapture(stub, {
    async save(link, action) {
      actions.push(action + ' ' + link);
      return createBookmark({ url: link, title: '', text: '' });
    },
    saved(_page, anchor) {
      anchors.push(anchor);
    },
    failed(error) {
      throw error;
    },
  });
  try {
    doc.body.innerHTML =
      '<main>' +
      '<div><i></i><button aria-label="ブックマーク"></button><span></span></div>'.repeat(5) +
      '</main>';
    const [heart, other, like, reused, undo] = doc.querySelectorAll('button');
    const fire = (target: Element) => click({ isTrusted: true, button: 0, target });
    for (const target of [heart, other, like, reused, undo]) fire(target);
    heart.outerHTML = '<button id="new" aria-label="ブックマークを解除"></button>';
    other.outerHTML = '<button data-illust-id="102" aria-label="ブックマークを解除"></button>';
    like.outerHTML = '<button aria-label="いいね！" disabled></button>';
    reused.setAttribute('data-illust-id', '102');
    reused.setAttribute('aria-pressed', 'true');
    undo.outerHTML = '<button id="undo" aria-label="ブックマークを解除"></button>';
    fire(doc.getElementById('undo')!);
    await new Promise((resolve) => setTimeout(resolve, 900));
    assert.deepEqual(actions, ['bookmark ' + url]);
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0], doc.getElementById('new'));
  } finally {
    stop();
    await win.happyDOM.close();
  }
});

test('existing user tags and edited bookmarks survive subsequent actions', async () => {
  assert.equal(domainTag('https://www.Note.com:443/read?id=42'), 'note.com');
  assert.equal(domainTag('https://docs.example.com/a'), 'docs.example.com');
  assert.equal(domainTag('https://twitter.com/example/status/55'), 'x.com');
  assert.equal(sourceSite({ url: video }), 'youtube.com');
  const item = { title: '', url: pixiv + '/artworks/644123', text: '' };
  const first = await saveBookmark(item, 'capture', undefined, 'like');
  assert.deepEqual(first.tags, []);
  assert.ok(unorganized(first));
  await updateTags([first.id], ['絵']);
  await saveBookmark({ ...item, title: '手入力した題名', memo: '自分のメモ' }, 'edit');
  const both = await saveBookmark(item, 'capture', undefined, 'bookmark');
  assert.equal(both.savedAt, first.savedAt);
  assert.equal(both.title, '手入力した題名');
  assert.equal(both.memo, '自分のメモ');
  assert.deepEqual(both.tags, ['絵']);
  assert.equal(unorganized(both), false);
  assert.deepEqual(both.social, { network: 'pixiv', actions: ['like', 'bookmark'] });
  assert.equal((await saveBookmark(item, 'capture', undefined, 'bookmark')).updatedAt, both.updatedAt);
  assert.deepEqual(filterPosts([both], { text: 'pixiv ブックマーク' }), [both]);
  for (const [fmt, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const)
    assert.deepEqual(parseImport(encode([both]), fmt).posts, [both]);
  assert.equal(await mergeRemote({ ...both, updatedAt: '2098-01-01T00:00:00.000Z' }), true);
  assert.deepEqual((await listPosts()).find((p) => p.id === both.id)?.tags, ['絵']);
});

test('保存元の表示では既存タグ・更新日時・同期待ち・旧設定を変更しない', async (t) => {
  const before = await getMeta('settings');
  const settings = { domainTags: false, indexArticles: false };
  await setMeta('settings', settings);
  t.after(() => setMeta('settings', before));
  const post: CapturedPost = {
    kind: 'post',
    id: '7788995544',
    url: 'https://x.com/demo/status/7788995544',
    text: '',
    postedAt: null,
    media: [],
    links: [],
    author: { name: 'demo', handle: 'demo' },
    source: 'like',
  };
  const x = await savePost(post);
  const note = await saveBookmark(
    { url: 'https://note.com/fixture/n/n7778899', title: '資料', text: '' },
    'new',
  );
  t.after(() => removePosts([x.id, note.id]));
  assert.deepEqual(x.tags, []);
  assert.deepEqual(note.tags, []);
  await updateTags([x.id], ['X.COM', '資料']);
  await updateTags([note.id], ['読書']);
  const read = async () => (await listPosts()).filter((card) => card.id === x.id || card.id === note.id);
  const saved = await read();
  for (const card of saved) await markSynced(card.id, card.updatedAt);
  const pending = await listPending();
  assert.deepEqual(tagGroups(saved).sites, [
    { tag: 'note.com', count: 1 },
    { tag: 'x.com', count: 1 },
  ]);
  assert.deepEqual(
    filterPosts(saved, { sourceSite: 'note.com' }).map((card) => card.id),
    [note.id],
  );
  assert.deepEqual(await read(), saved);
  assert.deepEqual(await listPending(), pending);
  assert.deepEqual(await getMeta('settings'), settings);
  const captured = await savePost({ ...post, source: 'bookmark' });
  assert.deepEqual(captured.tags, ['X.COM', '資料']);
  assert.equal(matchesMcpTag(captured, 'X.COM'), false);
  assert.equal(matchesMcpTag(captured, '資料'), true);
});

test('take the title from the matching YouTube tab only', () => {
  assert.equal(youtubeTabTitle(video, { url: video + '&list=WL', title: '(12) 木の棚 - YouTube' }), '木の棚');
  assert.equal(
    youtubeTabTitle(video, { url: youtube + '/shorts/demo1234567', title: 'DIY - 初級 - YouTube' }),
    'DIY - 初級',
  );
  assert.equal(youtubeTabTitle(video, { url: video, title: '(1) YouTube' }), '');
  assert.equal(youtubeTabTitle(video, { url: video, title: '' }), '');
  assert.equal(youtubeTabTitle(video, { url: video.replace('demo', 'else'), title: '別の動画' }), '');
  assert.equal(
    youtubeTabTitle(pixiv + '/artworks/123', { url: pixiv + '/artworks/123', title: '対象外' }),
    '',
  );
});

test('YouTube description selections must be from this video in the top frame', () => {
  const tab = { url: video + '&list=WL', title: '(2) 木の棚 - YouTube' };
  const selection = { pageUrl: video, selectionText: '  01:20 棚板を固定\n02:40 仕上げ  ', frameId: 0 };
  for (const pageUrl of [video + '&t=77', youtube + '/shorts/demo1234567', youtube + '/live/demo1234567']) {
    assert.deepEqual(youtubeDescriptionDraft({ ...selection, pageUrl }, tab), {
      url: video,
      title: '木の棚',
      text: '01:20 棚板を固定\n02:40 仕上げ',
    });
  }
  for (const change of [
    { pageUrl: video.replace('demo', 'next') },
    { pageUrl: youtube + '/feed/history' },
    { pageUrl: video.replace('youtube.com', 'youtube.com.example') },
    { frameId: 3 },
    { selectionText: '  ' },
    { selectionText: undefined },
  ]) {
    assert.equal(youtubeDescriptionDraft({ ...selection, ...change }, tab), undefined);
  }
  assert.equal(youtubeDescriptionDraft(selection, {}), undefined);
});

test('selected YouTube descriptions append once, keep user edits, and survive like, search and backup', async () => {
  const url = youtube + '/watch?v=clip1234567';
  const tab = { url: url + '&t=92&list=WL', title: '組み立ての解説 - YouTube' };
  const draft = (selectionText: string) => youtubeDescriptionDraft({ pageUrl: tab.url, selectionText }, tab)!;
  const saved = await saveBookmark(
    { url, title: '自分の題名', text: '手入力した概要', memo: '自分のメモ', postedAt: '2025-03-14' },
    'new',
  );
  try {
    await updateTags([saved.id], ['工作']);
    await saveBookmark({ url, title: tab.title, text: '' }, 'capture', undefined, 'like');
    const excerpt = '棚板を固定\n仕上げに蜜蝋ワックス';
    const page = await saveBookmark(draft(excerpt), 'append-description');
    assert.equal(page.text, '手入力した概要\n\n' + excerpt);
    assert.equal(page.memo, saved.memo);
    assert.equal(page.title, saved.title);
    assert.equal(page.savedAt, saved.savedAt);
    assert.equal(page.postedAt, saved.postedAt);
    assert.deepEqual(page.tags, ['工作']);
    assert.deepEqual(page.social?.actions, ['like']);
    assert.equal((await saveBookmark(draft(excerpt), 'append-description')).updatedAt, page.updatedAt);
    const again = await saveBookmark({ url, title: tab.title, text: '' }, 'capture', undefined, 'bookmark');
    assert.deepEqual(filterPosts([again], { text: '高評価 再生リスト 蜜蝋ワックス メモ' }), [again]);
    assert.deepEqual(filterPosts([again], { text: '高評価 -蜜蝋' }), []);
    for (const [format, encode] of [
      ['json', exportJSON],
      ['csv', exportCSV],
    ] as const) {
      assert.deepEqual(parseImport(encode([again]), format).posts, [again]);
    }
    await assert.rejects(saveBookmark(draft('a'.repeat(100000)), 'append-description'), /10万文字/);
    assert.deepEqual(
      (await listPosts()).filter((p) => p.url === url),
      [again],
    );
  } finally {
    await removePosts([saved.id]);
  }
});

test('a selection can create a YouTube bookmark without adding a like', async () => {
  const url = youtube + '/watch?v=clip7654321';
  const page = await saveBookmark(
    youtubeDescriptionDraft({ pageUrl: url, selectionText: '道具の一覧' }, { url, title: '工作 - YouTube' })!,
    'append-description',
  );
  try {
    assert.equal(page.title, '工作');
    assert.equal(page.social, undefined);
    assert.equal(page.text, '道具の一覧');
    const liked = await saveBookmark({ url, title: '工作', text: '' }, 'capture', undefined, 'like');
    assert.equal(liked.id, page.id);
    assert.equal(liked.text, page.text);
    assert.deepEqual(liked.social?.actions, ['like']);
  } finally {
    await removePosts([page.id]);
  }
});

test('YouTube likes and playlists use the tab title, tags and saved URL', async () => {
  const title = youtubeTabTitle(video, { url: video + '&list=WL', title: '(3) 木の棚 - YouTube' });
  const first = await saveBookmark({ url: video, title, text: '' }, 'capture', undefined, 'like');
  const page = await saveBookmark({ url: video, title, text: '' }, 'capture', undefined, 'bookmark');
  assert.equal(page.id, first.id);
  assert.equal(page.savedAt, first.savedAt);
  assert.equal(page.title, '木の棚');
  assert.equal(page.url, video);
  assert.deepEqual(page.social, { network: 'youtube', actions: ['like', 'bookmark'] });
  assert.deepEqual(page.tags, []);
  assert.equal(sourceSite(page), 'youtube.com');
  assert.deepEqual(filterPosts([page], { text: '木の棚 高評価' }), [page]);
  for (const [format, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    assert.deepEqual(parseImport(encode([page]), format).posts, [page]);
  }
});

test('liking a manually bookmarked YouTube video preserves personal edits and save date', async () => {
  const url = youtube + '/watch?v=manual12345';
  const saved = await saveBookmark({ url, title: '手入力した題名', text: '自分のメモ' }, 'new');
  await updateTags([saved.id], ['保存したいタグ']);
  const page = await saveBookmark({ url, title: 'タブの題名', text: '' }, 'capture', undefined, 'like');
  assert.equal(page.savedAt, saved.savedAt);
  assert.deepEqual(page.tags, ['保存したいタグ']);
  assert.deepEqual(page.social, { network: 'youtube', actions: ['like'] });
  assert.deepEqual(filterPosts([page], { text: '手入力した題名 自分のメモ' }), [page]);
});
