import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import 'fake-indexeddb/auto';
import { readPageMetadata } from '../src/lib/bookmark';
import { isolatedMetadata } from './isolated-metadata';
import { firstPublication } from '../src/lib/publication';
import { cardPublication } from '../src/content/publication';
import { startSocialCapture } from '../src/content/social';
import { socialNetworks, socialOrigins, type SocialNetwork } from '../src/lib/social';
import {
  saveBookmark,
  listPosts,
  listPending,
  markSynced,
  removePosts,
  updateMemo,
} from '../src/lib/repository';
import { fillSavedPublication } from '../src/integrations/revisit/post';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { demoPosts } from '../src/ui/demo';
import { filterPosts } from '../src/lib/query';

const youtube = socialOrigins.youtube + '/watch?v=work1234567';
const work = socialOrigins.pixiv + '/artworks/44491112';
const sameDay = '2025-02-03';
const stamp = '2025-02-03T11:20:31+09:00';
const utc = '2025-02-03T02:20:31.000Z';
const signal = new AbortController().signal;
const ld = (value: unknown) => '<script type="application/ld+json">' + JSON.stringify(value) + '</script>';

// Match how Chrome serializes executeScript functions without module bindings.
async function fromPage(url: string, head: string, body = '') {
  const win = new Window({ url });
  try {
    const doc = win.document as unknown as Document;
    doc.head.innerHTML = '<title>題名</title><meta name="description" content="本文">' + head;
    doc.body.innerHTML = body;
    const result = isolatedMetadata(doc);
    assert.equal(result.url, url);
    assert.equal(result.text, '');
    assert.equal(result.title, '');
    assert.deepEqual(result.publicationDates, readPageMetadata(doc).publicationDates);
    return firstPublication(result.publicationDates);
  } finally {
    await win.happyDOM.close();
  }
}

test('publication fields keep date precision and reject incomplete dates and relative ages', () => {
  for (const raw of ['2025/2/3', '2025年2月3日', '· 2025-2-3', 'Feb 3, 2025', '2025.2.3 公開']) {
    assert.equal(firstPublication([raw]), sameDay);
  }
  assert.equal(firstPublication(['投稿日時：2025年2月3日（月） 9:32 投稿']), sameDay + 'T09:32');
  assert.equal(firstPublication(['2025-02-29', stamp]), utc);
  for (const raw of [
    '23時間前',
    '2 days ago',
    '2025',
    '2-03',
    '02/03/2025',
    '編集日 2025/02/03',
    '2025-02-31',
    '2025年2月3日 24:00',
  ]) {
    assert.equal(firstPublication([raw]), undefined, raw);
  }
});

test('YouTube prefers publication over upload and ignores unrelated videos and stale head metadata', async () => {
  const video =
    '<meta itemprop="videoId" content="work1234567"><meta itemprop="uploadDate" content="2025-01-01">';
  const canonical = '<link rel="canonical" href="' + youtube + '">';
  assert.equal(
    await fromPage(
      youtube + '&list=WL',
      canonical + video + '<meta itemprop="datePublished" content="' + stamp + '">',
    ),
    utc,
  );
  assert.equal(
    await fromPage(socialOrigins.youtube + '/shorts/work1234567', canonical + video),
    '2025-01-01',
  );
  assert.equal(
    await fromPage(youtube, ld({ '@type': 'VideoObject', url: youtube, uploadDate: sameDay })),
    sameDay,
  );
  assert.equal(await fromPage(youtube, video.replace('work', 'next')), undefined);
  assert.equal(await fromPage(youtube, canonical.replace('work', 'next') + video), undefined);
  assert.equal(
    await fromPage(
      youtube,
      '',
      '<ytd-watch-flexy video-id="next1234567"><meta itemprop="datePublished" content="' +
        stamp +
        '"></ytd-watch-flexy>',
    ),
    undefined,
  );
  assert.equal(
    await fromPage(
      youtube,
      '',
      '<div id="info-strings"><yt-formatted-string>2025/02/03</yt-formatted-string></div>',
    ),
    sameDay,
  );
});

