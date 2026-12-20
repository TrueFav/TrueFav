// node scripts/browser-x-capture-check.mjs [展開済みの拡張版フォルダー]
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const home = 'https://x.com/home';
const cases = [
  { id: '101', label: '通常のいいね', action: 'like' },
  { id: '102', label: '通常のブックマーク', action: 'bookmark' },
  { id: '103', label: '投稿者と /i/web/status/', action: 'like', internal: true },
  { id: '104', label: '非表示の複製ボタン', action: 'bookmark', duplicate: true },
  { id: '105', label: 'リンク外の時刻と写真リンク', action: 'like', photo: true },
  { id: '106', label: 'スクリプトによるクリック', action: 'like', script: true, skip: true },
  { id: '107', label: '引用内の操作', action: 'like', quote: true, skip: true },
  { id: '108', label: 'いいねの解除', action: 'like', undo: true, skip: true },
  { id: '109', label: 'ブックマークの解除', action: 'bookmark', undo: true, skip: true },
  { id: '110', label: '読み上げ用の件数と押下状態', action: 'like', accessible: true },
  { id: '111', label: '読み上げ用の追加済み表示', action: 'bookmark', accessible: true },
  { id: '112', label: '読み上げ用の解除表示', action: 'bookmark', accessible: true, undo: true, skip: true },
  { id: '113', label: '件数だけ変化', action: 'like', accessible: true, countOnly: true, skip: true },
];
const selected = { like: 'unlike', bookmark: 'removeBookmark' };
const postText = (id) => '架空の投稿 ' + id;
const original = (id) => 'https://x.com/fixture/status/' + id;

function article({ id, action, internal, duplicate, photo, quote, undo, accessible, countOnly }) {
  const time = '<time datetime="2026-10-30T03:00:00Z">昨日</time>';
  const permalink = internal ? '/i/web/status/' + id : '/fixture/status/' + id;
  const before = undo ? selected[action] : action;
  const after = undo ? action : selected[action];
  const names = {
    like: '3件のいいね。いいねする',
    unlike: '4件のいいね',
    bookmark: 'ブックマーク',
    removeBookmark: '3件のブックマーク。ブックマークに追加済み',
  };
  const updated = countOnly ? '4件のいいね。いいねする' : names[after];
  const button = accessible
    ? `<button id="action-${id}" aria-label="${names[before]}"
    ${action === 'like' ? 'aria-pressed="false"' : ''}
    onclick="this.setAttribute('aria-label','${updated}');if(this.hasAttribute('aria-pressed'))this.setAttribute('aria-pressed','${!countOnly}')">${before}</button>`
    : `<button id="action-${id}" data-testid="${before}" aria-pressed="${!!undo}"
    onclick="this.dataset.testid='${after}';this.setAttribute('aria-pressed','${!undo}')">${before}</button>`;
  const quoted = `<div data-testid="quoteTweet">
    <div data-testid="User-Name"><a href="/quoted">引用元</a><a href="/quoted/status/207">${time}</a></div>
    <div data-testid="tweetText">引用した別の投稿</div>${button}
  </div>`;
  return `<article ${accessible ? 'role="article"' : 'data-testid="tweet"'}>
    <div data-testid="User-Name"><a href="/fixture">架空の投稿者</a>
      ${photo ? time : `<a href="${permalink}">${time}</a>`}
    </div>
    <div data-testid="tweetText">${postText(id)}</div>
    ${photo ? `<a href="${permalink}/photo/1"><div data-testid="tweetPhoto">写真</div></a>` : ''}
    ${duplicate ? `<button hidden data-testid="${action}">複製</button>` : ''}
    ${quote ? quoted : button}
  </article>`;
}

