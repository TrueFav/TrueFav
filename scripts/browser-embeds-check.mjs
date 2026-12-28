import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';
const desktop = { width: 1366, height: 900 };
const phone = { width: 360, height: 780 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');

async function checkTikTokFailure(page, card, preview, original, calls) {
  const fault = {
    'x-tiktok-player': true,
    type: 'onPlayerError',
    value: { errorCode: 2005, errorType: 'TEST' },
  };
  const raw = card.locator('.embed-raw-url');
  assert.equal(await raw.count(), 1);
  assert.equal(await raw.isVisible(), false);

  // 他の枠、別の配信元、形式違い、自動再生だけの失敗では手動再生の機会を残す。
  await preview.locator('iframe').evaluate((frame, data) => {
    const origin = new URL(frame.src).origin;
    const source = frame.contentWindow;
    const send = (overrides) =>
      window.dispatchEvent(new MessageEvent('message', { source, origin, data, ...overrides }));
    send({ source: window });
    send({ origin: 'https://unrelated.invalid' });
    send({ data: { ...data, 'x-tiktok-player': false } });
    send({ data: { ...data, value: { errorCode: 3002, errorType: 'AUTOPLAY_ERROR' } } });
  }, fault);
  assert.equal(await preview.locator('iframe').isVisible(), true);
  assert.equal(await preview.locator('.embed-status').isVisible(), false);

  // 外部通信を置き換えた公式枠から、準備完了の後にアプリ誘導時のエラーが届く。
  const fail = async (container) => {
    await container
      .frameLocator('iframe')
      .getByText('Loaded')
      .evaluate((_, data) => {
        parent.postMessage({ 'x-tiktok-player': true, type: 'onPlayerReady' }, '*');
        parent.postMessage(data, '*');
      }, fault);
    await container.locator('iframe').waitFor({ state: 'detached' });
    await container.locator('.embed-status').waitFor();
  };
  await fail(preview);
  await raw.waitFor();
  assert.equal(await preview.getAttribute('data-loaded'), null);
  assert.equal(await card.locator('.original-link').getAttribute('href'), original);
  assert.deepEqual(calls, []);

  await preview.locator('.tiktok-open').click();
  const modal = page.locator('.tiktok-dialog[open]');
  await fail(modal);
  const link = modal.locator('.dialog-footer a');
  assert.equal(await link.isVisible(), true);
  assert.equal(await link.getAttribute('href'), original.split('?')[0]);
  assert.equal(calls.length, 1);
  assert.match(calls.pop(), /player\/v1\/7180556415546731700\?autoplay=0/);
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
}

// Chrome本体の権限にも外部サイトにも触れず、許可と転送の順序を再現する。
async function checkAutomaticShortLinks(page, calls, original) {
  await page.addInitScript(() => {
    if (window !== top || location.protocol !== 'chrome-extension:') return;
    const listeners = new Set();
    const state = (window.shortTest = { requests: [], checks: [], fetches: [] });
    chrome.permissions.request = async (permission) => {
      state.requests.push(permission);
      return permission.origins[0] !== 'https://t.co/*' || state.requests.length > 1;
    };
    const contains = chrome.permissions.contains.bind(chrome.permissions);
    chrome.permissions.contains = async (permission, ...args) => {
      if (!permission.permissions?.includes('webRequest')) return contains(permission, ...args);
      state.checks.push(permission);
      return ['https://t.co/*', 'https://vt.tiktok.com/*', 'https://vm.tiktok.com/*'].includes(
        permission.origins?.[0],
      );
    };
    Object.defineProperty(chrome, 'webRequest', {
      configurable: true,
      value: {
        onBeforeRedirect: {
          addListener: (fn) => listeners.add(fn),
          removeListener: (fn) => listeners.delete(fn),
          hasListeners: () => listeners.size > 0,
        },
      },
    });
    const fetch = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      const redirects = {
        'https://t.co/AbC123': 'https://x.com/example/status/789012?tracking=private',
        'https://vt.tiktok.com/ZXyz1/': 'https://vm.tiktok.com/TR1/?tracking=private',
        'https://vm.tiktok.com/TR1/': 'https://www.tiktok.com/@demo/video/7180556415546731777',
      };
      if (typeof url !== 'string' || !Object.hasOwn(redirects, url)) return fetch(url, options);
      state.fetches.push(url);
      for (const notify of listeners)
        notify({
          url,
          initiator: location.origin,
          method: 'GET',
          statusCode: 302,
          redirectUrl: redirects[url],
        });
      return { type: 'opaqueredirect' };
    };
  });

  const card = page.locator('.post-grid .bookmark-card:has(.original-link[href^="https://t.co/"])');
  const short = card.locator('truefav-short-link[data-site=x]');
  const allow = short.locator('.short-automatic');
  const permission = { permissions: ['webRequest'], origins: ['https://t.co/*'] };
  const key = 'truefav.shortPreview.v1.x';
  const setting = () => page.evaluate((name) => localStorage.getItem(name), key);
  await page.reload();
  await allow.click();
  await page.waitForFunction(() => window.shortTest.requests.length === 1);
  assert.equal(await setting(), null);
  assert.deepEqual(await page.evaluate(() => window.shortTest.fetches), []);
  assert.deepEqual(calls, []);

  await allow.click();
  const preview = short.locator('truefav-preview[data-site=x]');
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await card.scrollIntoViewIfNeeded();
    await preview.frameLocator('iframe').getByText('Loaded').waitFor();
    await card.locator('.page-title').waitFor({ state: 'hidden' });
    assert.equal(await card.locator('.original-link').getAttribute('href'), original);
    assert.equal(await setting(), 'allow');
    assert.equal(await page.evaluate(() => localStorage.getItem('truefav.xCardPreview.v1')), null);
    assert.equal(await page.evaluate(() => chrome.webRequest.onBeforeRedirect.hasListeners()), false);
    assert.deepEqual(await page.evaluate(() => window.shortTest), {
      requests: reload ? [] : [permission, permission],
      checks: [permission],
      fetches: ['https://t.co/AbC123'],
    });
    assert.deepEqual(calls.splice(0), [
      'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=789012&lang=ja',
    ]);
  }
  await preview.locator('.embed-automatic').click();
  await card.locator('.page-title').waitFor();
  assert.equal(await setting(), null);
  assert.equal(await card.locator('iframe').count(), 0);
  await page.reload();
  await allow.waitFor();
  await allow.scrollIntoViewIfNeeded();
  assert.deepEqual(await page.evaluate(() => window.shortTest), { requests: [], checks: [], fetches: [] });

  // TikTokの転送が2回続いても、初回の同意だけで公式プレーヤーまで表示する。
  const clipCard = page.locator('.post-grid .bookmark-card:has(truefav-short-link[data-site=tiktok])');
  const clip = clipCard.locator('truefav-short-link[data-site=tiktok]');
  await clip.locator('.short-automatic').click();
  const hosts = ['vt.tiktok.com', 'vm.tiktok.com', 'www.tiktok.com', 'tiktok.com'].map(
    (host) => 'https://' + host + '/*',
  );
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await clip.locator('.embed-actions').scrollIntoViewIfNeeded();
    await clip.frameLocator('iframe').getByText('Loaded').waitFor();
    await clipCard.locator('.page-title', { hasText: 'Shared clip' }).waitFor();
    assert.equal(
      await clipCard.locator('.original-link').getAttribute('href'),
      'https://vt.tiktok.com/ZXyz1/',
    );
    assert.equal(await setting(), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('truefav.cardPreview.v1.tiktok')), null);
    assert.deepEqual(await page.evaluate(() => window.shortTest), {
      requests: reload ? [] : [{ ...permission, origins: hosts }],
      checks: hosts.slice(0, 2).map((origin) => ({ ...permission, origins: [origin] })),
      fetches: ['https://vt.tiktok.com/ZXyz1/', 'https://vm.tiktok.com/TR1/'],
    });
    assert.deepEqual(calls.splice(0), [
      'https://www.tiktok.com/player/v1/7180556415546731777?autoplay=0&description=1&music_info=1',
    ]);
  }
  await clip.locator('.embed-automatic').click();
  await clip.locator('.short-automatic').waitFor();
}

