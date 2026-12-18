import { launchFixture } from './extension-fixture.mjs';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

// 架空の応答と一時的な拡張コピーだけで、設定から一覧の再表示まで確認する。
const root = await mkdtemp(join(tmpdir(), 'truefav-public-fixture-'));
let ctx;
try {
  const folder = join(root, 'extension');
  await cp(resolve(process.env.TRUEFAV_BUILD || 'dist'), folder, { recursive: true });
  const path = join(folder, 'manifest.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  manifest.host_permissions = ['bsky.app', 'misskey.io', 'mastodon.social', 'www.tiktok.com'].map(
    (site) => 'https://' + site + '/*',
  );
  await writeFile(path, JSON.stringify(manifest));
  ctx = await launchFixture(join(root, 'profile'), folder, { width: 1366, height: 920 });
  await ctx.route(/^https?:/, (route) => route.abort());
  ctx.setDefaultTimeout(8000);
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  // 拡張側の取得は応答を固定し、認証情報、参照元、転送の扱いを検査する。
  await worker.evaluate(() => {
    self.results = [];
    const did = 'did:plc:abcdefghijklmnopqrstuvwx';
    self.fetch = async (input, init = {}) => {
      const u = new URL(input);
      const route = u.host + u.pathname;
      if (
        init.credentials !== 'omit' ||
        init.referrerPolicy !== 'no-referrer' ||
        init.redirect !== 'error' ||
        new Headers(init.headers).has('authorization')
      ) {
        self.results.push('bad-options');
        throw Error('Unexpected credentials');
      }
      self.results.push(route);
      if (route === 'public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle')
        return Response.json({ did });
      if (route === 'public.api.bsky.app/xrpc/app.bsky.feed.getPosts') {
        const uri = u.searchParams.get('uris');
        const byAuthor = uri === 'at://did:web:quiet.example/app.bsky.feed.post/3quiet';
        if (byAuthor || uri === 'at://' + did + '/app.bsky.feed.post/3limited') {
          self.results.push(byAuthor ? 'restricted-author' : 'restricted-post');
          const labels = [{ val: '!no-unauthenticated' }];
          return Response.json({
            posts: [
              {
                uri,
                labels: byAuthor ? [] : labels,
                author: {
                  did: byAuthor ? 'did:web:quiet.example' : did,
                  handle: byAuthor ? 'quiet.example' : 'alice.example',
                  displayName: '非表示の人',
                  labels: byAuthor ? labels : [],
                },
                record: {
                  $type: 'app.bsky.feed.post',
                  text: '非表示の本文',
                  createdAt: '2026-10-01T12:00:00.000Z',
                },
              },
            ],
          });
        }
        return Response.json({
          posts: [
            {
              uri: 'at://' + did + '/app.bsky.feed.post/3abcxy2',
              author: { did, handle: 'alice.example', displayName: '青空の人' },
              record: { $type: 'app.bsky.feed.post', text: '空の試験用投稿' },
            },
          ],
        });
      }
      if (route === 'misskey.io/api/notes/show')
        return Response.json({
          id: '9npABC123',
          visibility: 'home',
          text: '鳥の試験用投稿',
          user: { username: 'tori', name: '小鳥の人' },
        });
      if (
        route === 'mastodon.social/api/v1/statuses/1234567' ||
        route === 'mastodon.social/api/v1/statuses/1234568'
      )
        return Response.json({
          id: u.pathname.split('/').at(-1),
          visibility: 'unlisted',
          account: { acct: 'sample', display_name: '手帳の人' },
          content: route.endsWith('1234567') ? '<p>手帳の試験用投稿</p>' : '<p>試験用の個別投稿</p>',
        });
      throw Error('Unexpected service');
    };
  });

  const ui = await ctx.newPage();
  await ui.goto(new URL('index.html', worker.url()).href);
  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.getByRole('tab', { name: 'SNS連携' }).click();
  await ui.getByLabel(/保存前に内容を確認/).uncheck();
  await ui.getByText('設定を保存しました').waitFor();
  for (const name of ['Bluesky', 'Misskey · misskey.io', 'Mastodon · mastodon.social', 'TikTok']) {
    await ui.getByLabel(name + 'と連携', { exact: true }).check();
    await ui.locator('input[aria-label="' + name + 'と連携"]:checked:enabled').waitFor({ state: 'attached' });
  }
  await ui.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();

  // 3つのタイムラインで別々の操作を試し、カードの本文と投稿者リンクを照合する。
  const samples = [
    [
      'https://bsky.app/',
      '<div data-testid="feedItem-by-alice.example"><a title="昨日" href="/profile/alice.example/post/3abcxy2"></a><button data-testid="likeBtn" aria-label="いいねする" onclick="this.ariaLabel=\'いいねを取り消す\'">操作</button></div>',
      '空の試験用投稿',
      '青空の人',
      'https://bsky.app/profile/alice.example',
    ],
    [
      'https://misskey.io/',
      '<article><header><a href="/notes/9npABC123">time</a></header><footer><button onclick="this.firstChild.className=\'ti ti-minus\'"><i class="ti ti-plus"></i>操作</button></footer></article>',
      '鳥の試験用投稿',
      '小鳥の人',
      'https://misskey.io/@tori',
    ],
    [
      'https://mastodon.social/home',
      '<div class="status" data-id="1234567"><a href="/@sample/1234567" class="status__relative-time"></a><button aria-label="お気に入り" aria-pressed="false" onclick="this.ariaPressed=\'true\'">操作</button></div>',
      '手帳の試験用投稿',
      '手帳の人',
      'https://mastodon.social/@sample',
    ],
  ];
  const cards = ui.locator('.post-grid .bookmark-card');
  async function openFixture(url, html) {
    const page = await ctx.newPage();
    await page.route(url, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' + html }),
    );
    await page.goto(url);
    return page;
  }

  async function clickOnFixture(url, html) {
    const page = await openFixture(url, html);
    await page.waitForTimeout(500);
    await page.getByRole('button').click();
  }

  for (const [url, html, body, author, profile] of samples) {
    await clickOnFixture(url, html);
    const card = cards.filter({ hasText: body });
    await card.waitFor();
    assert.equal(await card.locator('a.author-name').getAttribute('href'), profile);
    assert.equal(await card.locator('a.author-name').textContent(), author);
    console.log('PASS: ' + new URL(url).host + ' saved body and profile');
  }

  // 個別投稿の反応一覧は同じ投稿に属する。タイムラインでのいいねと1枚にまとめる。
  const post = '/profile/alice.example/post/3abcxy2';
  await clickOnFixture(
    'https://bsky.app' + post,
    `<div data-testid="postThreadItem-by-alice.example">
      <a aria-label="リポスト" href="${post}/reposted-by"></a>
      <a aria-label="引用" href="${post}/quotes"></a>
      <a aria-label="いいね" href="${post}/liked-by"></a>
      <button data-testid="postBookmarkBtn" aria-label="保存済投稿へ追加"
        onclick="this.ariaLabel='保存済投稿から削除'">保存</button></div>`,
  );
  const combined = cards.filter({ hasText: '空の試験用投稿' });
  await combined.getByText(/Bluesky · (いいね・保存|保存・いいね)/).waitFor();
  assert.equal(await cards.count(), 3);
  assert.equal(await combined.locator('a.original-link').getAttribute('href'), 'https://bsky.app' + post);

  // Mastodonの個別投稿では、件数と操作名が別要素にある。「いいね」と「投稿を保存」を同じカードに残す。
  const byUrl = (url) => cards.filter({ has: ui.locator('a.original-link[href="' + url + '"]') });
  const status = 'https://mastodon.social/@sample/1234568';
  const mastodon = await openFixture(
    status,
    `<article data-id="1234568">
      <header><a href="/@sample/1234568"><time>昨日</time></a></header>
      <footer>
        <button aria-pressed="false" aria-labelledby="like-label" onclick="this.ariaPressed='true'"><span>123</span></button>
        <span id="like-label">いいね</span>
        <button aria-pressed="false" onclick="this.ariaPressed='true'"><span class="sr-only">投稿を保存</span></button>
      </footer></article>`,
  );
  await mastodon.waitForTimeout(500);
  const statusCard = byUrl(status);
  await mastodon.getByRole('button', { name: 'いいね' }).click();
  await statusCard.getByText('Mastodon · お気に入り', { exact: true }).waitFor();
  await mastodon.getByRole('button', { name: '投稿を保存' }).click();
  const bothActions = statusCard.getByText(/Mastodon · (お気に入り・ブックマーク|ブックマーク・お気に入り)/);
  await bothActions.waitFor();
  assert.equal(await statusCard.count(), 1);

  // TikTokの日本語表示では押下属性がなく、操作名と件数を組み合わせたラベルが変わる。
  const video = 'https://www.tiktok.com/@sample/video/7123456789012345678';
  await clickOnFixture(
    video,
    `<article data-e2e="recommend-list-item-container">
      <div role="button" data-e2e="favorite-icon" aria-label="お気に入りに追加します。669人がお気に入りに追加しています"
        onclick="this.ariaLabel='お気に入りから削除します。670人がお気に入りに追加しています'">
        <strong data-e2e="favorite-count">669</strong>
      </div></article>`,
  );
  const savedVideo = byUrl(video);
  await savedVideo.getByText('TikTok · セーブ', { exact: true }).waitFor();
  assert.equal(await savedVideo.count(), 1);

  // 投稿者の指定はDID、投稿の指定はハンドル経由で検査。日時は画面にある値だけ残す。
  const quiet = '/profile/did:web:quiet.example/post/3quiet';
  const limited = '/profile/alice.example/post/3limited';
  const shown = '2026-11-02T00:00:00.000Z';
  const revisited = '2026-11-03T00:00:00.000Z';
  async function checkRestrictedPost(path, date) {
    const restricted = byUrl('https://bsky.app' + path);
    await restricted.waitFor();
    assert.match(await restricted.innerText(), /Bluesky · 保存/);
    assert.equal(await restricted.locator('.post-text, a.author-name, .social-handle').count(), 0);
    const dates = restricted.locator('time.publication-date');
    if (date) assert.equal(await dates.getAttribute('datetime'), date);
    else assert.equal(await dates.count(), 0);
  }
  for (const [path, handle, date] of [
    [quiet, 'quiet.example', undefined],
    [limited, 'alice.example', shown],
  ]) {
    await clickOnFixture(
      'https://bsky.app/',
      `<div data-testid="feedItem-by-${handle}"><a title="${date ?? '昨日'}" href="${path}"></a>
        <button data-testid="postBookmarkBtn" aria-label="保存する" onclick="this.ariaLabel='保存を解除'">操作</button></div>`,
    );
    await checkRestrictedPost(path, date);
  }

  // 日時のないカードの個別投稿を開き、画面の日時は補完するがAPIに再照会しないことを確認。
  await openFixture(
    'https://bsky.app' + quiet,
    `<meta property="article:published_time" content="${revisited}"><meta name="description" content="再訪時の本文">`,
  );
  await checkRestrictedPost(quiet, revisited);
  await ui.reload();
  await cards.nth(6).waitFor();
  assert.equal(await cards.count(), 7);
  await combined.getByText(/Bluesky · (いいね・保存|保存・いいね)/).waitFor();
  await bothActions.waitFor();
  assert.equal(await statusCard.count(), 1);
  assert.equal(
    await statusCard.locator('a.author-name').getAttribute('href'),
    'https://mastodon.social/@sample',
  );
  assert.match(await statusCard.innerText(), /試験用の個別投稿/);
  await savedVideo.getByText('TikTok · セーブ', { exact: true }).waitFor();
  assert.equal(await savedVideo.count(), 1);
  await checkRestrictedPost(quiet, revisited);
  await checkRestrictedPost(limited, shown);
  const calls = await worker.evaluate(() => self.results);
  assert.deepEqual(calls, [
    'public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle',
    'public.api.bsky.app/xrpc/app.bsky.feed.getPosts',
    'misskey.io/api/notes/show',
    'mastodon.social/api/v1/statuses/1234567',
    'public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle',
    'public.api.bsky.app/xrpc/app.bsky.feed.getPosts',
    'mastodon.social/api/v1/statuses/1234568',
    'mastodon.social/api/v1/statuses/1234568',
    'public.api.bsky.app/xrpc/app.bsky.feed.getPosts',
    'restricted-author',
    'public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle',
    'public.api.bsky.app/xrpc/app.bsky.feed.getPosts',
    'restricted-post',
  ]);
  console.log(
    'PASS: seven cards after reload, both Mastodon actions, TikTok save, and restricted Bluesky posts',
  );
} finally {
  await ctx?.close();
  await rm(root, { recursive: true, force: true });
}
