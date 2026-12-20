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
  { id: '114', label: '旧識別子なしのいいね', action: 'like', accessible: true, plain: true },
  { id: '115', label: '旧識別子なしのブックマーク', action: 'bookmark', accessible: true, plain: true },
  { id: '116', label: '別の投稿者の時刻だけ', action: 'like', accessible: true, plain: true, skip: true },
  { id: '117', label: '引用内の時刻だけ', action: 'bookmark', accessible: true, plain: true, skip: true },
  { id: '118', label: '新しい詳細画面のいいね', action: 'like', engagement: 'detail' },
  { id: '119', label: '新しい詳細画面のブックマーク', action: 'bookmark', engagement: 'detail' },
  { id: '120', label: '新しい返信欄のいいね', action: 'like', engagement: 'timeline' },
  { id: '121', label: '新しい返信欄のブックマーク', action: 'bookmark', engagement: 'timeline' },
  { id: '122', label: '新しい返信欄でリンクが競合', action: 'like', engagement: 'mismatch', skip: true },
  {
    id: '123',
    label: '新しい詳細画面での解除',
    action: 'bookmark',
    engagement: 'detail',
    undo: true,
    skip: true,
  },
  { id: '124', label: '本文のリンクだけ', action: 'like', engagement: 'body', skip: true },
  { id: '127', label: '新旧が混在しボタン自体を再描画', action: 'like', engagement: 'mixed' },
  { id: '128', label: 'ボタン名が子要素に移動', action: 'bookmark', engagement: 'label' },
  { id: '129', label: '操作の種類と読み上げ名が矛盾', action: 'like', engagement: 'conflict', skip: true },
  { id: '130', label: '再描画中に投稿のリンクが変化', action: 'like', engagement: 'recycled', skip: true },
];
const selected = { like: 'unlike', bookmark: 'removeBookmark' };
const postText = (id) => '架空の投稿 ' + id;
const original = (id) => 'https://x.com/fixture/status/' + id;