async function check(page, url) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);

  // 全て架空。埋め込み先の通信をここで置き換え、必要な場合にだけ呼ばれることを確認する。
  const extraCards = {
    TikTok: 'https://www.tiktok.com/@demo/video/7180556415546731700?x=secret',
    Instagram: 'https://www.instagram.com/p/ABC123/?q=secret',
    ShortX: 'https://t.co/AbC123?private=1',
    ShortTikTok: 'https://vt.tiktok.com/ZXyz1/',
    SavedX: 'https://x.com/example/status/112233',
    SavedVideo: 'https://youtu.be/another_012',
  };
  const urls = {
    X: 'https://x.com/example/status/123456?s=secret',
    YouTube: 'https://youtu.be/sample_0-12?si=secret',
    Threads: 'https://www.threads.com/@demo.name/post/Ab-CD_123',
    Reddit: 'https://www.reddit.com/r/test_demo/comments/abc123/',
    ニコニコ動画: 'https://www.nicovideo.jp/watch/sm123',
    Bluesky: 'https://bsky.app/profile/did:plc:abcdefghijklmnopqrstuvwx/post/3example',
    'misskey.io': 'https://misskey.io/notes/example123',
    'mastodon.social': 'https://mastodon.social/@alice/123456',
  };
  const calls = [];
  const thumbnails = {
    youtube: 'https://i.ytimg.com/vi/sample_0-12/hqdefault.jpg',
    niconico: 'https://nicovideo.cdn.nimg.jp/thumbnails/123/123.1.L',
  };
  let pendingPlayer;
  const xOrigins = [];
  const xHost = 'https://platform.twitter.com';
  const xData = 'https://cdn.syndication.twimg.com/fixture';
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security|sandbox|security policy/i.test(m.text()))
      errors.push(m.text().slice(0, 280));
  });
  await page.route(/^https?:\/\//, async (route) => {
    const address = route.request().url();
    if (address.startsWith(origin + '/')) return route.fallback();
    if (Object.values(thumbnails).includes(address))
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="green"/></svg>',
      });
    // Xの表示枠が自分の配信元から情報を読むまでを再現。実サーバーには接続しない。
    if (address === xData) {
      const sender = (await route.request().allHeaders()).origin;
      xOrigins.push(sender);
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': xHost },
        status: sender === xHost ? 200 : 403,
        body: 'Loaded',
      });
    }
    if (address.startsWith(xHost + '/embed/Tweet.html?')) {
      calls.push(address);
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><body><script>
          let isolated = false;
          try { void parent.document; } catch { isolated = true; }
          document.body.dataset.result = JSON.stringify([window.origin, isolated, !!window.chrome?.runtime?.id]);
          const request = new XMLHttpRequest();
          request.open('GET', '${xData}');
          document.body.style.margin = '0';
          window.reportHeight = (height) => {
            document.body.style.height = height + 'px';
            parent.postMessage({'twttr.embed':{method:'twttr.private.resize',params:[{height}]}}, '*');
          };
          request.onload = () => {
            document.body.textContent = request.responseText;
            window.reportHeight(812);
          };
          request.onerror = () => document.body.textContent = 'CORS failure';
          request.send();
        </script></body>`,
      });
    }
    if (route.request().resourceType() === 'script') {
      calls.push(address);
      return route.fulfill({
        contentType: 'text/javascript',
        body: `let blocked=false, opaque=false;
          try { void parent.document; } catch { blocked=true; }
          try { void localStorage.length; } catch { opaque=true; }
          document.body.dataset.result=JSON.stringify([
            blocked,opaque,typeof window.chrome?.runtime
          ]);`,
      });
    }
    if (route.request().resourceType() === 'document') {
      if (pendingPlayer) await pendingPlayer;
      calls.push(address);
      return route.fulfill({ body: '<!doctype html><p>Loaded</p>', contentType: 'text/html' });
    }
    return route.abort();
  });
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await page.evaluate(
    ({ data, fields }) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('posts', 'readwrite');
          for (const [i, [name, url]] of Object.entries(data).entries()) {
            const savedAt = new Date(1700000000000 + i).toISOString();
            tx.objectStore('posts').put({
              id: 'sample-' + i,
              kind: 'bookmark',
              url,
              title: new URL(url).hostname,
              text: '',
              ...fields[name],
              memo: 'private',
              tags: [],
              savedAt,
              updatedAt: savedAt,
            });
          }
          tx.oncomplete = () => {
            db.close();
            resolve(true);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    {
      data: { ...extraCards, ...urls },
      fields: {
        X: { text: urls.X },
        YouTube: { title: 'Saved video', pageImage: thumbnails.youtube },
        ニコニコ動画: { pageImage: thumbnails.niconico, nicoTags: ['旅行'] },
        TikTok: { title: 'Saved clip', text: extraCards.TikTok },
        ShortTikTok: { title: 'Shared clip' },
        Instagram: { instagram: { author: '@demo' }, postedAt: '2023-09-03T11:34:00.000Z' },
        SavedX: { text: 'Captured post' },
        SavedVideo: { title: 'Captured video', text: 'Captured description' },
      },
    },
  );
  await page.reload();
  const isExtension = url.startsWith('chrome-extension:');
  const list = page.locator('.post-grid .embed-open');
  await list.nth(7).waitFor();
  assert.equal(await list.count(), 8);
  const modal = page.locator('.embed-dialog[open]');
  const x = page.locator('.post-grid truefav-preview[data-site=x]');
  await x.locator('.embed-info').click();
  assert.equal(await modal.locator('a').count(), 3);
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
  assert.deepEqual(calls, []);
  assert.equal(await x.locator('.embed-notice').isVisible(), true);
  await x.locator('.embed-open').click();
  const xFrame = x.frameLocator('iframe');
  await xFrame.getByText('Loaded').waitFor();
  const xCard = page.locator('.post-grid .bookmark-card:has(truefav-preview[data-site=x])');
  assert(
    await xCard.evaluate((card) => {
      const style = getComputedStyle(card);
      return (
        style.borderTopWidth !== '0px' &&
        !style.borderTopColor.endsWith(', 0)') &&
        !style.backgroundColor.endsWith(', 0)')
      );
    }),
  );
  assert.equal(await xCard.locator('.embed-raw-url').count(), 2);
  await xCard.locator('.page-title').waitFor({ state: 'hidden' });
  assert.equal(await xCard.locator('.card-copy').isVisible(), false);
  assert.equal(await xCard.locator('.original-link').isVisible(), true);
  assert.equal(await xCard.getByText('private', { exact: true }).isVisible(), true);
  const box = x.locator('.embed-inline');
  await page.waitForFunction(
    () => document.querySelector('truefav-preview[data-site=x] iframe')?.clientHeight === 812,
  );
  assert.equal(await xFrame.locator('body').evaluate((n) => n.scrollHeight <= innerHeight), true);
  // 狭い一覧で投稿全体を収め、投稿側の高さ変更にも追従する。幅を戻しても再読み込みしない。
  await box.evaluate((node) => (node.style.width = '210px'));
  await x.locator('.embed-scaled').waitFor();
  const assertFit = async (height) => {
    const outer = await box.boundingBox();
    const inner = await x.locator('iframe').boundingBox();
    assert.equal(outer.width, 210);
    assert.ok(Math.abs(inner.width - outer.width) < 1);
    assert.ok(Math.abs(inner.height - outer.height) < 1);
    assert.ok(Math.abs(outer.height - height * 0.75) < 1);
    assert.equal(await xFrame.locator('body').evaluate(() => innerWidth), 280);
  };
  await assertFit(812);
  await xFrame.locator('body').evaluate(() => window.reportHeight(238));
  await page.waitForFunction(
    () => document.querySelector('truefav-preview[data-site=x] iframe')?.clientHeight === 238,
  );
  await assertFit(238);
  await box.evaluate((node) => node.style.removeProperty('width'));
  await x.locator('.embed-scaled').waitFor({ state: 'detached' });
  assert.equal(await box.evaluate((node) => node.clientHeight), 238);
  assert.equal(await modal.count(), 0);
  assert.deepEqual(xOrigins, [xHost]);
  assert.deepEqual(JSON.parse(await xFrame.locator('body').getAttribute('data-result')), [
    xHost,
    true,
    false,
  ]);
  const xUrl = xHost + '/embed/Tweet.html?dnt=true&id=123456&lang=ja';
  assert.deepEqual(calls.splice(0), [xUrl]);
  assert.equal(await x.locator('iframe').getAttribute('referrerpolicy'), 'no-referrer');
  await x.locator('.embed-hide').click();
  assert.equal(await x.locator('iframe').count(), 0);
  await xCard.locator('.page-title').waitFor();
  await xCard.locator('.card-copy').waitFor();
  // 自動表示を選んでも枠が画面外なら接続しない。
  const preview = x.locator('.embed-inline');
  await preview.evaluate((node) => (node.style.transform = 'translateY(500vh)'));
  await preview.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await x.locator('.embed-automatic').click();
  await preview.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  assert.equal(await x.locator('iframe').count(), 0);
  assert.deepEqual(calls, []);
  await preview.evaluate((node) => node.style.removeProperty('transform'));
  await preview.scrollIntoViewIfNeeded();
  await xFrame.getByText('Loaded').waitFor();
  assert.deepEqual(calls.splice(0), [xUrl]);
  assert.equal(await x.locator('.embed-notice').isVisible(), false);
  assert.ok(await x.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));

  // 再読み込み後も選択を保ち、詳細から解除したら後ろの一覧も同時に停止する。
  await page.reload();
  await x.scrollIntoViewIfNeeded();
  await xFrame.getByText('Loaded').waitFor();
  assert.deepEqual(calls.splice(0), [xUrl]);
  const detail = page.locator('dialog.card-detail[open]');
  await page.locator('.post-grid .bookmark-card:has(truefav-preview[data-site=x]) .card-detail-open').click();
  const detailX = detail.locator('truefav-preview[data-site=x]');
  await detailX.scrollIntoViewIfNeeded();
  await detailX.frameLocator('iframe').getByText('Loaded').waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('dialog.card-detail truefav-preview[data-site=x] iframe')?.clientHeight === 812,
  );
  await detailX.locator('.embed-inline').evaluate(async (node) => {
    node.style.width = '210px';
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  assert.equal((await detailX.locator('iframe').boundingBox()).height, 812);
  await detailX.locator('.embed-inline').evaluate((node) => node.style.removeProperty('width'));
  assert.deepEqual(calls.splice(0), [xUrl]);
  await detail.locator('.detail-title').waitFor({ state: 'hidden' });
  assert.equal(await detail.locator('.detail-original').isVisible(), false);
  assert.equal(await detail.locator('.detail-external').isVisible(), true);
  const disable = detailX.locator('.embed-automatic');
  // 長い投稿では下部の操作が画面外。スクロール後に描画が落ち着いてから押す。
  await disable.evaluate(async (button) => {
    button.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  if (page.viewportSize().width === phone.width) await disable.tap();
  else await disable.click();
  assert.equal(await page.locator('truefav-preview[data-site=x] iframe').count(), 0);
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'detached' });
  assert.equal(await x.locator('.embed-open').isVisible(), true);
  if (isExtension) {
    // 普段のブラウザに権限を付けず、初回拒否と次回の許可を再現する。
    await page.evaluate(() => {
      window.requests = [];
      chrome.permissions.request = async (permission) => window.requests.push(permission) > 1;
      const contains = chrome.permissions.contains.bind(chrome.permissions);
      chrome.permissions.contains = (permission, ...args) =>
        permission.origins?.length === 1 && permission.origins[0] === 'https://www.youtube.com/*'
          ? Promise.resolve(window.requests.length >= 2)
          : contains(permission, ...args);
    });
  }
  const widgetHosts = {
    Threads: 'www.threads.com',
    Reddit: 'embed.reddit.com',
    ニコニコ動画: 'embed.nicovideo.jp',
  };
  for (const name of Object.keys(urls)) {
    if (name === 'X') continue;
    await list.filter({ hasText: name }).click();
    if (name === 'YouTube' && isExtension) {
      await modal.locator('.embed-retry:enabled').waitFor();
      assert.equal(await modal.locator('iframe').count(), 0);
      assert.deepEqual(calls, []);
      await modal.locator('.embed-retry').click();
    }
    const frame = modal.frameLocator('iframe');
    if (name in widgetHosts) {
      const body = frame.locator('body[data-result]');
      await body.waitFor({ state: 'attached' });
      assert.deepEqual(JSON.parse(await body.getAttribute('data-result')), [true, true, 'undefined']);
      assert.equal(new URL(calls[0]).hostname, widgetHosts[name]);
    } else {
      await frame.getByText('Loaded').waitFor();
    }
    assert.equal(await modal.locator('input').count(), name in widgetHosts ? 0 : 1);
    if (name === 'YouTube') await modal.locator('input').check();
    assert.equal(calls.length, 1);
    assert.doesNotMatch(calls.pop(), /secret|private/);
    assert.doesNotMatch(await modal.locator('iframe').getAttribute('src'), /secret|private/);
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'detached' });
  }
  const youtube = page
    .locator('.post-grid .bookmark-card')
    .filter({ has: page.locator('.embed-open', { hasText: 'YouTube' }) });
  await youtube.locator('.card-detail-open').click();
  await detail.locator('.embed-revoke').scrollIntoViewIfNeeded();
  await detail.frameLocator('iframe').getByText('Loaded').waitFor();
  assert.equal(calls.length, 1);
  assert.equal(
    new URL(calls.pop()).host,
    url.startsWith(origin) ? 'www.youtube-nocookie.com' : 'www.youtube.com',
  );
  await detail.locator('.embed-revoke').click();
  assert.equal(await detail.locator('.embed-frame').count(), 0);
  await detail.locator('.embed-open').click();
  await modal.frameLocator('iframe').getByText('Loaded').waitFor();
  assert.equal(calls.length, 1);
  calls.pop();
  assert.equal(await modal.locator('input').isChecked(), false);
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
  assert.equal(await detail.count(), 1);
  if (isExtension) {
    const { id, requests, rule } = await page.evaluate(async () => ({
      id: chrome.runtime.id,
      requests: window.requests,
      rule: (await chrome.declarativeNetRequest.getSessionRules()).find((item) => item.id === 25501),
    }));
    assert.deepEqual(
      requests,
      Array(3).fill({
        origins: ['https://www.youtube.com/*'],
      }),
    );
    assert.deepEqual(rule.condition.initiatorDomains, [id]);
    assert.deepEqual(rule.condition.resourceTypes, ['sub_frame']);
    assert.deepEqual(rule.condition.requestDomains, ['www.youtube.com']);
    assert.equal(rule.action.requestHeaders[0].header, 'Referer');
    assert.equal(
      rule.action.requestHeaders[0].value,
      'https://truefav-likes-notes-and-bookmarks.' + id + '/',
    );
  }
  assert.deepEqual(calls, []);
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'detached' });
  const cards = page.locator('.post-grid .bookmark-card');
  for (const caption of ['Captured video', 'Captured post']) {
    const saved = cards.filter({ hasText: caption });
    await saved.waitFor();
    assert.equal(await saved.locator('.embed-open, .short-embed, iframe').count(), 0);
    await saved.locator('.card-detail-open').click();
    await detail.waitFor();
    assert.equal(await detail.locator('.embed-open, .short-embed, iframe').count(), 0);
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'detached' });
  }
  // 一覧の自動表示はサービスごとに独立。詳細限定の旧設定や他サービスの許可を流用しない。
  for (const service of [
    'tiktok',
    'instagram',
    'youtube',
    'bluesky',
    'misskey',
    'mastodon',
    'threads',
    'reddit',
    'niconico',
  ]) {
    const preview = page.locator('.post-grid truefav-preview[data-site=' + service + ']');
    const control = preview.locator('.embed-automatic');
    const thumbnail = cards
      .filter({ has: page.locator('truefav-preview[data-site=' + service + ']') })
      .locator('.video-thumbnail img');
    if (service in thumbnails) {
      await thumbnail.scrollIntoViewIfNeeded();
      await thumbnail.evaluate((image) => image.decode());
      assert.equal(await thumbnail.getAttribute('src'), thumbnails[service]);
    }
    let resume;
    if (service === 'youtube') pendingPlayer = new Promise((resolve) => (resume = resolve));
    await control.click();
    await preview.locator('.embed-inline').scrollIntoViewIfNeeded();
    if (resume) {
      // 再生枠が読み込まれる前に表紙を消さない。
      try {
        await preview.locator('iframe').waitFor({ state: 'attached' });
        assert.equal(await thumbnail.isVisible(), true);
      } finally {
        resume();
        pendingPlayer = undefined;
      }
    }
    await page.locator('.post-grid truefav-preview[data-site=' + service + '][data-loaded]').waitFor();
    if (service in thumbnails) {
      assert.equal(await thumbnail.count(), 1);
      assert.equal(await thumbnail.isVisible(), false, service);
    }
    assert.equal(await page.locator('.post-grid truefav-preview iframe').count(), 1, service);
    assert.equal(await preview.locator('.embed-open:visible,.player-open:visible').count(), 0);
    assert.equal(
      await preview
        .locator('iframe')
        .getAttribute('allow')
        .then((v) => v.includes("autoplay 'none'")),
      true,
    );
    assert.equal(await preview.evaluate((n) => n.scrollWidth <= n.clientWidth + 1), true, service);
    assert.equal(calls.length, 1, service);
    assert.doesNotMatch(calls.pop(), /secret|private/);
    // 保存したタイトルは通常URLでも短縮URLでも、プレーヤーと一緒に表示する。
    if (service === 'tiktok') {
      const card = cards.filter({ has: page.locator('truefav-preview[data-site=tiktok]') });
      await card.locator('.page-title', { hasText: 'Saved clip' }).waitFor();
      await preview.locator('iframe').evaluate((frame) => {
        window.listPlayer = frame.contentWindow;
      });
      await card.locator('.card-detail-open').click();
      const detailClip = detail.locator('truefav-preview[data-site=tiktok]');
      await detailClip.scrollIntoViewIfNeeded();
      await detailClip.frameLocator('iframe').getByText('Loaded').waitFor();
      await detail.locator('.detail-title', { hasText: 'Saved clip' }).waitFor();
      const samePlayer = (slot) =>
        slot.locator('iframe').evaluate((frame) => frame.contentWindow === window.listPlayer);
      assert.ok(await samePlayer(detailClip));
      await page.keyboard.press('Escape');
      await detail.waitFor({ state: 'detached' });
      assert.ok(await samePlayer(preview));
      assert.deepEqual(calls, []);
      await checkTikTokFailure(page, card, preview, extraCards.TikTok, calls);
      // 拡張は権限を模擬しているため、ページ再読み込みでの復元はWebで確認する。
      if (!isExtension) {
        await page.reload();
        await preview.scrollIntoViewIfNeeded();
        await preview.frameLocator('iframe').getByText('Loaded').waitFor();
        assert.equal(calls.length, 1);
        assert.match(calls.pop(), /player\/v1\/7180556415546731700\?autoplay=0/);
      }
    }
    if (service === 'youtube') {
      const player = preview.locator('iframe');
      const card = cards.filter({ has: page.locator('truefav-preview[data-site=youtube]') });
      const hasFrame = (node) => {
        const style = getComputedStyle(node);
        return (
          style.borderTopWidth !== '0px' &&
          !style.borderTopColor.endsWith(', 0)') &&
          !style.backgroundColor.endsWith(', 0)')
        );
      };
      assert(await card.evaluate(hasFrame));
      await player.evaluate((frame) => {
        window.savedPlayer = frame;
      });
      await page.locator('.layout-switch [data-layout=gallery]').evaluate((node) => node.click());
      await page.locator('.card-size [type=range]').evaluate((slider) => {
        slider.value = '140';
        slider.dispatchEvent(new Event('input'));
      });
      const rect = await player.boundingBox();
      assert(rect.width >= 200 && rect.height >= 200, JSON.stringify(rect));
      assert(await card.evaluate(hasFrame));
      await page.locator('.layout-switch [data-layout=cards]').evaluate((node) => node.click());
      assert(await player.evaluate((node) => node === window.savedPlayer));
      // 失敗通知でも解除時と同様に保存済み画像へ戻る。
      await preview.locator('iframe').dispatchEvent('error');
      await thumbnail.waitFor();
    }
    await control.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await control.click();
    assert.equal(await preview.locator('iframe').count(), 0, service);
    if (service in thumbnails) await thumbnail.waitFor();
  }
  if (isExtension)
    await page.evaluate(() => {
      chrome.permissions.request = async () => false;
    });
  else assert.equal(await page.locator('.post-grid .short-automatic').count(), 0);
  for (const [site, post, control] of [
    ['X', urls.X, 'truefav-preview[data-site=x] .embed-open'],
    ['TikTok', 'https://www.tiktok.com/@demo/video/7180556415546731777', '.tiktok-open'],
  ]) {
    const actions = page.locator('.post-grid .short-embed').filter({ hasText: site });
    await actions.locator(isExtension ? '.embed-resolve' : '.embed-specify').click();
    const input = actions.locator('input');
    await input.fill('https://unrelated.invalid/test');
    await input.press('Enter');
    assert.equal(await input.isVisible(), true);
    await input.fill(post);
    await input.press('Enter');
    await actions.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.post-grid ' + control).count(), 2);
  }
  if (isExtension) await checkAutomaticShortLinks(page, calls, extraCards.ShortX);
  assert.deepEqual(calls, []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    page.viewportSize().width,
    '10 embeds, link visibility, direct load, inline X, consent persistence and revocation, isolation, permissions',
  );
}
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const viewport of [desktop, phone]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport,
      colorScheme: viewport === phone ? 'dark' : 'light',
      hasTouch: viewport === phone,
      isMobile: viewport === phone,
      offline: true,
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(root, path) });
    });
    await check(page, origin);
    await page.close();
  }
} finally {
  await browser.close();
}

const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await extension.route(/^https?:/, (route) => route.abort());
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href);
} finally {
  await extension.close();
}
