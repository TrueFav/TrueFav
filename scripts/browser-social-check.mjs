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

// 縦長の画像の上端を赤、下端を青にして、中央だけ切り抜かれた場合を見分ける。
async function markedFile(ui, wide = false) {
  const png = await ui.evaluate((landscape) => {
    const canvas = document.createElement('canvas');
    canvas.width = landscape ? 800 : 200;
    canvas.height = landscape ? 200 : 800;
    const paint = canvas.getContext('2d');
    if (landscape) paint.transform(0, 1, 1, 0, 0, 0);
    paint.fillStyle = '#eee';
    paint.fillRect(0, 0, 200, 800);
    paint.fillStyle = 'red';
    paint.fillRect(0, 0, 200, 80);
    paint.fillStyle = 'blue';
    paint.fillRect(0, 720, 200, 80);
    return canvas.toDataURL().split(',')[1];
  }, wide);
  return { name: 'portrait.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
}

const defaultImage = (id) => 'https://embed.pixiv.net/artwork.php?illust_id=' + id;
const decorated = 'https://embed.pixiv.net/decorate.php?illust_id=102';
const imageFor = (id) =>
  'https://i.pximg.net/img-master/img/2026/01/01/00/00/00/' + id + '_p0_master1200.jpg';

async function checkPixivProfile(card, name, authorId) {
  const profile = card.locator('a.author-name');
  assert.equal(await profile.count(), 1, '投稿者名がプロフィールへのリンクになる');
  assert.equal(await profile.textContent(), name);
  assert.equal(await profile.getAttribute('href'), 'https://www.pixiv.net/users/' + authorId);
  assert.equal(await profile.getAttribute('target'), '_blank');
}

async function checkEdges(ui, card, src) {
  const wide = src === decorated || src === imageFor(105);
  const frame = card.locator(src ? '.pixiv-preview' : '.attached-cover');
  // 読み込み時の一覧更新が終わってから、遅延読み込みの対象に入れる。
  await frame.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const image = frame.locator(src ? `img[src="${src}"]` : 'img');
  await image.waitFor();
  await image.evaluate((img) => img.decode());
  assert.equal(await card.locator(src ? '.attached-preview' : '.pixiv-preview').count(), 0);
  assert.equal(await image.evaluate((img) => getComputedStyle(img).objectFit), 'contain');
  assert.equal(await card.locator('.pixiv-choose-cover').count(), 0);

  // 元ファイルに両端があっても、表示枠で切れる可能性があるので実際の表示を調べる。
  const rendered = await frame.screenshot({ animations: 'disabled' });
  const marks = await ui.evaluate(
    async ({ png, wide }) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + png;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const paint = canvas.getContext('2d');
      paint.drawImage(img, 0, 0);
      const pixel = (fraction) =>
        paint.getImageData(img.width * (wide ? fraction : 0.5), img.height * (wide ? 0.5 : fraction), 1, 1)
          .data;
      const top = pixel(0.05);
      const bottom = pixel(0.95);
      return [top[0] > 200 && top[2] < 50, bottom[2] > 200 && bottom[0] < 50];
    },
    { png: rendered.toString('base64'), wide },
  );
  assert.deepEqual(marks, [true, true], wide ? '横長の作品の左右が見える' : '縦長の作品の上下が見える');
}

async function savedWorks(ui, prefix = 'https://www.pixiv.net/artworks/') {
  return ui.evaluate(
    (prefix) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction('posts').objectStore('posts').getAll();
          get.onerror = () => reject(get.error);
          get.onsuccess = () => resolve(get.result.filter((post) => post.url.startsWith(prefix)));
          db.close();
        };
      }),
    prefix,
  );
}

