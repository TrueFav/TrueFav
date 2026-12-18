// 通常Web版の画面から認証を開始し、別タブが担当になった間の復帰も試す。
// 配信するHTMLだけに試験用IDを入れる。外部ネットワーク、実アカウント、既存のプロファイルは使わない。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://truefav.test';
const redirect = origin + '/index.html';
const auth = 'https://accounts.google.com/o/oauth2/v2/auth';
const api = 'https://www.googleapis.com';
const scope = api + '/auth/drive.file';
const client = 'qa-drive.apps.googleusercontent.com';
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(
  /<meta name="truefav-google-client" content="[^"]*">/,
  '<meta name="truefav-google-client" content="' + client + '">',
);
assert.ok(html.includes(client));
const folders = [
  ['base', 'remotestorage', 'root'],
  ['library', 'truefav', 'base'],
  ['cards', 'posts', 'library'],
  ['articles', 'articles', 'library'],
].map(([id, title, parent]) => ({
  id,
  title,
  parent,
  mimeType: 'application/vnd.google-apps.folder',
  etag: '"folder"',
}));

const browser = await chromium.launch({
  headless: true,
  ...(process.env.TRUEFAV_CHROME
    ? { executablePath: process.env.TRUEFAV_CHROME }
    : { channel: process.platform === 'win32' ? 'chrome' : 'chromium' }),
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function scenario(mode) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 1366, height: 900 },
  });
  context.setDefaultTimeout(10000);
  const errors = [];
  let accounts = 0;
  let lists = 0;
  let failure = 0;
  const states = new Set();
  context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.name)));

  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === 'GET') {
      if (url.origin === origin) {
        if (path === '/index.html' || path === '/')
          return route.fulfill({ contentType: 'text/html', body: html });
        if (/^\/(manifest\.webmanifest|icons\/\d+\.png|assets\/[\w-]+\.(js|css))$/.test(path))
          return route.fulfill({ path: resolve(root, path.slice(1)) });
      }

      if (url.origin + path === auth)
        return route.fulfill({ contentType: 'text/html', body: '<title>Mock OAuth</title>' });
      const token = req.headers().authorization;
      if (url.origin === api && /^Bearer fixture-(same|other)$/.test(token)) {
        const headers = { 'Access-Control-Allow-Origin': origin };
        if (path === '/drive/v2/about') {
          accounts++;
          const permissionId = token.slice('Bearer fixture-'.length);
          return route.fulfill({
            headers,
            json: { user: { emailAddress: 'test@example.invalid', permissionId } },
          });
        }
        if (path === '/drive/v2/files' && token === 'Bearer fixture-same') {
          lists++;
          if (failure) return route.fulfill({ headers, status: failure, json: { error: { code: failure } } });
          const parent = /^'([\w-]+)' in parents/.exec(url.searchParams.get('q'))?.[1];
          if (parent)
            return route.fulfill({
              headers,
              json: { items: folders.filter((item) => item.parent === parent) },
            });
        }
      }
    }
    errors.push(req.method() + ' ' + url.origin + path);
    await route.abort();
  });
  const page = await context.newPage();
  const status = page.locator('dialog .connection-status');
  const pill = page.locator('.sync-pill');
  const submit = page.locator('#provider-panel button[type=submit]');
  const syncNow = page.getByRole('button', { name: '今すぐ同期', exact: true });
  const waitText = (node, hasText) => node.filter({ hasText }).waitFor();
  async function authorize(button, choose) {
    await Promise.all([page.waitForURL((url) => url.origin + url.pathname === auth), button.click()]);
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('client_id'), client);
    assert.equal(params.get('redirect_uri'), redirect);
    assert.equal(params.get('scope'), scope);
    assert.equal(params.get('response_type'), 'token');
    assert.equal(params.get('prompt'), choose ? 'select_account' : null);
    assert.equal(params.get('include_granted_scopes'), 'false');
    assert.equal(params.size, choose ? 7 : 6);
    const state = params.get('state');
    assert.ok(state && !states.has(state));
    states.add(state);
    return state;
  }

  async function finish(state, token = 'same', seconds = '3600') {
    const result = new URLSearchParams({
      state,
      scope,
      access_token: 'fixture-' + token,
      token_type: 'Bearer',
      expires_in: seconds,
    });
    await page.goto(redirect + '#' + result);
    await page.waitForFunction(
      (href) => location.href === href && !sessionStorage.getItem('truefav:web-authorization'),
      redirect,
    );
  }

  try {
    const start = Date.now();
    await page.clock.setFixedTime(new Date(start));
    await page.goto(origin + '/');
    await pill.click();
    await waitText(status, 'この端末だけに保存');
    await page.locator('#provider-tab-googledrive').click();
    const first = await authorize(submit, true);
    await finish(first, 'same', mode === 'short' ? '5' : '3600');
    if (mode === 'short') {
      await waitText(status, '認証を確認できませんでした');
      assert.equal(accounts + lists, 0);
      return;
    }
    await waitText(status, '保存先に接続しています');
    await waitText(status, '認証期限の目安');
    assert.equal(accounts, 1);
    assert.ok(lists > 0);
    const before = lists;
    if (mode === 'network' || mode === 'denied') failure = mode === 'network' ? 503 : 401;
    else await page.clock.setFixedTime(new Date(start + 3601000));
    await syncNow.click();
    await waitText(status, '接続または同期を確認');
    failure = 0;
    if (mode === 'network') {
      assert.ok(await syncNow.isEnabled());
      assert.equal(await submit.innerText(), 'Google Driveに接続');
    } else {
      if (mode === 'denied') await waitText(status, '認証期限の前に');
      else assert.equal(lists, before);
      assert.equal(await submit.innerText(), 'Google Driveに再接続');
      assert.ok(await syncNow.isHidden());
      await page.keyboard.press('Escape');
      await waitText(pill, 'Google Driveに再接続');
    }
    if (mode === 'draft') {
      await page.evaluate(() => {
        location.hash = new URLSearchParams({
          share: 'https://example.invalid/card',
          title: '試験',
        }).toString();
      });
      await page.locator('#bookmark-form textarea[name=memo]').fill('保存済み');
      await page.locator('#bookmark-form').evaluate((form) => form.requestSubmit());
      await page.locator('.post-card .memo-edit').click();
      const draft = page.locator('.memo-editor textarea');
      await draft.fill('書きかけ');
      // 一覧に見えていない下書きでも、再接続による画面移動を止める。
      const search = page.locator('input[type=search]').first();
      await search.fill('該当しない文字列');
      await page.locator('.search-empty').waitFor();
      assert.equal(await draft.count(), 0);
      await pill.click();
      await waitText(page.locator('.toast'), '編集中のメモを保存');
      await search.fill('');
      assert.equal(await draft.inputValue(), '書きかけ');
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-storage').click();
      await waitText(submit, 'Google Driveに再接続');
      await submit.click();
      await waitText(page.locator('dialog .toast'), '編集中のメモを保存');
      await page.keyboard.press('Escape');
      assert.equal(await draft.inputValue(), '書きかけ');
      assert.equal(states.size, 1);
      assert.equal(lists, before);
      return;
    }

    const next = await authorize(mode === 'network' ? submit : pill, mode === 'network');
    if (mode === 'other') {
      await finish(next, 'other');
      await waitText(status, '前回のアカウントを選んで');
      assert.equal(lists, before);
      await finish(await authorize(submit, true));
    } else if (mode === 'tabs' || mode === 'network') {
      // Googleから戻る前に別のタブが同期を引き継ぐ。戻ったタブはロックを取るまで照会しない。
      const owner = await context.newPage();
      await owner.goto(redirect);
      await waitText(
        owner.locator('.sync-pill'),
        mode === 'tabs' ? 'Google Driveに再接続' : 'Google Driveに接続済み',
      );
      await finish(next);
      await waitText(status, '再読み込みせず');
      const action = status.locator('strong.sync-tab-action');
      assert.match(await action.innerText(), /再読み込みせず、ほかのTrueFavタブをすべて閉じ/);
      assert.ok(await action.evaluate((element) => Number(getComputedStyle(element).fontWeight) >= 700));
      assert.equal(accounts, 1);
      if (mode === 'network') {
        await owner.locator('.sync-pill').click();
        await owner.getByRole('button', { name: '接続を解除', exact: true }).click();
        await waitText(owner.locator('.connection-status'), 'この端末だけに保存');
      }
      await owner.close();
      if (mode === 'network') {
        await waitText(status, '認証を確認できませんでした');
        assert.equal(accounts, 1);
        assert.doesNotMatch(await status.innerText(), /test@example.invalid/);
        return;
      }
    } else await finish(next);
    await waitText(status, '保存先に接続しています');
    assert.equal(accounts, mode === 'other' ? 3 : 2);
    assert.ok(lists > before);
    assert.ok(await submit.isHidden());
  } catch (error) {
    console.error(mode, {
      accounts,
      lists,
      errors,
      status: await status.innerText({ timeout: 500 }).catch(() => ''),
    });
    throw error;
  } finally {
    await context.close();
    assert.deepEqual(errors, []);
  }
}

try {
  for (const mode of ['short', 'tabs', 'other', 'denied', 'network', 'draft']) {
    await scenario(mode);
    console.log('OK Drive reconnect:', mode);
  }
} finally {
  await browser.close();
}
