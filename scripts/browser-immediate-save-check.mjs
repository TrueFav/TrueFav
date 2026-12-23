import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const extension = resolve(process.env.TRUEFAV_BUILD || 'dist');
const profile = await mkdtemp(join(tmpdir(), 'truefav-immediate-save-'));
const home = 'https://x.com/home';
const posts = ['即時保存の確認です。', '編集欄を使う投稿です。', '再度、通知だけで保存します。'];
const articles = posts
  .map(
    (text, index) =>
      '<article data-testid="tweet"><div data-testid="User-Name"><a href="/fixture">サンプル投稿者</a>' +
      '<a href="/fixture/status/123456789012345678' +
      index +
      '"><time datetime="2026-10-30T03:00:00Z">昨日</time></a></div>' +
      '<div data-testid="tweetText">' +
      text +
      '</div>' +
      '<button data-testid="like" onclick="this.dataset.testid=&quot;unlike&quot;;this.textContent=&quot;いいね済み&quot;">いいね</button></article>',
  )
  .join('');
const fixture =
  '<!doctype html><html lang="ja"><meta charset="utf-8"><style>body{padding:50px}article{max-width:550px;padding:25px}button{padding:12px}</style><a data-testid="AppTabBar_Profile_Link" href="/myself">自分</a>' +
  articles +
  '</html>';
const errors = [];
let libraryUrl;

function nodes(node) {
  return [node, ...(node.children ?? []).flatMap(nodes), ...(node.shadowRoots ?? []).flatMap(nodes)];
}

async function save(page, index, withEditor) {
  const context = page.context();
  const x = await context.newPage();
  try {
    const cdp = await context.newCDPSession(x);
    await x.goto(home);
    // Wait for the extension content script to receive the saved settings.
    await x.waitForTimeout(1200);
    await x
      .locator('article')
      .filter({ hasText: posts[index] })
      .getByRole('button', { name: 'いいね' })
      .click();
    await x.locator('#truefav-capture-panel').waitFor();
    // Both the brief notification and the editor use the same closed shadow root.
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const host = nodes(root).find((node) => node.attributes?.includes('truefav-capture-panel'));
    assert.ok(host?.shadowRoots?.length, 'capture shadow root');
    const panel = host.shadowRoots.flatMap(nodes);
    assert.ok(
      panel.some((node) => node.nodeValue === 'TrueFavのメインに保存しました'),
      'saved without a review prompt',
    );
    const fields = panel.filter((node) => ['INPUT', 'TEXTAREA'].includes(node.nodeName));
    if (withEditor)
      assert.ok(
        fields.some((node) => node.attributes?.includes('新しいタグ')),
        'tag editor available',
      );
    else assert.equal(fields.length, 0, 'save notification must have no editing fields');
    const notification = x.locator('#truefav-capture-panel');
    if (index === 0) {
      for (let i = 0; i < 2; i++) {
        await notification.hover({ position: { x: 25, y: 15 } });
        await x.waitForTimeout(2700);
        assert.ok(await notification.isVisible(), 'hover pauses dismissal, including repeated entry');
        await x.mouse.move(3, 3);
      }
    }
    if (!withEditor) await notification.waitFor({ state: 'detached', timeout: 4500 });
    else {
      await notification.hover({ position: { x: 25, y: 15 } });
      await x.mouse.move(3, 3);
      await x.waitForTimeout(2700);
      assert.ok(await notification.isVisible(), 'the editor must stay open after leaving');
    }
    await page.locator('.post-card').filter({ hasText: posts[index] }).waitFor();
    assert.equal(await page.locator('.post-card').count(), index + 1);
  } finally {
    await x.close();
  }
}

async function run(restart) {
  const context = await launchFixture(profile, extension, { width: 1366, height: 900 });
  try {
    context.on('page', (p) => p.on('pageerror', (error) => errors.push(error.message)));
    await context.setOffline(true);
    await context.route(/^https?:/, (route) => {
      if (route.request().url() === home && route.request().method() === 'GET')
        return route.fulfill({ contentType: 'text/html', body: fixture });
      return route.abort();
    });
    if (!libraryUrl) {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      libraryUrl = new URL('index.html', worker.url()).href;
    }
    const page = await context.newPage();
    await page.goto(libraryUrl);
    const toggle = (name) =>
      page
        .locator('#settings-panel label.setting-row')
        .filter({ has: page.getByText(name, { exact: true }) })
        .locator('input[type=checkbox]');
    const review = toggle('保存前に内容を確認');
    const editor = toggle('即時保存後に編集欄を表示');
    async function openSocial() {
      await page.locator('.settings-button').click();
      const link = page.getByRole('button', { name: 'SNSの連携を設定する', exact: true });
      const heading = page.getByRole('heading', { name: 'データの保存先', exact: true });
      await link.scrollIntoViewIfNeeded();
      const buttonBox = await link.boundingBox();
      const headingBox = await heading.boundingBox();
      assert.ok(headingBox.y > buttonBox.y + buttonBox.height, 'storage heading below the social button');
      await link.click();
      await review.waitFor();
    }
    async function closeSocial() {
      await page.keyboard.press('Escape');
      await page.locator('#settings-panel').waitFor({ state: 'hidden' });
    }
    async function verify(confirm, prompt) {
      await page.waitForFunction(
        async ([confirm, prompt]) => {
          const s = (await chrome.storage.local.get('truefav-settings'))['truefav-settings'];
          return s?.confirmBeforeSave === confirm && (confirm || s?.tagPromptEnabled === prompt);
        },
        [confirm, prompt],
      );
      await review.and(page.locator(':enabled')).waitFor();
      await editor.waitFor({ state: confirm ? 'hidden' : 'visible' });
      assert.equal(await review.isChecked(), confirm);
      if (!confirm) {
        assert.equal(await editor.isChecked(), prompt);
        assert.ok(await editor.isEnabled(), 'user may enable the editor independently');
      }
    }
    if (!restart) {
      await openSocial();
      assert.ok(await review.isChecked(), 'review defaults to on');
      await review.uncheck();
      await verify(false, false);
      await closeSocial();
      await save(page, 0, false);
      await openSocial();
      await editor.check();
      await verify(false, true);
      await closeSocial();
      console.log(
        'PASS: switching to immediate save clears both switches, saves a card and shows a notification only.',
      );
    } else {
      await page.locator('.post-card').filter({ hasText: posts[0] }).waitFor();
      await openSocial();
      await verify(false, true);
      await closeSocial();
      await save(page, 1, true);
      console.log('PASS: manually enabled editor survives browser restart and appears after saving.');
      await openSocial();
      await review.check();
      await verify(true, null);
      await review.uncheck();
      await verify(false, false);
      await closeSocial();
      await save(page, 2, false);
      console.log('PASS: turning review on and off again clears the editor preference.');
    }
  } finally {
    await context.close();
  }
}

try {
  await run(false);
  await run(true);
  assert.deepEqual(errors, []);
} finally {
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