// 第2引数にWebビルドを渡すと、手動の表紙とメタ画像を別の保存領域でも確認する。
async function checkWebCovers(ui, directory, rows, mockImage) {
  const web = await ui.context().newPage();
  const origin = 'https://covers.example';
  await web.setViewportSize({ width: 390, height: 844 });
  await web.route(/^https?:/, mockImage);
  await web.route(origin + '/**', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname)) return route.abort();
    return route.fulfill({ path: resolve(directory, url.pathname.slice(1)) });
  });
  await web.goto(origin + '/index.html');
  await web.locator('.empty-state').waitFor();
  await web.evaluate(
    (rows) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('posts', 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          for (const row of rows) tx.objectStore('posts').add(row);
          db.close();
        };
      }),
    rows,
  );
  await web.reload();
  for (const [index, { url }] of rows.entries()) {
    const card = web
      .locator('.bookmark-card')
      .filter({ has: web.locator('a.page-title[href="' + url + '"]') });
    await checkEdges(web, card, index === 1 ? decorated : undefined);
  }
  await web.close();
  console.log('PASS: manual and metadata covers in an independent Web library at 390px.');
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
  // 各タブで用意した模擬応答以外は外部に送らない。
  await ctx.route(/^https?:/, (route) => route.abort());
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
  const externalRequests = [];
  const previews = [];
  const unexpected = (route) => {
    externalRequests.push(route.request().url());
    return route.abort();
  };
  const portrait = await markedFile(ui);
  const landscape = await markedFile(ui, true);
  const images = new Map([
    [defaultImage(101), null],
    [decorated, landscape],
    [defaultImage(103), portrait],
    [defaultImage(105), portrait],
    [imageFor(105), landscape],
  ]);
  // URLを画像として直接開く場合だけ応答する。CORSによる画素の読み取りは許可しない。
  const mockImage = (route) => {
    const request = route.request();
    const url = request.url();
    if (!images.has(url) || request.resourceType() !== 'image' || request.headers().origin)
      return unexpected(route);
    previews.push(url);
    const file = images.get(url);
    if (!file) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({
      contentType: 'image/png',
      headers: { 'Access-Control-Allow-Origin': 'https://other.example', 'Cache-Control': 'no-store' },
      body: file.buffer,
    });
  };
  await ui.route(/^https?:/, mockImage);
  const settings = async () => {
    await ui.getByRole('button', { name: '設定とデータ管理' }).click();
    await ui.getByRole('tab', { name: 'SNS連携' }).click();
  };
  const close = async () =>
    ui.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();
  const cards = ui.locator('.post-grid .bookmark-card');
  await ui.goto('chrome-extension://' + id + '/index.html');
  await ui.locator('.empty-state .first-url').waitFor();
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
    <aside><h2>
      <a href="/users/7788"><svg aria-hidden="true" width="16" height="16"></svg></a>
      <a href="/users/7788">絵描きさん</a>
    </h2></aside>`,
    }),
  );
  await yt.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
    <title>(3) 木の棚 - YouTube</title>
    <main><div class="video-controls">
    <like-button-view-model><button aria-pressed="false" aria-label="他 567 人もこの動画を高く評価しました"
      onclick="const parent=this.parentElement;this.remove();setTimeout(()=>{this.ariaPressed='true';parent.append(this.cloneNode(true))},40)"><span aria-hidden="true">高評価</span></button></like-button-view-model>
    <button aria-pressed="false" aria-label="この動画を低く評価する">低評価</button>
    <button aria-label="再生リストに保存" onclick="document.querySelector('[role=group]').hidden=false"><span aria-hidden="true">保存</span></button>
    </div></main>
    <div role="group" aria-label="動画の保存先..." hidden>
      <h2>保存先...</h2>
      <div role="menu">
        <div role="menuitem" aria-label="Watch later, 非公開, 選択されていません"
          onclick="this.ariaLabel='Watch later, 非公開, 選択されています'"><span aria-hidden="true">後で見る</span></div>
        <div role="menuitem" aria-label="試験用の工作集, 限定公開, 選択されていません"
          onclick="this.closest('[role=group]').remove();document.querySelector('[role=status]').textContent='「試験用の工作集」に保存しました'">
          <span aria-hidden="true">試験用の工作集</span>
        </div>
      </div>
    </div>
    <div role="status"></div>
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
  await checkPixivProfile(cards, '絵描きさん', '7788');
  assert.deepEqual(await cards.locator('.work-tag').allTextContents(), ['#自然', '#苔']);

  // 既定画像も404の作品は、手動で選んだ添付を次回から優先する。
  const artworkCard = (url) => cards.filter({ has: ui.locator(`a.page-title[href="${url}"]`) });
  const manualArtwork = 'https://www.pixiv.net/artworks/101';
  const firstWork = artworkCard(manualArtwork);
  await ui.bringToFront();
  await firstWork.locator('.pixiv-choose-cover').waitFor();
  assert.ok(previews.includes(defaultImage(101)));
  assert.equal(await firstWork.locator('.attached-cover').count(), 0);
  assert.equal(await firstWork.locator('a.page-title').getAttribute('target'), '_blank');
  await firstWork.locator('.pixiv-choose-cover').click();
  const editor = ui.locator('#bookmark-form');
  await editor.locator('.tf-drop:focus').waitFor();
  await editor.locator('.tf-picker').setInputFiles(portrait);
  await editor.locator('.tf-row.cover .tf-thumb').waitFor();
  assert.equal(await editor.locator('.tf-share input:checked').count(), 0);
  await ui.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await editor.waitFor({ state: 'detached' });
  await checkEdges(ui, firstWork);
  const beforeReload = previews.length;
  await ui.reload();
  await checkEdges(ui, firstWork);
  assert.equal(previews.length, beforeReload, '手動で指定済みの表紙は外部画像を再取得しない');
  assert.equal(await firstWork.locator('a.page-title').textContent(), '森のいろ');
  assert.equal(await firstWork.locator('a.page-title').getAttribute('target'), '_blank');
  assert.deepEqual(externalRequests, [], '指定した画像以外に接続しない');

  await pixiv.bringToFront();
  await pixiv.goto('https://www.pixiv.net/novel/show.php?id=678&ref=sample');
  await pixiv.waitForTimeout(500);
  await pixiv.getByText('いいね！').click();
  const novel = artworkCard('https://www.pixiv.net/novel/show.php?id=678');
  await novel.waitFor();
  assert.equal(await cards.count(), 2);
  assert.equal(await novel.locator('.pixiv-choose-cover, .pixiv-preview, .attached-cover').count(), 0);
  assert.deepEqual(externalRequests, [], '小説の保存でも外部サイトに接続しない');
  await yt.goto('https://www.youtube.com/watch?v=Yt_Mock-123&list=private');
  await yt.waitForTimeout(600);
  await yt.getByText('コメント').click();
  await yt.getByRole('button', { name: '再生リストに保存' }).locator('span').click();
  await yt.waitForTimeout(850);
  assert.equal(await cards.count(), 2);
  await yt.getByText('後で見る').click();
  await cards.getByText('木の棚').waitFor();
  await cards.locator('.author-name').filter({ hasText: 'www.youtube.com' }).waitFor();
  await cards.getByText('YouTube · 後で見る').waitFor();
  await yt.getByText('試験用の工作集').click();
  await cards.getByText('YouTube · 再生リスト・後で見る').waitFor();

  // 投稿者を手動登録した後の高評価でも、同じカードの表示名とチャンネルを引き継ぐ。
  const videoCard = cards.filter({ hasText: '木の棚' });
  await videoCard.getByRole('button', { name: 'ブックマークを編集' }).click();
  const videoEditor = ui.getByRole('dialog');
  const channel = 'https://www.youtube.com/@sample.shelf';
  await videoEditor.locator('[name=author]').fill('本棚工房');
  await videoEditor.locator('[name=youtubeChannel]').fill(channel + '?si=private');
  await videoEditor.getByText('youtu.be/Yt_Mock-123 → ' + channel).waitFor();
  const confirmChannel = videoEditor.getByRole('checkbox', {
    name: 'この動画の投稿者であることを確認しました',
  });
  const submit = videoEditor.getByRole('button', { name: '保存する', exact: true });
  await submit.click();
  assert.equal(await confirmChannel.isChecked(), false);
  assert.equal((await savedWorks(ui, 'https://www.youtube.com/'))[0].youtubeChannel, undefined);
  await confirmChannel.check();
  await submit.click();
  await videoCard.getByText('本棚工房').waitFor();
  await settings();
  await ui.locator('.social-site input[aria-label="pixivと連携"]:enabled:checked').waitFor();
  await ui.getByLabel('pixivと連携').uncheck();
  await ui.getByText('pixivの連携を停止しました').waitFor();
  await close();
  await pixiv.goto('https://www.pixiv.net/novel/show.php?id=345');
  await pixiv.getByText('いいね！').click();
  await yt.getByText('高評価').click();
  await cards.getByText('YouTube · 高評価・再生リスト・後で見る').waitFor();
  assert.equal(await cards.count(), 3);
  const videos = await savedWorks(ui, 'https://www.youtube.com/');
  assert.equal(videos.length, 1);
  assert.equal(videos[0].youtubeChannel, channel);
  assert.deepEqual(videos[0].social.actions, ['like', 'bookmark', 'later']);
  assert.doesNotMatch(JSON.stringify(videos), /試験用の工作集|list=private/);
  await ui.reload();
  await cards.getByText('木の棚').waitFor();
  assert.equal(await videoCard.locator('a.author-name').getAttribute('href'), channel);
  assert.equal(await videoCard.locator('a.author-name').textContent(), '本棚工房');
  assert.equal(await ui.locator('.source-nav-item').filter({ hasText: 'youtube.com' }).count(), 1);
  await ui.locator('.source-nav-item').filter({ hasText: 'pixiv.net' }).click();
  assert.equal(await cards.count(), 2);
  assert.ok(
    (await cards.locator('.social-label').allTextContents()).includes('pixiv · いいね・ブックマーク'),
  );

  // 「未整理」は保存元と併用できる。保存元だけを外すとYouTubeの動画も対象になる。
  await ui.locator('.nav-item').filter({ hasText: '未整理' }).click();
  await ui.locator('.selected-untagged').waitFor();
  assert.equal(await cards.count(), 2);
  await ui.locator('.selected-site').filter({ hasText: 'pixiv.net' }).click();
  await videoCard.waitFor();
  assert.equal(await ui.locator('.selected-untagged').count(), 1);
  assert.equal(await cards.count(), 3);
  await ui.locator('.nav-item').filter({ hasText: 'お気に入り一覧' }).click();
  await ui.getByRole('searchbox').fill('高評価 木の棚 本棚工房 @sample.shelf');
  assert.equal(await cards.count(), 1);
  assert.equal(
    await cards.locator('.page-title').getAttribute('href'),
    'https://www.youtube.com/watch?v=Yt_Mock-123',
  );
  assert.deepEqual(await worker.evaluate(() => self.videoCalls), []);
  await ui.getByRole('searchbox').fill('');

  // ハートに名前や aria-pressed がなく、CSS だけで登録状態が変わる作品詳細。
  await settings();
  await ui.getByLabel(/保存前に内容を確認/).check();
  await ui.getByText('設定を保存しました').waitFor();
  await ui.getByLabel('pixivと連携').check();
  await ui.getByText('pixivの連携を開始しました').waitFor();
  await close();
  const artwork = 'https://www.pixiv.net/artworks/102';
  // 作品タブでは画像自体を取得せず、カード側だけで該当作品のメタ画像を開く。
  await pixiv.route('https://i.pximg.net/**', unexpected);
  await pixiv.route('https://embed.pixiv.net/**', unexpected);
  const original = imageFor(102).replace('/img-master/', '/img-original/').replace('_master1200.jpg', '.png');
  await pixiv.route(artwork, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
      <meta property="og:image" content="${imageFor(999)}">
      <meta property="og:image:secure_url" content="${original}">
      <meta name="twitter:image" content="${decorated}">
      <style>
        button svg { fill: #aaa; transition: fill 120ms linear }
        button.filled { color: rgb(255, 64, 96) }
        button.filled svg { fill: currentColor }
      </style>
      <main><figure><figcaption><h1>夕暮れの森</h1></figcaption></figure>
      <button data-ga4-label="bookmark_button" onclick="this.classList.toggle('filled')">
        <svg width="32" height="32" viewBox="0 0 24 24"><path d="M12 21L3 12C-3 4 6 0 12 6C18 0 27 4 21 12Z"/></svg>
      </button></main>`,
    }),
  );
  await pixiv.goto(artwork);
  await pixiv.bringToFront();
  await pixiv.waitForTimeout(500);
  const heart = pixiv.locator('[data-ga4-label="bookmark_button"] svg');
  const panel = pixiv.locator('#truefav-capture-panel');
  const card = artworkCard(artwork);
  await heart.dblclick();
  await pixiv.waitForTimeout(950);
  assert.equal(await panel.count(), 0, 'すぐに戻したハートでは確認を出さない');
  assert.equal(await card.count(), 0);
  // 確認画面は閉じた Shadow DOM 内にあるため、Chrome のアクセシビリティツリーから操作する。
  const confirmHeart = async (work) => {
    await panel.waitFor();
    assert.equal(await work.count(), 0, '確認するまでカードは作らない');
    const cdp = await ctx.newCDPSession(pixiv);
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const save = nodes.find((node) => node.role?.value === 'button' && node.name?.value === '保存する');
    assert.ok(save, 'ハートの確認画面に「保存する」がある');
    await cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: save.backendDOMNodeId });
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: save.backendDOMNodeId });
    const [left, top, , , right, bottom] = model.border;
    await pixiv.mouse.click((left + right) / 2, (top + bottom) / 2);
    await cdp.detach();
    await panel.waitFor({ state: 'detached' });
    await work.getByText('pixiv · ブックマーク', { exact: true }).waitFor();
  };
  await heart.click();
  await confirmHeart(card);
  await ui.bringToFront();
  await checkEdges(ui, card, decorated);
  assert.deepEqual(externalRequests, [], '別作品や原寸画像は取得しない');
  await ui.getByRole('button', { name: 'コンパクト表示', exact: true }).click();
  await checkEdges(ui, card, decorated);
  await ui.getByRole('button', { name: 'カード表示' }).click();
  await ui.setViewportSize({ width: 390, height: 844 });
  await checkEdges(ui, card, decorated);
  await ui.setViewportSize({ width: 1366, height: 920 });
  await pixiv.bringToFront();
  await heart.click();
  await pixiv.waitForTimeout(950);
  assert.equal(await panel.count(), 0, 'ブックマーク解除では再度確認しない');
  assert.equal(await card.count(), 1, '解除しても保存済みのカードを残す');

  // 登録後にボタンが同じ位置の編集リンクに置き換わる。リンク先の作品IDを照合する。
  const linkArtwork = 'https://www.pixiv.net/artworks/103';
  const mockHeart = 'M16 29L4 17C-4 6 9 0 16 8C23 0 36 6 28 17Z';
  const replacingHeart = (id) => `
    <div id="heart-${id}"><button onclick="this.replaceWith(document.getElementById('saved-${id}').content.cloneNode(true))">
      <svg width="32" height="32"><path d="${mockHeart}"/></svg></button></div>
    <template id="saved-${id}"><a href="/bookmark_add.php?type=illust&amp;illust_id=${id}" onclick="return false">
      <svg width="32" height="32" class="fill-current text-[#ff4060]">
        <g><path class="fill-[#ff4060]" d="${mockHeart}"/></g>
      </svg></a></template>`;
  await pixiv.route(linkArtwork, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
      <style>button svg { fill: #aaa } a svg { fill: currentColor; color: #ff4060 } a path { fill: #ff4060 }</style>
      <main><figure><figcaption><h1>森の朝</h1></figcaption></figure>
      ${replacingHeart(104)}${replacingHeart(103)}</main>`,
    }),
  );
  await pixiv.goto(linkArtwork);
  await pixiv.waitForTimeout(500);
  const previousCount = await cards.count();
  await pixiv.locator('#heart-104 button svg').click();
  await pixiv.locator('#heart-104 a svg').waitFor();
  await pixiv.waitForTimeout(950);
  assert.equal(await panel.count(), 0, '別作品の編集リンクでは確認を出さない');
  assert.equal(await cards.count(), previousCount);
  await pixiv.locator('#heart-103 button svg').click();
  await confirmHeart(artworkCard(linkArtwork));
  await pixiv.locator('#heart-103 a svg').click();
  await pixiv.waitForTimeout(950);
  assert.equal(await panel.count(), 0, '登録済みの編集リンクを開いても再度確認しない');
  assert.equal(await artworkCard(linkArtwork).count(), 1);

  // メタ画像がない作品には、作品IDに対応する既定の画像を使う。
  const secondWork = artworkCard(linkArtwork);
  await ui.bringToFront();
  await checkEdges(ui, secondWork, defaultImage(103));
  await ui.reload();
  await checkEdges(ui, card, decorated);

  const addUrl = async (url) => {
    await ui.getByRole('button', { name: 'URLを追加' }).click();
    const dialog = ui.getByRole('dialog');
    await dialog.getByLabel('URL', { exact: true }).fill(url);
    await dialog.getByRole('button', { name: '保存する', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  };

  // URLだけで保存した作品を再訪。見出しのない作者欄から、共有用のタイトルと一致する人を補う。
  const metaArtwork = 'https://www.pixiv.net/artworks/105';
  const metaCard = artworkCard(metaArtwork);
  await addUrl(metaArtwork);
  await checkEdges(ui, metaCard, defaultImage(105));
  assert.equal(await metaCard.locator('a.author-name').count(), 0);
  await pixiv.route(metaArtwork, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><head><meta charset="utf-8">
      <meta property="og:title" content="霧の森 - 森の画家のイラスト - pixiv">
      <meta name="twitter:image" content="${imageFor(105)}"></head>
      <main><h1>霧の森</h1><p>木々の間から光が差す。</p></main>
      <aside>
        <div id="comments"><a href="/users/999">森の画家</a></div>
        <div>
          <a href="/users/4567"><svg aria-hidden="true" width="16" height="16"></svg></a>
          <a href="/users/4567"><span>森の画家</span></a>
        </div>
      </aside>`,
    }),
  );
  await pixiv.bringToFront();
  await pixiv.goto(metaArtwork);
  await ui.bringToFront();
  await checkEdges(ui, metaCard, imageFor(105));
  await checkPixivProfile(metaCard, '森の画家', '4567');

  // 同じページ内の再描画では読み込み済みの画像が再利用される。次の起動時に404を返す。
  images.set(imageFor(105), null);
  const start = previews.length;
  await ui.reload();
  await checkEdges(ui, metaCard, defaultImage(105));
  await checkPixivProfile(metaCard, '森の画家', '4567');
  const attempts = previews.slice(start).filter((url) => url === imageFor(105) || url === defaultImage(105));
  assert.deepEqual(attempts, [imageFor(105), defaultImage(105)]);

  const works = await savedWorks(ui);
  const saved = (url) => works.find((work) => work.url === url);
  assert.equal(works.length, 4);
  assert.equal(saved(manualArtwork).attachments.images.length, 1);
  assert.equal(saved(manualArtwork).attachments.cover, 0);
  assert.equal(saved(manualArtwork).attachments.images[0].share, undefined);
  assert.equal(saved(artwork).pixiv.previewUrl, decorated);
  assert.equal(saved(metaArtwork).pixiv.previewUrl, imageFor(105));
  assert.equal(saved(metaArtwork).pixiv.author, '森の画家');
  assert.equal(saved(metaArtwork).pixiv.authorId, '4567');
  for (const url of [artwork, linkArtwork, metaArtwork]) {
    assert.equal(saved(url).attachments, undefined, '画像URLの表示では添付を作らない');
  }
  if (process.argv[3]) {
    await checkWebCovers(ui, process.argv[3], [saved(manualArtwork), saved(artwork)], mockImage);
  }
  assert.deepEqual(externalRequests, [], '別作品や原寸画像へのアクセスは発生しない');

  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  assert.equal(await ui.getByLabel(/保存元サイトを自動で記録/).count(), 0);
  await ui.locator('#settings-tab-advanced').click();
  await ui.getByLabel(/保存元サイトを自動で記録/).uncheck();
  await ui.getByText('設定を保存しました').waitFor();
  await close();
  await addUrl('https://note.com/example/n/n1234');
  await cards.getByText('https://note.com/example/n/n1234').waitFor();
  assert.equal(await ui.locator('.source-nav-item').filter({ hasText: 'note.com' }).count(), 0);
  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.locator('#settings-tab-advanced').click();
  assert.equal(await ui.getByLabel(/保存元サイトを自動で記録/).isChecked(), false);
  await ui.getByText('保存済みの1件にも追加').click();
  await ui.getByRole('button', { name: '追加する', exact: true }).click();
  await ui.locator('.source-nav-item').filter({ hasText: 'note.com' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: opt-in, pixiv heart review and removal, profile links on save and revisit, manual and direct image previews, fallback, pixiv/YouTube actions, search, tags, disabling and layout.',
  );
} finally {
  await ctx?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
}
