// 空の一時プロファイルでのみ実行。許可とブックマークは模擬し、外部通信を遮断する。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://bookmark-import.invalid';
const html = (await readFile(resolve(web, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const urls = ['https://walk.example/lake', 'https://walk.example/rail'];
const shared = 'https://walk.example/map';
const tree = [
  {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: 'ブックマーク バー',
        folderType: 'bookmarks-bar',
        children: [
          {
            id: '2',
            title: '仕事',
            children: [
              { id: '3', title: '仕事の地図', url: shared },
              { id: '4', title: '社内報', url: 'https://office.example/news' },
            ],
          },
          {
            id: '5',
            title: '休日',
            children: [
              { id: '6', title: '休日の地図', url: shared, dateAdded: Date.UTC(2024, 0, 1) },
              { id: '7', title: '対象外', url: 'chrome://bookmarks/' },
            ],
          },
        ],
      },
    ],
  },
];

function mockBookmarks(fixture) {
  const api = window.browser?.runtime?.id ? window.browser : chrome;
  const state = (window.testBookmarks = { events: [], granted: false, mode: 'deny' });
  const contains = api.permissions.contains.bind(api.permissions);
  api.permissions.contains = async (p) =>
    p.permissions?.includes('bookmarks') ? state.granted : contains(p);
  api.permissions.request = async (p) => {
    state.events.push(['request', p, navigator.userActivation.isActive]);
    state.granted = state.mode !== 'deny';
    return state.granted;
  };
  api.permissions.remove = async (p) => {
    state.events.push(['release', p]);
    state.granted = false;
    return true;
  };
  const bookmarks = {
    async getTree() {
      state.events.push(['read']);
      if (!state.granted || state.mode === 'failure') throw Error('mock-read-error');
      return structuredClone(fixture);
    },
  };
  // 許可前には API 自体が使えない環境でも、取り込みを始められること。
  Object.defineProperty(api, 'bookmarks', { get: () => (state.granted ? bookmarks : undefined) });
}

async function check(page, entry, extension) {
  const errors = [];
  page.on('filechooser', () => errors.push('unexpected file chooser'));
  page.on('pageerror', (error) => errors.push(error.message));
  if (extension) await page.addInitScript(mockBookmarks, tree);
  if (extension) {
    await page.goto(entry);
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-data').click();
    await page.locator('#migration-source').selectOption('bookmarks');
  } else await page.goto(entry + '#migrate=bookmarks');
  const direct = page.locator('#import-chrome-bookmarks');
  const preview = page.locator('dialog.migration-preview[open]');
  const counts = preview.locator('.migration-counts strong');
  const submit = preview.locator('.dialog-footer .primary');
  const status = page.locator('#transfer-import-status:is([data-state=done], [data-state=error])');
  const permission = { permissions: ['bookmarks'] };
  const request = ['request', permission, true];
  const access = [request, ['read'], ['release', permission]];
  async function events(expected) {
    const { events, granted } = await page.evaluate(() => window.testBookmarks);
    assert.deepEqual(events, expected);
    assert.equal(granted, false);
  }
  async function finish() {
    await preview.waitFor({ state: 'hidden' });
    await status.waitFor();
    assert.equal(await status.getAttribute('data-state'), 'done', await status.innerText());
  }
  await page.locator('#import-bookmarks').waitFor();
  assert.equal(await page.locator('#migration-source').inputValue(), 'bookmarks');
  assert.equal(await direct.isVisible(), extension);
  if (extension) {
    await events([]);
    await direct.click();
    await status.waitFor();
    await events([request]);
    assert.equal(await preview.count(), 0);
    assert.ok(await page.locator('#import-bookmarks').isEnabled());
  }

  // 拒否しても貼り付けは利用できる。重複と内部ページが保存されないことを確かめる。
  const list = page.locator('#bookmark-url-list');
  if (!(await list.evaluate((d) => d.open))) await list.locator('summary').click();
  const text = page.locator('#import-bookmark-urls');
  await text.fill([urls[0], '', urls[1], urls[0], 'chrome://bookmarks/'].join('\n'));
  assert.ok(await list.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
  await page.locator('#import-bookmark-urls-preview').click();
  await preview.waitFor();
  assert.deepEqual(await counts.allTextContents(), ['2', '0', '1', '1']);
  await submit.click();
  await finish();
  const expected = [...urls];
  if (extension) {
    await events([request]);
    // 読み取りエラーでも許可を返し、再試行とプレビューのキャンセルを妨げない。
    await page.evaluate(() => (window.testBookmarks.mode = 'failure'));
    await direct.click();
    await status.waitFor();
    await events([request, ...access]);
    assert.doesNotMatch(await status.innerText(), /mock-read-error/);
    await page.evaluate(() => (window.testBookmarks.mode = 'allow'));
    await direct.click();
    await preview.waitFor();
    await events([request, ...access, ...access]);
    assert.deepEqual(await counts.allTextContents(), ['2', '0', '1', '1']);
    await preview.locator('.dialog-footer .secondary').click();
    await finish();

    // 異なるフォルダー内に同じURLがあっても、選択した方のタイトルとタグだけを残す。
    await direct.click();
    await preview.waitFor();
    await events([request, ...access, ...access, ...access]);
    await preview.locator('.migration-select-none').click();
    assert.ok(await submit.isDisabled());
    await preview.locator('.migration-option').filter({ hasText: '休日' }).locator('input').check();
    assert.equal(await preview.locator('.migration-samples strong').textContent(), '休日の地図');
    await submit.click();
    await finish();
    expected.push(shared);
  }

  await page.reload();
  const cards = page.locator('.post-grid .post-card');
  await cards.nth(expected.length - 1).waitFor();
  const stored = await cards.locator('.page-title').evaluateAll((links) => links.map((a) => a.href));
  assert.deepEqual(stored.sort(), expected.sort());
  if (extension) {
    await events([]);
    const selected = cards.filter({ hasText: '休日の地図' });
    assert.deepEqual(await selected.locator('.card-tags .tag-pill').allTextContents(), [
      'ブックマーク バー',
      '休日',
    ]);
    assert.equal(await selected.locator('.saved-date').getAttribute('datetime'), '2024-01-01T00:00:00.000Z');
  }
  assert.deepEqual(errors, []);
  await page.close();
}

const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 860,
});
try {
  const requests = [];
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/index.html')
      return route.fulfill({ contentType: 'text/html', body: html });
    if (url.origin === origin && /^\/(?:assets\/|icons\/)?[\w-][\w.-]*$/.test(url.pathname))
      return route.fulfill({ path: resolve(web, url.pathname.slice(1)) });
    requests.push(url.origin);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  assert.ok(manifest.optional_permissions.includes('bookmarks'));
  assert.ok(!manifest.permissions.includes('bookmarks'));
  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 320, height: 750 });
  await check(mobile, origin + '/index.html', false);
  assert.deepEqual(requests, []);
  console.log('PASS Web: 320px, paste URLs, exclude internal pages, merge duplicates, no file or network');
  await check(await context.newPage(), new URL('/index.html', worker.url()).href, true);
  assert.deepEqual(requests, []);
  console.log(
    'PASS extension: denial, URL fallback, release after failure and success, cancel, select folder',
  );
} finally {
  await context.close();
}