function article({
  id,
  action,
  internal,
  duplicate,
  photo,
  quote,
  undo,
  accessible,
  countOnly,
  plain,
  engagement,
}) {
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
  // 投稿詳細も返信も時刻はリンクのテキストで、time 要素や従来の data-testid がない。
  if (engagement) {
    const detail = engagement === 'detail';
    const stamp = `<span><a id="base-ui-stamp-${id}" ${detail ? 'aria-current="page" data-status="active"' : ''} href="${permalink}">${detail ? '午後4:15 · 2026年12月20日' : '1時間'}</a></span>`;
    if (['mixed', 'label', 'conflict', 'recycled'].includes(engagement)) {
      const attributes = {
        mixed: 'data-engagement-action="like"',
        label: 'aria-labelledby="name-' + id + '"',
        conflict: 'data-engagement-action="bookmark" aria-label="Like"',
        recycled: 'title="Like"',
      };
      const update =
        engagement === 'mixed'
          ? 'this.replaceWith(this.cloneNode(true))'
          : engagement === 'recycled'
            ? "this.closest('article').dataset.href='/other/status/999'"
            : '';
      return `<article ${engagement === 'mixed' ? 'data-testid="tweet"' : ''} data-href="${permalink}">
        <a href="/fixture">架空の投稿者</a>${stamp}
        <div dir="auto" lang="ja">${postText(id)}</div>
        <div role="toolbar"><span id="action-${id}" role="button" ${attributes[engagement]} aria-pressed="false"
          onclick="this.setAttribute('aria-pressed','true');${update}"><span id="name-${id}">${action}</span></span></div>
      </article>`;
    }
    const inner = `<article ${detail ? '' : 'role="none"'}>
      <a href="/fixture">架空の投稿者</a><a href="/fixture">@fixture</a>
      ${engagement === 'body' ? '' : stamp}
      <div dir="auto" lang="ja">${postText(id)}${engagement === 'body' ? stamp : ''}</div>
      <div role="group" aria-label="2件の返信、3件のいいね">
        <div data-engagement-action="reply"><button aria-pressed="false" aria-label="返信"></button></div>
        <div data-engagement-action="${action}"><button id="action-${id}" aria-pressed="${!!undo}"
          aria-label="${names[before]}" onclick="this.setAttribute('aria-label','${updated}');this.setAttribute('aria-pressed','${!undo}')">${before}</button></div>
      </div>
    </article>`;
    if (detail) return inner;
    return `<div role="article" data-href="${engagement === 'mismatch' ? '/fixture/status/555' : permalink}">
      <a aria-hidden="true" href="${permalink}" tabindex="-1"></a>${inner}</div>`;
  }
  const button = accessible
    ? `<button id="action-${id}" aria-label="${names[before]}"
    ${action === 'like' ? 'aria-pressed="false"' : ''}
    onclick="this.setAttribute('aria-label','${updated}');if(this.hasAttribute('aria-pressed'))this.setAttribute('aria-pressed','${!countOnly}')">${before}</button>`
    : `<button id="action-${id}" data-testid="${before}" aria-pressed="${!!undo}"
    onclick="this.dataset.testid='${after}';this.setAttribute('aria-pressed','${!undo}')">${before}</button>`;
  if (plain) {
    const href = id === '116' ? '/other/status/' + id : permalink;
    const date = `<a href="${href}">${time}</a>`;
    return `<article><a href="/fixture">架空の投稿者</a>
      ${id === '117' ? '<div role="link">' + date + '</div>' : date}
      <div dir="auto" lang="ja">${postText(id)}</div>
      <div role="group" aria-label="2件の返信">${button}</div></article>`;
  }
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
  for (const { id, label, action, skip, undo, accessible, countOnly, engagement } of cases) {
    const changed = engagement
      ? (await x.locator('#action-' + id).getAttribute('aria-pressed')) === String(!undo)
      : accessible
        ? (await x.locator('#action-' + id).getAttribute('aria-label')) ===
          (action === 'like'
            ? countOnly
              ? '4件のいいね。いいねする'
              : '4件のいいね'
            : undo
              ? 'ブックマーク'
              : '3件のブックマーク。ブックマークに追加済み')
        : (await x.locator('#action-' + id).getAttribute('data-testid')) ===
          (undo ? action : selected[action]);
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

  // 確認ありの場合は選択だけでは保存しない。キャンセルした投稿を一覧に残さない。
  await app.locator('.settings-button').click();
  await app.getByRole('tab', { name: 'SNS連携', exact: true }).click();
  await app
    .locator('#settings-panel label.setting-row')
    .filter({ has: app.getByText('保存前に内容を確認', { exact: true }) })
    .locator('input')
    .check();
  await app.waitForFunction(
    async () =>
      (await chrome.storage.local.get('truefav-settings'))['truefav-settings']?.confirmBeforeSave === true,
  );
  await app.keyboard.press('Escape');
  await x.bringToFront();
  await x.reload();
  await x.waitForTimeout(1100);
  for (const item of [
    { id: '125', action: 'like', engagement: 'detail' },
    { id: '126', action: 'bookmark', engagement: 'timeline' },
  ]) {
    await x.evaluate((html) => document.body.insertAdjacentHTML('afterbegin', html), article(item));
    await x.locator('#action-' + item.id).click();
    await x.locator('#truefav-capture-panel').waitFor();
    const session = await context.newCDPSession(x);
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    await session.detach();
    assert.ok(nodes.some((n) => n.name?.value === 'TrueFavに保存しますか？'));
    await x.keyboard.press('Escape');
    await x.locator('#truefav-capture-panel').waitFor({ state: 'detached' });
  }
  await app.bringToFront();
  assert.equal(await app.locator('.post-card').count(), expected.length);
  assert.deepEqual(errors, []);
  console.log('PASS: review and cancel like/bookmark on the new X layout');
} finally {
  await context.close();
}
