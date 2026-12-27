import { launchFixture } from './extension-fixture.mjs';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const config = JSON.parse(await readFile('truefav.config.json', 'utf8'));
const profile = await mkdtemp(`${tmpdir()}/truefav-check-`);
const extension = resolve('dist');
const context = await launchFixture(profile, extension, { width: 1440, height: 1000 });
const errors = [];
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);
  await page.locator('.empty-state .first-url').waitFor();
  // All X traffic is fulfilled locally: this does not click or change the user's real X account.
  await context.route('https://x.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><style>body{font:16px sans-serif;padding:60px;background:#faf9f6}article{max-width:550px;padding:24px;background:white;border:1px solid #ddd;border-radius:20px}button{padding:12px}</style><a data-testid="AppTabBar_Profile_Link" href="/myself">自分</a><article data-testid="tweet"><div data-testid="User-Name"><a href="/fixture">サンプル投稿者</a><a href="/fixture/status/1234567890123456789"><time datetime="2026-10-30T03:00:00Z">昨日</time></a></div><div data-testid="tweetText">京都で見つけた小さなカフェ。次の旅でまた訪れたい。</div><button data-testid="like" onclick="this.dataset.testid = this.dataset.testid === 'like' ? 'unlike' : 'like';this.textContent=this.dataset.testid==='unlike'?'いいね済み':'いいね'">いいね</button></article></html>`,
    }),
  );
  const x = await context.newPage();
  // Simulate upgrading a profile with list collection enabled. Both initial and
  // newly rendered likes must be ignored, even on the signed-in user's list.
  await page.evaluate(async () => {
    const settings = { captureEnabled: true, confirmBeforeSave: false, tagPromptEnabled: true };
    await chrome.storage.local.set({ 'truefav-settings': settings });
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('truefav');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(settings, 'settings');
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });
  });
  const liked = (n) =>
    `<article data-testid="tweet"><a href="/fixture/status/${n}"><time datetime="2026-10-30T03:00:00Z">昨日</time></a><div data-testid="tweetText">一覧の投稿${n}</div><button data-testid="unlike">いいね済み</button></article>`;
  await x.route('https://x.com/myself/likes', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/myself">自分</a>' +
        liked(101),
    }),
  );
  await x.goto('https://x.com/myself/likes');
  await x.waitForTimeout(600);
  await x.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), liked(102));
  await x.waitForTimeout(600);
  await page.reload();
  await page.locator('.empty-state .first-url').waitFor();
  assert.equal(await page.locator('.post-card').count(), 0);
  console.log('No automatic capture on the initial and expanded likes list.');
  await x.goto('https://x.com/home');
  // Wait until content script's initial settings request has completed.
  await x.waitForTimeout(1200);
  // ページ側の処理だけでボタンが選択済みになっても、拡張には保存されない。
  await x.getByRole('button', { name: 'いいね', exact: true }).evaluate((button) => button.click());
  const unlike = x.getByRole('button', { name: 'いいね済み', exact: true });
  await unlike.waitFor();
  await x.waitForTimeout(1200);
  assert.equal(await x.locator('#truefav-capture-panel').count(), 0);
  assert.equal(await page.locator('.post-card').count(), 0);
  await unlike.click();
  console.log('X ignores script-triggered clicks even when the button stays selected.');

  await x.getByRole('button', { name: 'いいね', exact: true }).click();
  await page
    .getByText('京都で見つけた小さなカフェ。次の旅でまた訪れたい。', { exact: true })
    .waitFor({ timeout: 10000 });
  await x.locator('#truefav-capture-panel').waitFor();
  assert.equal(await page.locator('.post-card .card-site').count(), 0);
  assert.equal(await page.locator('.post-card .tag-pill').count(), 0);
  assert.equal(await page.locator('.tags-nav').getByText('x.com', { exact: true }).count(), 0);
  await page.locator('.source-nav').getByText('x.com', { exact: true }).waitFor();
  const cdp = await context.newCDPSession(x);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const findInput = (node) => {
    if (node.nodeName === 'INPUT' && node.attributes?.includes('新しいタグ')) return node;
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
      const found = findInput(child);
      if (found) return found;
    }
  };
  const inputNode = findInput(root);
  assert.ok(inputNode, 'post-like tag input exists');
  const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: inputNode.backendNodeId });
  await x.mouse.click((model.content[0] + model.content[2]) / 2, (model.content[1] + model.content[5]) / 2);
  await x.keyboard.insertText('京都');
  await x.keyboard.press('Enter');
  await page.getByText('京都', { exact: true }).first().waitFor();
  await mkdir('test-results', { recursive: true });
  await x.screenshot({ path: 'test-results/capture.png' });
  await x.keyboard.press('Escape');
  console.log('Capture persisted and appeared in management tab.');
  // Edit tags on the management page and verify persistent Japanese search.
  await page.getByRole('button', { name: 'タグを編集' }).first().click();
  await page.getByLabel('追加するタグ名').fill('あとで訪れる');
  await page.getByLabel('追加するタグ名').press('Enter');
  await page.getByRole('button', { name: '保存する', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.reload();
  await page.getByText('あとで訪れる', { exact: true }).first().waitFor();
  await page.getByRole('searchbox').fill('京都 -大阪');
  assert.equal(await page.locator('.post-card').count(), 1);
  await page.getByRole('searchbox').fill('京都 -カフェ');
  assert.equal(await page.locator('.post-card').count(), 0);
  await page.getByRole('searchbox').fill('');
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/library.png', fullPage: true });
  // Check both configured and unconfigured builds without launching OAuth.
  const clientId = await page.evaluate(() => chrome.runtime.getManifest().oauth2?.client_id || '');
  assert.ok(
    clientId === (config.googleClientId || '').trim(),
    'manifest must match the configured Google client',
  );
  await page.getByRole('button', { name: '設定とデータ管理', exact: true }).click();
  await page.getByRole('tab', { name: 'SNS連携', exact: true }).click();
  // 各サイトの設定は非同期で読み込む。初期描画中の未選択状態を判定しない。
  await page.waitForFunction(() => document.querySelectorAll('.social-site .switch:enabled').length === 9);
  assert.equal(await page.getByLabel('pixivと連携').isChecked(), false);
  assert.equal(await page.getByLabel('YouTubeと連携').isChecked(), false);
  assert.equal(await page.getByLabel('Instagramと連携').count(), 0);
  assert.equal(await page.getByLabel('TikTokと連携').isChecked(), false);
  assert.equal(await page.getByText('いいね一覧からも取り込む').count(), 0);
  assert.equal(await page.locator('.social-site strong').first().textContent(), 'X');
  assert.equal(await page.getByLabel('Xと連携', { exact: true }).isChecked(), true);
  assert.equal(await page.getByLabel('Xのいいね', { exact: true }).isChecked(), true);
  assert.equal(await page.getByLabel('Xのブックマーク', { exact: true }).isChecked(), false);
  assert.equal(await page.locator('.social-site').count(), 9);
  assert.equal(await page.getByLabel('Redditと連携').count(), 0);
  assert.match(
    await page.locator('#settings-panel .panel-description').filter({ hasText: 'Reddit' }).textContent(),
    /右クリック/,
  );
  assert.match(
    await page.locator('.social-policy').textContent(),
    /利用規約.*制限.*自動取得.*Instagram.*Reddit.*手入力/,
  );
  await page.getByRole('tab', { name: '保存先と同期', exact: true }).click();
  const settingsDialog = page.getByRole('dialog');
  await settingsDialog.getByRole('tab', { name: /Google Drive/ }).click();

  async function checkProvider(name, configured) {
    const label = configured ? name + 'に接続' : '利用できません';
    const connect = settingsDialog.getByRole('button', { name: label, exact: true });
    await connect.waitFor();
    assert.equal(await connect.isEnabled(), configured, name + ' connection button');
    assert.equal(
      await settingsDialog.locator('.provider-card.active .provider-card-note').innerText(),
      configured ? '接続できます' : '利用できません',
    );
    const panel = settingsDialog.locator('#provider-panel');
    assert.equal(await panel.locator('a').count(), 0);
    assert.doesNotMatch(
      await panel.innerText(),
      /設定が必要|アプリを登録|chromiumapp|Redirect URI|接続の準備/,
    );
    if (!configured)
      assert.ok((await panel.innerText()).includes('この版では' + name + 'に接続できません。'));
  }

  await checkProvider('Google Drive', Boolean(clientId));
  assert.equal(await settingsDialog.locator('.provider-card.active').getAttribute('aria-selected'), 'true');
  assert.match(await settingsDialog.locator('.provider-card.active').innerText(), /Google Drive/);
  if (clientId) {
    assert.match(
      await settingsDialog.locator('.provider-permission-note').innerText(),
      /TrueFavが作成したファイル/,
    );
    assert.ok(
      (await settingsDialog.locator('.provider-description').innerText()).includes('remotestorage / truefav'),
    );
    assert.deepEqual(await page.evaluate(() => chrome.runtime.getManifest().oauth2.scopes), [
      'https://www.googleapis.com/auth/drive.file',
    ]);
  }
  assert.equal(
    await settingsDialog.locator('#storage-address').count(),
    0,
    'Google Drive does not ask for a remoteStorage address',
  );
  await page.screenshot({ path: 'test-results/cloud-settings.png', animations: 'disabled' });
  const guidePage = await context.newPage();
  await guidePage.goto(`chrome-extension://${id}/setup.html#googledrive`);
  await guidePage.waitForLoadState('domcontentloaded');
  assert.equal(guidePage.url(), `chrome-extension://${id}/setup.html#googledrive`);
  assert.equal(
    (await guidePage.locator('#googledrive pre').first().innerText()).trim(),
    id,
    'setup guide contains the actual extension ID',
  );
  assert.equal(
    (await guidePage.locator('body').innerText()).includes('{{EXTENSION_ID}}'),
    false,
    'setup guide placeholders were replaced',
  );
  assert.equal(
    (await guidePage.locator('#dropbox pre').nth(1).innerText()).trim(),
    `https://${id}.chromiumapp.org/dropbox`,
    'Dropbox redirect matches the actual extension',
  );

  // 利用者が選ぶ配布版のフォルダーと、開発者が作るフォルダーを両言語で案内する。
  for (const language of ['ja', 'en']) {
    if (language === 'en') await guidePage.locator('a[lang="en"]').click();
    await guidePage.locator(`html[lang="${language}"]`).waitFor();
    const guide = await guidePage.locator('body').innerText();
    assert.ok(guide.includes(id) && !guide.includes('{{EXTENSION_ID}}'));
    assert.match(guide, /npm run setup:config[\s\S]+npm ci\s+npm run build/);
    const folders = await guidePage.locator('section:last-of-type code').allTextContents();
    assert.ok(folders.includes('dist') && folders.includes('truefav'));
  }
  await guidePage.close();
  await settingsDialog.getByRole('tab', { name: /Dropbox/ }).click();
  const dropboxConfigured = Boolean(config.dropboxAppKey?.trim());
  await checkProvider('Dropbox', dropboxConfigured);
  assert.equal(
    await settingsDialog.locator('.connection-status .connected-provider').count(),
    0,
    'choosing a provider does not create a connected state',
  );
  assert.equal(
    await settingsDialog.locator('#storage-address').count(),
    0,
    'Dropbox does not ask for a remoteStorage address',
  );
  await settingsDialog.getByRole('tab', { name: /remoteStorage/ }).click();
  await settingsDialog.getByLabel('remoteStorageのアドレス').fill('reader@example.org');
  await settingsDialog.getByRole('tab', { name: /Google Drive/ }).click();
  await settingsDialog.getByRole('tab', { name: /remoteStorage/ }).click();
  assert.equal(
    await settingsDialog.getByLabel('remoteStorageのアドレス').inputValue(),
    'reader@example.org',
    'switching provider views preserves typed address',
  );
  await settingsDialog.getByRole('tab', { name: /Google Drive/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    'mobile cloud settings do not overflow the page',
  );
  assert.equal(
    await settingsDialog.locator('.provider-tabs').evaluate((node) => node.scrollWidth <= node.clientWidth),
    true,
    'mobile provider tabs do not overflow their row',
  );
  const providerBoxes = await settingsDialog.locator('.provider-card').evaluateAll((cards) =>
    cards.map((card) => {
      const box = card.getBoundingClientRect();
      return { left: box.left, right: box.right, width: box.width };
    }),
  );
  assert.equal(providerBoxes.length, 3);
  for (const box of providerBoxes)
    assert.ok(
      box.width > 0 && box.left >= 0 && box.right <= 390,
      'each mobile provider card stays inside the viewport',
    );
  for (let index = 1; index < providerBoxes.length; index++)
    assert.ok(
      providerBoxes[index].left >= providerBoxes[index - 1].right,
      'mobile provider cards do not overlap',
    );
  await settingsDialog.getByRole('tab', { name: /Dropbox/ }).click();
  await checkProvider('Dropbox', dropboxConfigured);
  await settingsDialog.getByRole('button', { name: '閉じる', exact: true }).last().click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log(
    'Cloud provider choices, configuration guardrails, generated setup guide, and mobile layout verified.',
  );
  // Preview is separate and must not alter the real library.
  await page.getByRole('button', { name: '設定とデータ管理', exact: true }).click();
  await page.getByRole('link', { name: 'サンプルで使い心地を見てみる' }).click();
  await page.waitForURL('**/index.html?demo=1');
  await page.locator('.post-card').first().waitFor();
  const demoGrid = page.locator('.post-grid');
  // ロゴを押したときは、カードの並びと選択欄を一緒に初期状態に戻す。
  const sort = page.getByRole('combobox', { name: '並び順' });
  // 本文は折りたたみの計算で変わるので、カードの保存日時を比較する。
  const savedDates = () =>
    demoGrid.locator('.saved-date').evaluateAll((dates) => dates.map((date) => date.dateTime));
  const newestFirst = await savedDates();
  assert.equal(newestFirst.length, 24);
  assert.deepEqual(newestFirst, [...newestFirst].sort().reverse());
  await sort.selectOption('saved-asc');
  assert.deepEqual(await savedDates(), [...newestFirst].reverse());
  await page.locator('.brand').click();
  assert.equal(await sort.inputValue(), 'saved-desc');
  assert.deepEqual(await savedDates(), newestFirst);
  const morning = demoGrid.locator('.post-card').filter({ hasText: '朝ごはん手帖' });
  await morning.locator('.link-preview').waitFor();
  assert.equal(await morning.locator('.link-preview').textContent(), 'machi-note.example');
  await morning.locator('.read-more').click();
  assert.equal(await morning.locator('.link-preview').count(), 0);
  await morning.locator('.read-more').click();
  await morning.locator('.link-preview').waitFor();
  assert.equal(
    await demoGrid.locator('.post-card').filter({ hasText: '珈琲と日々' }).locator('.link-preview').count(),
    0,
  );
  await demoGrid.getByText('machi-note.example/kissa/mor…', { exact: true }).click();
  await page.getByRole('dialog').getByText('駅から歩ける、朝の喫茶店5軒', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await demoGrid.locator('.bookmark-card').count(), 16);
  assert.equal(await demoGrid.locator('.social-label').count(), 8);
  assert.equal(await demoGrid.locator('.card-site').count(), 0);
  for (const name of [
    'Instagram',
    'Facebook',
    'TikTok',
    'ニコニコ動画',
    'ニコニコ静画',
    'Mastodon',
    'Threads',
    'Reddit',
  ]) {
    const example = page.locator('.demo-term').getByText(name, { exact: true });
    await example.click();
    if (['Instagram', 'Threads', 'Facebook', 'Reddit'].includes(name)) {
      await demoGrid.locator('.post-card:only-child').waitFor();
      assert.equal(await demoGrid.locator('.social-label').count(), 0);
    } else await demoGrid.locator('.social-label').filter({ hasText: name }).waitFor();
    await page.locator('.post-grid:not([aria-busy])').waitFor();
    assert.equal(await demoGrid.locator('.post-card').count(), 1);
    if (name === 'Instagram') {
      assert.equal(await demoGrid.locator('.author-name').textContent(), '夕景ノート');
      assert.match(await demoGrid.locator('.post-text').textContent(), /夕暮れの湖/);
      await demoGrid.getByRole('button', { name: 'リールを再生' }).click();
      const preview = page.getByRole('dialog');
      await preview.locator('video[controls]').waitFor();
      assert.equal(await preview.locator('iframe').count(), 0);
      await page.keyboard.press('Escape');
      await preview.waitFor({ state: 'detached' });
    }
    await example.click();
  }
  for (const [term, site] of [
    ['作業用BGM', 'ニコニコ動画'],
    ['水彩画', 'ニコニコ静画'],
  ]) {
    const example = page.locator('.demo-term').getByText(term, { exact: true });
    await example.click();
    await demoGrid.locator('.work-tag mark').filter({ hasText: term }).waitFor();
    assert.equal(await demoGrid.locator('.post-card').count(), 1);
    assert.ok((await demoGrid.locator('.social-label').textContent()).includes(site));
    assert.ok(!(await demoGrid.locator('.page-title').textContent()).includes(term));
    await example.click();
  }
  assert.equal(await demoGrid.locator('.post-card:not(.bookmark-card)').count(), 8);
  assert.equal(await demoGrid.locator('.bookmark-card .publication-date').count(), 14);
  assert.equal(await demoGrid.locator('.post-card:not(.bookmark-card) .publication-date').count(), 8);
  await page.getByLabel('並び順').selectOption('posted-asc');
  assert.equal(
    await demoGrid.locator('.post-card').first().locator('.publication-date').textContent(),
    '2025/05/04 公開',
  );
  assert.equal(await demoGrid.locator('.post-card').last().locator('.publication-date').count(), 0);
  await page.getByLabel('並び順').selectOption('saved-desc');
  assert.equal(await demoGrid.locator('.article-indexed').count(), 2);
  assert.equal(await demoGrid.getByText('ネルドリップ', { exact: false }).count(), 0);
  const articleSearch = page.getByRole('button', { name: 'ネルドリップ', exact: true });
  await articleSearch.click();
  await demoGrid.locator('.article-excerpt mark').waitFor();
  assert.equal(await demoGrid.locator('.article-excerpt mark').textContent(), 'ネルドリップ');
  assert.equal(await demoGrid.locator('.post-card').count(), 1);
  await page.screenshot({ path: 'test-results/article-demo.png' });
  await articleSearch.click();
  assert.equal(await demoGrid.locator('.article-excerpt').count(), 0);
  const coffeeSearch = page.getByRole('button', { name: '自家焙煎', exact: true });
  await coffeeSearch.click();
  await demoGrid.locator('.match-excerpt mark').nth(1).waitFor();
  assert.equal(await demoGrid.locator('.post-card').count(), 2);
  for (const card of await demoGrid.locator('.post-card').all()) {
    assert.equal(await card.locator('.match-excerpt mark').textContent(), '自家焙煎');
    await card.getByRole('button', { name: 'もっと見る' }).click();
    assert.equal(await card.locator('.match-excerpt').isVisible(), false);
    await card.getByRole('button', { name: '折りたたむ' }).click();
  }
  await demoGrid.getByRole('button', { name: 'このページを紹介した投稿 2件' }).click();
  assert.equal(await page.locator('dialog .post-card').count(), 2);
  await page.keyboard.press('Escape');
  await demoGrid.getByRole('button', { name: '関連するブックマーク 1件' }).click();
  await page.locator('dialog .bookmark-card').waitFor();
  await page.keyboard.press('Escape');
  await coffeeSearch.click();
  const filters = page.locator('.filter-row');
  assert.deepEqual(await filters.locator('.filter-chip').allTextContents(), [
    'すべて',
    '記事',
    'ファイル',
    '画像',
    '動画',
    'リンクあり',
    'テキスト',
  ]);
  await filters.getByText('画像', { exact: true }).click();
  await demoGrid.getByText('雨上がりの商店街', { exact: true }).waitFor();
  assert.equal(await demoGrid.locator('.instagram-open').count(), 1);
  await filters.getByText('動画', { exact: true }).click();
  await demoGrid.getByText('リールを再生', { exact: true }).waitFor();
  assert.equal(await demoGrid.getByText('雨上がりの商店街', { exact: true }).count(), 0);
  const reelCard = demoGrid.locator('.post-card').filter({ has: page.locator('.instagram-open') });
  await reelCard.getByRole('button', { name: 'ブックマークを編集' }).click();
  const imageEditor = page.locator('#bookmark-form');
  await imageEditor.locator('.tf-remove').click();
  await imageEditor.locator('.tf-picker').setInputFiles(
    await Promise.all(
      ['48.png', '128.png'].map(async (name) => ({
        name,
        mimeType: 'image/png',
        buffer: await readFile(resolve(extension, 'icons', name)),
      })),
    ),
  );
  await imageEditor.locator('.tf-thumb').nth(1).waitFor();
  assert.equal(await imageEditor.locator('.tf-share input:checked').count(), 0);
  await imageEditor.locator('.tf-cover').nth(1).click();
  const selectedImage = await imageEditor.locator('.tf-thumb').nth(1).getAttribute('src');
  assert.match(selectedImage, /^data:image\/webp;base64,/);
  await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await reelCard.locator('.attached-preview img').waitFor();
  assert.equal(await reelCard.locator('.attached-preview img').getAttribute('src'), selectedImage);
  await filters.getByText('画像', { exact: true }).click();
  await reelCard.locator('.attached-preview').click();
  await page.locator('.attached-viewer img').waitFor();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.attached-count').textContent(), '1 / 2');
  await page.keyboard.press('Escape');
  await page.locator('.attached-viewer').waitFor({ state: 'detached' });
  await filters.getByText('記事', { exact: true }).click();
  assert.equal(await demoGrid.locator('.post-card').count(), 2);
  await demoGrid.getByRole('button', { name: 'ブックマークを編集' }).first().click();
  await page.getByLabel('ページの概要').fill('この変更はサンプル内のみ');
  await page.getByRole('button', { name: '保存する', exact: true }).click();
  await demoGrid.getByText('この変更はサンプル内のみ').waitFor();
  await page.getByRole('button', { name: 'サンプルをリセット' }).click();
  await demoGrid.locator('.post-card').nth(13).waitFor();
  assert.equal(await demoGrid.getByText('この変更はサンプル内のみ').count(), 0);
  await page.screenshot({ path: 'test-results/truefav-cover.png' });
  await page.screenshot({ path: 'test-results/truefav-preview.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/truefav-mobile.png', fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('.breadcrumbs .demo-link').click();
  await page.waitForURL('**/index.html');
  await page.locator('.post-card').first().waitFor();
  assert.equal(await page.locator('.post-card').count(), 1);
  assert.equal(await page.locator('.bookmark-card').count(), 0);
  const link = 'https://x.com/fixture/status/103';
  const requests = [];
  await context.route('https://x.com/**', (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'URLを追加' }).click();
  const manual = page.getByRole('dialog');
  await manual.getByLabel('URL', { exact: true }).fill('https://www.reddit.com/r/example/comments/abc123/');
  assert.doesNotMatch(await manual.textContent(), /利用規約|自動取得しません/);
  assert.equal(await manual.locator('.dialog-heading p').isVisible(), false);
  await manual.getByLabel('URL', { exact: true }).fill(link);
  assert.equal(await manual.locator('.dialog-heading p').isVisible(), true);
  await manual.getByRole('button', { name: '保存する' }).click();
  await page.locator(`.bookmark-card .page-title[href="${link}"]`).waitFor();
  assert.equal(await page.locator('.bookmark-card .page-title').textContent(), link);
  assert.deepEqual(requests, [], 'pasting an X link does not visit X');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: extension startup, capture, tags, reload persistence, search, cloud setup guards, setup guide ID, demo isolation, responsive UI; no page errors.',
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
