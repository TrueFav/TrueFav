import { launchFixture } from './extension-fixture.mjs';
import { mkdtemp, mkdir, readdir, readFile, writeFile, rm, stat, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

// Grant only the isolated copy access to the two intercepted test sites.
const root = await mkdtemp(resolve(tmpdir(), 'truefav-social-'));
const extension = resolve(root, 'extension');

// OneDrive では一覧のファイル種別だけで判断すると画像や翻訳が欠けることがある。
// 個々のパスを確認して内容だけをコピーし、読み取り専用属性を引き継がない。
async function copyExtension(source, destination) {
  await mkdir(destination, { recursive: true });
  for (const name of await readdir(source)) {
    const input = join(source, name);
    const output = join(destination, name);
    assert.equal(await realpath(input), input, 'Test build must not contain links');
    const info = await stat(input);
    if (info.isDirectory()) await copyExtension(input, output);
    else if (info.isFile()) await writeFile(output, await readFile(input));
  }
}

let ctx;
try {
  const source = await realpath(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist');
  await copyExtension(source, extension);
  const file = resolve(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.host_permissions = ['https://www.pixiv.net/*', 'https://www.youtube.com/*'];
  await writeFile(file, JSON.stringify(manifest));
  ctx = await launchFixture(resolve(root, 'profile'), extension, { width: 1366, height: 920 });
  ctx.setDefaultTimeout(7500);
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  await worker.evaluate(() => {
    self.videoCalls = [];
    self.fetch = async (input) => {
      self.videoCalls.push(String(input));
      throw Error('Unexpected request');
    };
  });
  const ui = await ctx.newPage();
  await ui.route('https://embed.pixiv.net/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="#426779"/></svg>',
    }),
  );
  const settings = async () => {
    await ui.getByRole('button', { name: '設定とデータ管理' }).click();
    await ui.getByRole('tab', { name: 'SNS連携' }).click();
  };
  const close = async () =>
    ui.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();
  const cards = ui.locator('.post-grid .bookmark-card');
  await ui.goto('chrome-extension://' + id + '/index.html');
  await ui.getByText('最初の「好き」を集めよう。').waitFor();
  const pixiv = await ctx.newPage();
  const yt = await ctx.newPage();
  await pixiv.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
    <main><figure><figcaption><h1>森のいろ</h1>
    <footer><ul><li><a href="/tags/自然/artworks">自然</a></li><li><a href="/tags/苔/artworks">苔</a></li></ul></footer></figcaption></figure>
    <button data-ga4-label="bookmark_button" aria-pressed="false" onclick="this.ariaPressed=this.ariaPressed==='false'?'true':'false'">ハート</button>
    <button aria-label="いいね！" onclick="this.disabled=true">いいね！</button>
    <li><button data-ga4-label="bookmark_button" aria-pressed="false" onclick="this.ariaPressed='true'">別作品</button></li></main>
    <aside><h2><a href="/users/7788">絵描きさん</a></h2></aside>`,
    }),
  );
  await yt.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
    <title>(3) 木の棚 - YouTube</title>
    <ytd-watch-metadata>
    <like-button-view-model><button aria-pressed="false" onclick="this.ariaPressed=this.ariaPressed==='false'?'true':'false'">高評価</button></like-button-view-model>
    <button aria-label="保存" onclick="document.querySelector('ytd-add-to-playlist-renderer').hidden=false">保存</button>
    </ytd-watch-metadata>
    <ytd-add-to-playlist-renderer hidden><ytd-playlist-add-to-option-renderer><tp-yt-paper-checkbox role="checkbox" aria-checked="false" onclick="this.setAttribute('aria-checked','true')">後で見る</tp-yt-paper-checkbox></ytd-playlist-add-to-option-renderer></ytd-add-to-playlist-renderer>
    <ytd-comment-view-model><button aria-label="高く評価" aria-pressed="false" onclick="this.ariaPressed='true'">コメント</button></ytd-comment-view-model>`,
    }),
  );
  await pixiv.goto('https://www.pixiv.net/artworks/101?tracking=xyz');
  await pixiv.getByText('ハート').click();
  await pixiv.waitForTimeout(850);
  assert.equal(await cards.count(), 0);
  await pixiv.reload();
  await settings();
  assert.equal(await ui.getByRole('dialog').locator('input[type="password"]').count(), 0);
  assert.equal(await ui.getByText(/APIキー|YouTube Data API/).count(), 0);
  assert.ok(await ui.getByLabel(/保存前に内容を確認/).isChecked());
  await ui.getByLabel(/保存前に内容を確認/).uncheck();
  await ui.getByText('設定を保存しました').waitFor();
  await ui.getByLabel('pixivと連携').check();
  await ui.getByText('pixivの連携を開始しました').waitFor();
  await ui.getByLabel('YouTubeと連携').check();
  await ui.getByText('YouTubeの連携を開始しました').waitFor();
  await ui.waitForTimeout(300);
  await mkdir('test-results', { recursive: true });
  await ui.screenshot({ path: 'test-results/social-settings.png' });
  await ui.setViewportSize({ width: 390, height: 844 });
  assert.ok(await ui.locator('.settings-dialog').evaluate((d) => d.scrollWidth <= d.clientWidth));
  await ui.setViewportSize({ width: 1366, height: 920 });
  await close();
  await pixiv.getByText('別作品').click();
  // Two separate locator actions may be more than 700 ms apart when a
  // background tab is throttled. Test an actual immediate undo.
  await pixiv.getByText('ハート').dblclick();
  await pixiv.waitForTimeout(950);
  assert.equal(await cards.count(), 0);
  await pixiv.getByText('ハート').click();
  await cards.getByText('pixiv · ブックマーク').waitFor();
  await pixiv.locator('#truefav-capture-panel').waitFor();
  await pixiv.getByText('いいね！').click();
  await cards.getByText('pixiv · いいね・ブックマーク').waitFor();
  assert.equal(await cards.locator('.card-site').count(), 0);
  assert.equal(await cards.count(), 1);
  assert.equal(await cards.locator('.page-title').textContent(), '森のいろ');
  assert.equal(await cards.locator('.author-name').textContent(), '絵描きさん');
  assert.equal(await cards.locator('a.author-name').getAttribute('href'), 'https://www.pixiv.net/users/7788');
  assert.equal(await cards.locator('a.author-name').getAttribute('target'), '_blank');
  assert.deepEqual(await cards.locator('.work-tag').allTextContents(), ['#自然', '#苔']);
  const thumbnail = cards.locator('.pixiv-preview img');
  assert.equal(await thumbnail.getAttribute('src'), 'https://embed.pixiv.net/artwork.php?illust_id=101');
  assert.equal(
    await cards.locator('.pixiv-preview').getAttribute('href'),
    'https://www.pixiv.net/artworks/101',
  );
  assert.equal(
    await thumbnail.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    }),
    240,
  );
  await pixiv.goto('https://www.pixiv.net/novel/show.php?id=678&ref=sample');
  await pixiv.waitForTimeout(500);
  await pixiv.getByText('いいね！').click();
  await cards.locator('a.page-title[href="https://www.pixiv.net/novel/show.php?id=678"]').waitFor();
  assert.equal(await cards.count(), 2);
  assert.equal(await thumbnail.count(), 1);
  await yt.goto('https://www.youtube.com/watch?v=Yt_Mock-123&list=private');
  await yt.waitForTimeout(600);
  await yt.getByText('コメント').click();
  await yt.getByText('保存').click();
  await yt.waitForTimeout(850);
  assert.equal(await cards.count(), 2);
  await yt.getByText('後で見る').click();
  await cards.getByText('木の棚').waitFor();
  await cards.locator('.author-name').filter({ hasText: 'www.youtube.com' }).waitFor();
  await cards.getByText('YouTube · 後で見る').waitFor();
  await settings();
  await ui.locator('.social-site input[aria-label="pixivと連携"]:enabled:checked').waitFor();
  await ui.getByLabel('pixivと連携').uncheck();
  await ui.getByText('pixivの連携を停止しました').waitFor();
  await close();
  await pixiv.goto('https://www.pixiv.net/novel/show.php?id=345');
  await pixiv.getByText('いいね！').click();
  await yt.getByText('高評価').click();
  await cards.getByText('YouTube · 高評価・後で見る').waitFor();
  assert.equal(await cards.count(), 3);
  await ui.reload();
  await cards.getByText('木の棚').waitFor();
  assert.equal(await ui.locator('.source-nav-item').filter({ hasText: 'youtube.com' }).count(), 1);
  await ui.locator('.source-nav-item').filter({ hasText: 'pixiv.net' }).click();
  assert.equal(await cards.count(), 2);
  assert.ok(
    (await cards.locator('.social-label').allTextContents()).includes('pixiv · いいね・ブックマーク'),
  );
  await ui.locator('.nav-item').filter({ hasText: '未整理' }).click();
  assert.equal(await cards.count(), 3);
  await ui.locator('.nav-item').filter({ hasText: 'お気に入り一覧' }).click();
  await ui.getByRole('searchbox').fill('高評価 木の棚');
  assert.equal(await cards.count(), 1);
  assert.equal(
    await cards.locator('.page-title').getAttribute('href'),
    'https://www.youtube.com/watch?v=Yt_Mock-123',
  );
  assert.deepEqual(await worker.evaluate(() => self.videoCalls), []);
  await ui.getByRole('searchbox').fill('');
  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.getByLabel(/保存元サイトを自動で記録/).uncheck();
  await ui.getByText('設定を保存しました').waitFor();
  await close();
  await ui.getByRole('button', { name: 'URLを追加' }).click();
  const dialog = ui.getByRole('dialog');
  await dialog.getByLabel('URL', { exact: true }).fill('https://note.com/example/n/n1234');
  await dialog.getByRole('button', { name: '保存する' }).click();
  await cards.getByText('https://note.com/example/n/n1234').waitFor();
  assert.equal(await ui.locator('.source-nav-item').filter({ hasText: 'note.com' }).count(), 0);
  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.getByText('保存済みの1件にも追加').click();
  await ui.getByRole('button', { name: '追加する', exact: true }).click();
  await ui.locator('.source-nav-item').filter({ hasText: 'note.com' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: opt-in, pixiv/YouTube actions, tab title without metadata requests, search, tags, disabling and layout.',
  );
} finally {
  await ctx?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
}