test('pixiv illustration, novel, Nico video and Seiga preserve work-level dates only', async () => {
  const others =
    '<aside><time datetime="2020-03-02"></time></aside><div data-ga4-label="comment"><time datetime="2024-01-01"></time></div>';
  assert.equal(
    await fromPage(
      work,
      '',
      '<main>' + others + '<figcaption><time datetime="' + stamp + '"></time></figcaption></main>',
    ),
    utc,
  );
  assert.equal(
    await fromPage(
      work,
      '',
      '<main><section data-illust-id="44491113"><time datetime="' + stamp + '"></time></section></main>',
    ),
    undefined,
  );
  assert.equal(
    await fromPage(
      socialOrigins.pixiv + '/novel/show.php?id=1254',
      ld({ '@type': 'CreativeWork', datePublished: stamp }),
    ),
    utc,
  );
  assert.equal(
    await fromPage(
      socialOrigins.niconico + '/watch/sm12001',
      '<meta property="video:release_date" content="' + stamp + '">',
    ),
    utc,
  );
  assert.equal(
    await fromPage(
      socialOrigins.seiga + '/seiga/im123',
      '',
      '<div class="illust_info"><span class="date">2025年2月3日 10:10 投稿</span></div>',
    ),
    sameDay + 'T10:10',
  );
});

test('post metadata skips Instagram, Threads and Reddit but covers TikTok and structured media on other services', async () => {
  const path = '/reel/alpha/';
  assert.equal(
    await fromPage(
      socialOrigins.instagram + path,
      '',
      '<article><a href="' +
        path +
        '?tag=1"><time datetime="' +
        stamp +
        '"></time></a><li><time datetime="2020-01-01"></time></li></article>',
    ),
    undefined,
  );
  assert.equal(
    await fromPage(
      socialOrigins.threads + '/@person/post/ABC',
      '',
      '<article><a href="/@other/post/DEF"><time datetime="' + stamp + '"></time></a></article>',
    ),
    undefined,
  );
  assert.equal(
    await fromPage(
      socialOrigins.tiktok + '/@test/video/9001',
      ld({ '@type': 'VideoObject', uploadDate: stamp }),
    ),
    utc,
  );
  assert.equal(
    await fromPage(
      socialOrigins.tiktok + '/@test/photo/9001',
      '',
      '<div data-e2e="browser-nickname"><span>test</span><span>· 2025-2-3</span></div>',
    ),
    sameDay,
  );
  assert.equal(
    await fromPage(
      socialOrigins.reddit + '/r/demo/comments/m99/abc/',
      '',
      '<shreddit-post permalink="/r/demo/comments/old/" created-timestamp="2020-01-01"></shreddit-post><shreddit-post permalink="/r/demo/comments/m99/" created-timestamp="' +
        stamp +
        '"></shreddit-post>',
    ),
    undefined,
  );
  assert.equal(
    await fromPage(
      'https://gallery.example/photo',
      ld({ '@type': 'ImageObject', datePublished: stamp, dateModified: '2026-01-01' }),
    ),
    utc,
  );
  assert.equal(
    await fromPage(
      'https://example.com/',
      ld({ '@type': 'Comment', datePublished: stamp }) + '<meta name="dateModified" content="2025-01-01">',
    ),
    undefined,
  );
});

test('feed dates are bound to the targeted post, not the feed, nested quotes, comments or replies', async () => {
  const cases: [SocialNetwork, string, string][] = [
    ['tiktok', '/@demo/video/12345', 'article'],
    ['bluesky', '/profile/demo.example/post/my_post', 'div data-testid="feedItem-by-demo.example"'],
    ['mastodon', '/@demo/12345', 'div class="status"'],
    ['misskey', '/notes/my_post', 'article'],
  ];
  for (const [network, path, tag] of cases) {
    const origin = socialOrigins[network],
      win = new Window({ url: origin + '/' });
    try {
      const doc = win.document as unknown as Document;
      doc.head.innerHTML = '<meta property="article:published_time" content="2024-04-01">';
      doc.body.innerHTML =
        '<article><time datetime="2024-01-14"></time></article><' +
        tag +
        '><button></button>' +
        '<blockquote><time datetime="2020-01-01"></time></blockquote><div data-comment-id="1"><time datetime="2024-02-02"></time></div>' +
        '<a href="' +
        path +
        '"><time id="own" datetime="' +
        stamp +
        '"></time></a></' +
        tag.split(' ')[0] +
        '>';
      const read = () => cardPublication(doc.querySelector('button')!, origin + path, network);
      assert.equal(read(), utc, network);
      doc.querySelector('#own')!.parentElement!.setAttribute('href', '/unrelated');
      assert.equal(read(), undefined, network);
    } finally {
      await win.happyDOM.close();
    }
  }
});

