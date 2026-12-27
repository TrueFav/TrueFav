import { launchFixture } from './extension-fixture.mjs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const extension = resolve(process.env.TRUEFAV_BUILD || 'dist');
const profile = await mkdtemp(`${tmpdir()}/truefav-bookmark-`);
const context = await launchFixture(profile, extension, { width: 1366, height: 920 });
const errors = [];
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);
  await page.locator('.empty-state .first-url').waitFor();
  const article = 'https://example.org/read?id=17';
  const title = '旅先の喫茶店を探す';
  const description =
    '見どころ（https://example.org/map?q=1&b=2）。' +
    '旅に出る前に見返す、古い喫茶店の案内です。'.repeat(8) +
    '巻末には自家焙煎を楽しめるお店の地図もあります。';
  const visited = [];
  await context.route('https://example.org/**', (route) => {
    visited.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>Link target</title>' });
  });
  await page.getByRole('button', { name: 'URLを追加' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('URL', { exact: true }).fill(article);
  await dialog.getByLabel('タイトル').fill(title);
  await dialog.getByLabel('ページの概要').fill(description);
  assert.ok(await dialog.getByLabel('公開時刻').isDisabled());
  await dialog.getByLabel('公開日').fill('2025-05-12');
  await dialog.getByLabel('公開時刻').fill('09:35');
  await dialog.getByRole('button', { name: '保存する' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  const bookmark = page.locator('.post-grid .bookmark-card');
  const search = page.getByRole('searchbox');
  await bookmark.getByText(title).waitFor();
  assert.equal(await bookmark.locator('.page-title').getAttribute('href'), article);
  assert.equal(
    await bookmark.locator('.post-text a').getAttribute('href'),
    'https://example.org/map?q=1&b=2',
  );
  assert.equal(await bookmark.locator('.publication-date').textContent(), '2025/05/12 09:35 公開');
  const savedAt = await bookmark.locator('.saved-date').getAttribute('datetime');
  await page.getByRole('button', { name: 'URLを追加' }).click();
  const input = dialog.getByLabel('URL', { exact: true });
  const hint = dialog.locator('.saved-link-hint');
  await input.fill(article + '&utm_source=referral');
  await hint.waitFor();
  await input.fill(article + '#another');
  await hint.waitFor({ state: 'hidden' });
  await input.fill(article + '&gclid=mobile');
  await dialog.getByLabel('タイトル').fill('この入力は既存カードを上書きしない');
  await dialog.getByRole('button', { name: '保存する' }).click();
  await dialog.locator('.saved-link-hint:focus').waitFor();
  assert.equal(await bookmark.count(), 1);
  assert.equal(await dialog.getByLabel('タイトル').inputValue(), 'この入力は既存カードを上書きしない');
  await hint.getByRole('button', { name: 'カードを編集' }).click();
  await dialog.getByRole('heading', { name: 'ブックマークを編集' }).waitFor();
  assert.equal(await input.inputValue(), article);
  assert.equal(await dialog.getByLabel('タイトル').inputValue(), title);
  assert.equal(await dialog.getByLabel('ページの概要').inputValue(), description);
  await dialog.getByRole('button', { name: 'キャンセル' }).click();
  console.log(
    'PASS: duplicate link warning preserved the draft and opened the original card only by request.',
  );
  const checkToggle = async (card, lines, word) => {
    const text = card.locator('.post-text');
    const toggle = card.locator('.read-more');
    await toggle.waitFor();
    const lineCount = () =>
      text.evaluate((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)));
    assert.equal(await lineCount(), lines);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await card.locator('.match-excerpt mark').waitFor();
    assert.equal(await card.locator('.match-excerpt mark').textContent(), word);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.ok((await lineCount()) > lines);
    assert.equal(await card.locator('.match-excerpt').isVisible(), false);
    await toggle.click();
    assert.equal(await lineCount(), lines);
  };
  await search.fill('自家焙煎 -紅茶');
  await checkToggle(bookmark, 3, '自家焙煎');
  assert.equal(await bookmark.locator('.post-text').textContent(), description);
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/bookmark-hit.png' });
  await search.fill('自家焙煎 -地図');
  assert.equal(await bookmark.count(), 0);
  await search.fill('example.org');
  await bookmark.getByRole('button', { name: 'ブックマークを編集' }).click();
  await dialog.getByLabel('タイトル').fill(title + ' 改訂版');
  assert.equal(await dialog.getByLabel('公開日').inputValue(), '2025-05-12');
  assert.equal(await dialog.getByLabel('公開時刻').inputValue(), '09:35');
  await dialog.getByLabel('公開時刻').fill('');
  await dialog.getByRole('button', { name: '保存する' }).click();
  await bookmark.getByText(title + ' 改訂版').waitFor();
  assert.equal(await bookmark.locator('.publication-date').textContent(), '2025/05/12 公開');
  assert.equal(await bookmark.locator('.saved-date').getAttribute('datetime'), savedAt);
  await search.fill('');
  const x = await context.newPage();
  await context.route('https://x.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><meta charset="utf-8">
    <article data-testid="tweet"><div data-testid="User-Name"><a href="/fixture">読書メモ</a>
    <a href="/fixture/status/701701"><time datetime="2026-11-01T03:00:00Z">昨日</time></a></div>
    <div data-testid="tweetText">  ☕ 記事はこちら <a href="https://t.co/abcd" title="${article}&amp;utm_source=x"><span style="font-size:0">https://</span>example.org/<span>rea…</span><span hidden>d?id=17</span></a>。<br>
    ${'今回は路地裏にあるお店を訪ねました。<br>'.repeat(7)}帰り道の寄り道におすすめ。
    <a href="https://t.co/efgh" title="https://example.org/route...">example.org/route...</a></div>
    <button data-testid="like" onclick="this.dataset.testid='unlike'">いいね</button></article>`,
    }),
  );
  await x.goto('https://x.com/home');
  await x.waitForTimeout(800);
  await x.getByText('いいね').click();
  // Review is enabled on a new profile. The editor uses a closed shadow root.
  await x.locator('#truefav-capture-panel').waitFor();
  assert.equal(await page.locator('.post-grid .post-card').count(), 1);
  const cdp = await context.newCDPSession(x);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const save = nodes.find((node) => node.role?.value === 'button' && node.name?.value === '保存する');
  assert.ok(save, 'the review panel offers a save button');
  await cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: save.backendDOMNodeId });
  const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: save.backendDOMNodeId });
  await x.mouse.click((model.border[0] + model.border[4]) / 2, (model.border[1] + model.border[5]) / 2);
  await cdp.detach();
  await bookmark.locator('.related-button').waitFor();
  await page.bringToFront();
  await bookmark.locator('.related-button').click();
  await dialog.getByText('読書メモ').waitFor();
  assert.equal(await dialog.locator('.post-text a').first().getAttribute('href'), article + '&utm_source=x');
  await dialog.locator('.link-preview[href="https://t.co/efgh"]').waitFor();
  assert.equal(await dialog.locator('.link-preview').count(), 1);
  await page.keyboard.press('Escape');
  const tweet = page.locator('.post-grid .post-card:not(.bookmark-card)');
  await page.reload();
  await tweet.waitFor();
  await search.fill('rea');
  const first = tweet.locator('.post-text a').first();
  assert.equal(await first.textContent(), 'example.org/rea…');
  assert.equal(await first.locator('mark').textContent(), 'rea');
  assert.equal(await first.getAttribute('title'), article + '&utm_source=x');
  assert.equal(await first.getAttribute('rel'), 'noopener noreferrer');
  const preview = tweet.locator('.link-preview');
  await preview.waitFor();
  assert.equal(await preview.textContent(), 'example.org');
  assert.equal(await preview.getAttribute('href'), 'https://t.co/efgh');
  assert.deepEqual(visited, []);
  const [opened] = await Promise.all([context.waitForEvent('page'), first.click()]);
  await opened.waitForURL(article + '&utm_source=x');
  assert.deepEqual(visited, [article + '&utm_source=x']);
  await opened.close();
  await page.bringToFront();
  await tweet.locator('.read-more').click();
  assert.equal(await preview.count(), 0);
  const second = tweet.locator('.post-text a').last();
  assert.equal(await second.textContent(), 'example.org/route...');
  assert.equal(await second.getAttribute('href'), 'https://t.co/efgh');
  await tweet.locator('.read-more').click();
  await preview.waitFor();
  await search.fill('route');
  await tweet.locator('.match-excerpt a[href="https://t.co/efgh"]').waitFor();
  assert.equal(await preview.count(), 0, 'a clickable search snippet needs no duplicate row');
  await search.fill('');
  console.log('PASS: inline links retained visible labels and opened the full URL only on click.');
  assert.equal(await tweet.locator('.publication-date').getAttribute('datetime'), '2026-11-01T03:00:00.000Z');
  await page.getByLabel('並び順').selectOption('posted-asc');
  assert.equal(
    await page.locator('.post-grid .publication-date').first().getAttribute('datetime'),
    '2025-05-12',
  );
  await page.getByLabel('並び順').selectOption('posted-desc');
  assert.equal(
    await page.locator('.post-grid .publication-date').first().getAttribute('datetime'),
    '2026-11-01T03:00:00.000Z',
  );
  await tweet.locator('.related-button').click();
  await dialog.getByText(title + ' 改訂版').waitFor();
  await page.keyboard.press('Escape');
  await search.fill('寄り道');
  await checkToggle(tweet, 5, '寄り道');
  await page.setViewportSize({ width: 390, height: 844 });
  await search.fill('自家焙煎');
  await checkToggle(bookmark, 3, '自家焙煎');
  await bookmark.getByRole('button', { name: 'ブックマークを編集' }).click();
  await dialog.getByLabel('ページの概要').fill('自家焙煎');
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await dialog.getByLabel('公開日').fill('');
  await dialog.getByRole('button', { name: '保存する' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await bookmark.locator('.post-text').getByText('自家焙煎', { exact: true }).waitFor();
  assert.equal(await bookmark.locator('.read-more').isVisible(), false);
  assert.equal(await bookmark.locator('.publication-date').count(), 0);
  assert.equal(await bookmark.locator('.saved-date').getAttribute('datetime'), savedAt);
  await search.fill('');
  assert.equal(await page.locator('.filter-row').getByText('ブックマーク', { exact: true }).count(), 0);
  await search.fill('改訂版');
  assert.equal(await tweet.count(), 0);
  assert.equal(await bookmark.count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Simulate an existing X capture from a version that saved only a URL list.
  const inviteLabel = 'https://discord.com/invite/game-community-123456789012345678…';
  const short = 'https://t.co/invite';
  const guide = 'https://guide.example/start';
  const clicked = [];
  await context.route('https://t.co/**', (route) => {
    clicked.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>Mock invite</title>' });
  });
  await page.evaluate(
    ({ inviteLabel, short, guide }) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('truefav');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('posts', 'readwrite');
          const now = new Date().toISOString();
          const text =
            'お知らせ\n大会の案内\n参加者募集\n日本鯖\n(' + inviteLabel + ' )の紹介。\n使い方 ' + guide;
          tx.objectStore('posts').put({
            kind: 'post',
            id: '701702',
            source: 'like',
            text,
            textLinks: [
              {
                start: text.indexOf(inviteLabel),
                end: text.indexOf(inviteLabel) + inviteLabel.length,
                url: short,
              },
              { start: text.indexOf(guide), end: text.length, url: guide },
            ],
            links: [short, guide],
            media: [],
            tags: [],
            savedAt: now,
            updatedAt: now,
            postedAt: null,
            author: { name: '大会の案内役', handle: 'fixture' },
            url: 'https://x.com/fixture/status/701702',
          });
          const saved = {
            kind: 'post',
            source: 'like',
            media: [],
            tags: [],
            savedAt: now,
            updatedAt: now,
            postedAt: null,
          };
          const add = (id, name, text, links) =>
            tx.objectStore('posts').put({
              ...saved,
              id,
              author: { name, handle: 'fixture' },
              text,
              links,
              url: 'https://x.com/fixture/status/' + id,
            });
          add('701703', '短い本文', '使い方 ' + guide, [guide]);
          add('701704', 'カードのみ', '添付した記事', ['https://t.co/preview']);
          add(
            '701705',
            '重複するリンク',
            guide +
              '\n長い本文\n'.repeat(5) +
              guide +
              '\nhttps://a.example/abc\nhttps://a.example/abc\nhttps://b.example/xyz',
            [guide, 'https://a.example/abc', 'https://b.example/xyz'],
          );
          add('701706', '幅で変わるリンク', 'あいうえお'.repeat(18) + '\n' + guide, [guide]);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    { inviteLabel, short, guide },
  );
  await page.reload();
  const inviteCard = page.locator('.post-card').filter({ hasText: '大会の案内役' });
  await inviteCard.waitFor();
  const sampleCard = (name) => page.locator('.post-card').filter({ hasText: name });
  const guideRow = inviteCard.locator('.link-preview');
  await guideRow.waitFor();
  assert.equal(await guideRow.getAttribute('href'), guide, 'the URL starting on line 5 is already usable');
  assert.equal(await guideRow.textContent(), 'guide.example');
  assert.equal(await sampleCard('短い本文').locator('.link-preview, .attachment-link').count(), 0);
  assert.equal(await sampleCard('カードのみ').locator('.link-preview').count(), 0);
  assert.equal(
    await sampleCard('カードのみ').locator('.attachment-link').getAttribute('href'),
    'https://t.co/preview',
  );
  assert.deepEqual(await sampleCard('重複するリンク').locator('.link-preview').allTextContents(), [
    'a.example',
    'b.example',
  ]);
  const resizeRow = sampleCard('幅で変わるリンク').locator('.link-preview');
  await resizeRow.waitFor();
  await page.setViewportSize({ width: 590, height: 844 });
  await resizeRow.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 844 });
  await resizeRow.waitFor();
  await inviteCard.locator('.read-more').click();
  assert.equal(await guideRow.count(), 0);
  await inviteCard.locator('.read-more').click();
  assert.equal(await guideRow.getAttribute('href'), guide);
  console.log(
    'PASS: only fully clipped links get rows, with deduplication, resize, toggle and search checks.',
  );
  await search.fill('discord.com');
  const anchors = inviteCard.locator('.post-text a');
  assert.deepEqual(await anchors.allTextContents(), [inviteLabel, guide]);
  assert.equal(await anchors.first().locator('mark').textContent(), 'discord.com');
  assert.equal(await anchors.last().getAttribute('href'), guide);
  assert.deepEqual(clicked, []);
  const [invite] = await Promise.all([context.waitForEvent('page'), anchors.first().locator('mark').click()]);
  await invite.waitForURL(short);
  assert.deepEqual(clicked, [short]);
  await invite.close();
  console.log('PASS: captured link positions open an abbreviated invite and a guide.');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: URL create, edit, reload, full search, hidden hits, responsive expand/collapse, related X posts in both directions.',
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