const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8">
  <style>article{padding:6px}button{padding:4px}</style>
  <body>${cases.map(article).join('')}</body></html>`;

async function configure(app) {
  await app.locator('.settings-button').click();
  await app.getByRole('tab', { name: 'SNS連携', exact: true }).click();
  // 初期描画では各チェック欄が空なので、保存済みの設定を読み終えてから操作する。
  await app.getByLabel('Xと連携', { exact: true }).and(app.locator(':enabled')).waitFor();
  for (const name of ['Xと連携', 'Xのいいね', 'Xのブックマーク']) {
    await app.getByLabel(name, { exact: true }).check();
  }

  // 旧版では確認をオフにしても保存後の編集欄がオンのまま残る。
  const setting = (name) =>
    app
      .locator('#settings-panel label.setting-row')
      .filter({ has: app.getByText(name, { exact: true }) })
      .locator('input');
  await setting('保存前に内容を確認').uncheck();
  await app.waitForFunction(
    async () =>
      (await chrome.storage.local.get('truefav-settings'))['truefav-settings']?.confirmBeforeSave === false,
  );
  await setting('即時保存後に編集欄を表示').uncheck();
  await app.waitForFunction(async () => {
    const { 'truefav-settings': settings, 'truefav-actions:https://x.com': actions } =
      await chrome.storage.local.get(['truefav-settings', 'truefav-actions:https://x.com']);
    return (
      settings?.captureEnabled &&
      !settings.confirmBeforeSave &&
      !settings.tagPromptEnabled &&
      actions?.includes('like') &&
      actions.includes('bookmark')
    );
  });
  await app.keyboard.press('Escape');
  await app.locator('#settings-panel').waitFor({ state: 'hidden' });
}

const context = await launchFixture('', resolve(process.argv[2] || 'dist'), { width: 1366, height: 960 });
try {
  // 一時プロファイルで架空のタイムラインだけを返し、実際のXや外部サービスには接続しない。
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    if (request.url() === home && request.method() === 'GET')
      return route.fulfill({ contentType: 'text/html', body: fixture });
    return route.abort();
  });
  const errors = [];
  context.on('weberror', (event) => errors.push(event.error().message));
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const app = await context.newPage();
  await app.goto(new URL('index.html', worker.url()).href);
  const version = await app.evaluate(() => chrome.runtime.getManifest().version);
  await configure(app);

  const x = await context.newPage();
  await x.goto(home);
  // 0.19.4 には診断メッセージがないため、初回設定の受信を待つ。
  await x.waitForTimeout(1200);
  for (const { id, script } of [...cases].reverse()) {
    const button = x.locator('#action-' + id);
    if (script) await button.evaluate((node) => node.click());
    else await button.click();
  }

  // 解除や引用の誤保存も見逃さないように、最後のクリックの選択確定を待ってから一覧を調べる。
  await x.waitForTimeout(1500);
  await app.bringToFront();
  const expected = cases
    .filter((item) => !item.skip)
    .map(({ id }) => original(id))
    .sort();
  await app
    .waitForFunction(
      (urls) => urls.every((url) => document.querySelector('.post-card .original-link[href="' + url + '"]')),
      expected,
      { timeout: 5000 },
    )
    .catch((error) => {
      // 旧版で一部の操作が検出されなくても、全ケースを出力してから失敗させる。
      if (error.name !== 'TimeoutError') throw error;
    });
  const cards = await app.locator('.post-card').evaluateAll((items) =>
    items.map((card) => ({
      url: card.querySelector('.original-link')?.href,
      text: card.querySelector('.post-text')?.textContent,
    })),
  );
  const results = [];
  for (const { id, label, action, skip, undo, accessible, countOnly } of cases) {
    const changed = accessible
      ? (await x.locator('#action-' + id).getAttribute('aria-label')) ===
        (action === 'like'
          ? countOnly
            ? '4件のいいね。いいねする'
            : '4件のいいね'
          : undo
            ? 'ブックマーク'
            : '3件のブックマーク。ブックマークに追加済み')
      : (await x.locator('#action-' + id).getAttribute('data-testid')) === (undo ? action : selected[action]);
    const saved = cards.some((card) => card.url === original(id) && card.text === postText(id));
    results.push({ id, label, action, changed, expected: !skip, saved });
  }
  console.log(JSON.stringify({ version, results, cards, errors }, null, 2));
  assert.deepEqual(errors, []);
  assert.deepEqual(
    results.filter((row) => !row.changed || row.saved !== row.expected),
    [],
  );
  assert.deepEqual(cards.map((card) => card.url).sort(), expected);
} finally {
  await context.close();
}