test('Meta services do not install click listeners or read dates on revisit', async () => {
  for (const host of [
    'www.instagram.com',
    'www.threads.com',
    'www.threads.net',
    'm.facebook.com',
    'fb.watch',
  ]) {
    const url = 'https://' + host + '/testdate/';
    const win = new Window({ url });
    const stub = {
      defaultView: win,
      addEventListener() {
        assert.fail('unexpected listener');
      },
    } as unknown as Document;
    try {
      startSocialCapture(stub, {
        async save() {
          return assert.fail();
        },
        saved() {
          assert.fail();
        },
        failed() {
          assert.fail();
        },
      })();
      const saved = await saveBookmark({ url, title: '', text: '' });
      await markSynced(saved.id, saved.updatedAt);
      await fillSavedPublication([url], async () => assert.fail('unexpected date read'), signal);
      assert.ok(!(await listPending()).some((item) => item.id === saved.id));
    } finally {
      await win.happyDOM.close();
    }
  }
});

test('reopening an existing bookmark fills only missing dates, queues sync and respects manual removal', async () => {
  const url = socialOrigins.niconico + '/watch/sm88192351';
  const missing = async () => assert.fail('unexpected metadata read');
  await fillSavedPublication([url], missing, signal);
  const original = await saveBookmark(
    { url, title: '自分の題名', text: '説明', memo: 'メモ' },
    'capture',
    undefined,
    'like',
  );
  await markSynced(original.id, original.updatedAt);
  const item = async () => (await listPosts()).find((p) => p.id === original.id)!;
  await fillSavedPublication([url + '?from=search', url], async () => stamp, signal);
  const dated = await item();
  assert.deepEqual(dated, { ...original, postedAt: utc, updatedAt: dated.updatedAt });
  assert.ok((await listPending()).some((p) => p.id === original.id && p.postedAt === utc));
  await fillSavedPublication([url], missing, signal);
  const cleared = await saveBookmark({ ...original, postedAt: '' }, 'edit');
  await fillSavedPublication([url], missing, signal);
  assert.deepEqual(await saveBookmark({ ...original, postedAt: stamp }, 'capture'), cleared);
  for (const [fmt, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const)
    assert.deepEqual(parseImport(encode([cleared]), fmt).posts, [cleared]);
  const corrected = await saveBookmark({ ...original, postedAt: sameDay }, 'edit');
  assert.equal(corrected.postedAt, sameDay);
  assert.equal(corrected.postedAtCleared, undefined);
  await removePosts([original.id]);
  await fillSavedPublication([url], missing, signal);
});

test('navigation, deletion, cancellation or concurrent edits prevent stale publication updates', async () => {
  const url = socialOrigins.youtube + '/watch?v=wait1234567';
  const page = await saveBookmark({ url, title: '', text: '' });
  const controller = new AbortController();
  await fillSavedPublication(
    [url],
    async () => {
      controller.abort();
      return stamp;
    },
    controller.signal,
  );
  await fillSavedPublication(
    [url],
    async () => {
      await updateMemo(page.id, 'new');
      return stamp;
    },
    signal,
  );
  const saved = (await listPosts()).find((p) => p.id === page.id)!;
  assert.equal(saved.memo, 'new');
  assert.equal(saved.postedAt, undefined);
  await fillSavedPublication(
    [url],
    async () => {
      await removePosts([page.id]);
      return stamp;
    },
    signal,
  );
  assert.ok(!(await listPosts()).some((p) => p.id === page.id));
});

test('sample dates span every service, sort separately from save dates, and put unknowns last', () => {
  const rows = demoPosts();
  for (const network of socialNetworks)
    assert.ok(
      rows.some(
        (p) =>
          p.kind === 'bookmark' &&
          (p.social?.network === network || p.url.startsWith(socialOrigins[network] + '/')) &&
          p.postedAt,
      ),
      network,
    );
  const sorted = filterPosts(rows, { sort: 'posted-asc' });
  assert.equal(sorted[0].postedAt, '2025-05-04');
  assert.equal(sorted.at(-1)?.postedAt, undefined);
});
