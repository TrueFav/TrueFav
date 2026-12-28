// 公式サイトや実アカウントにはアクセスせず、ブラウザと検査用Workerをメモリ内で接続する。
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { app, digest, origin, random, setup } from './runtime.mjs';
const root = resolve(
  process.env.TRUEFAV_WEB_BUILD || fileURLToPath(new URL('../../web-dist', import.meta.url)),
);
const out = fileURLToPath(new URL('../../test-results/remote-mcp', import.meta.url));
mkdirSync(out, { recursive: true });
const { cloud, db, send, connect, authorize, call, close } = await setup();
const cloudFiles = () => [...cloud.files.values()].filter((f) => f.metadata['.tag'] === 'file');
const officialSite = 'https://truefav.github.io';
const officialServer = 'https://truefav-mcp.truefav.workers.dev';
const tag = '旅の相談';
const memo = '星空を撮影する旅の準備';
const dismissed = '星空の未承認依頼';
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TRUEFAV_CHROME,
    proxy: { server: 'http://127.0.0.1:1' },
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const context = await browser.newContext({
    locale: 'ja-JP',
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  context.on('page', (tab) => tab.on('pageerror', (e) => errors.push(e.message)));
  context.setDefaultTimeout(8000);
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === officialSite && url.pathname === '/')
      return route.fulfill({ path: resolve(root, 'index.html') });
    if ([app, officialSite].includes(url.origin) && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname))
      return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
    if (url.origin === origin && url.pathname.startsWith('/publisher/')) {
      const res = await send(url.pathname, {
        method: req.method(),
        headers: req.headers(),
        body: req.postData() ?? undefined,
      });
      if (!res.ok) errors.push(url.pathname + ' ' + res.status);
      return route.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      });
    }
    if (url.pathname.startsWith('/publisher/')) errors.push('Unexpected MCP server: ' + url.origin);
    return route.abort();
  });
  async function openLibrary(site = app) {
    const tab = await context.newPage();
    if (site === officialSite) {
      tab.on('request', (req) => {
        const { origin } = new URL(req.url());
        if (origin !== site) errors.push('Unexpected external request: ' + origin);
      });
    }
    await tab.goto(site === officialSite ? site + '/' : site + '/index.html');
    return tab;
  }
  async function openPanel(tab, goal) {
    if (!(await tab.locator('.settings-button').isVisible()))
      await tab.locator('.breadcrumbs button').first().click();
    await tab.locator('.settings-button').click();
    await tab.locator('#settings-tab-ai').click();
    const box = tab.locator('.mcp-remote');
    if (goal) await tab.locator('#ai-setup-' + goal).click();
    else await box.locator('summary').click();
    return { box, press: (name) => box.getByRole('button', { name, exact: true }).click() };
  }
  async function openLibraryWithNote() {
    const tab = await openLibrary();
    const cards = tab.locator('.post-grid .note-card');
    await cards.filter({ hasText: memo }).waitFor();
    const search = tab.getByRole('searchbox');
    await search.fill(dismissed);
    await tab.locator('.search-empty').waitFor();
    await search.fill('星空');
    await cards.filter({ hasText: memo }).waitFor();
    assert.equal(await cards.count(), 1);
    assert.deepEqual(await cards.locator('.tag-pill').allTextContents(), [tag]);
    return tab;
  }

  // 架空の接続を別の検査用Workerに閉じ込め、端末のクリップボードは使わない。
  async function checkPairingPage() {
    const fixture = await setup();
    try {
      for (const android of [false, true]) {
        const params = new URLSearchParams({ challenge: digest(random()), lang: 'ja' });
        if (android) params.set('returnTo', 'android');
        const start = await fixture.send('/connect/dropbox?' + params);
        const state = new URL(start.headers.get('Location')).searchParams.get('state');
        const headers = { Cookie: start.headers.get('Set-Cookie').split(';')[0] };
        const response = await fixture.send('/callback/dropbox?state=' + state + '&code=mock', { headers });
        assert.equal(response.status, 200);
        const tab = await context.newPage();
        const target = origin + '/callback/dropbox';
        const payload = { headers: Object.fromEntries(response.headers), body: await response.text() };
        await tab.route(target, (route) => route.fulfill(payload));
        await tab.addInitScript(() => {
          window.attempts = 0;
          Object.defineProperty(navigator, 'clipboard', {
            value: {
              async writeText(text) {
                window.attempts++;
                window.correct = text === document.querySelector('code').textContent;
                if (window.attempts === 1) throw new DOMException('Denied', 'NotAllowedError');
              },
            },
          });
        });
        await tab.setViewportSize({ width: 320, height: 760 });
        await tab.goto(target);
        const copy = tab.locator('#copy-code');
        const manual = tab.locator('#manual');
        const copied = tab.locator('#copied');
        const link = tab.locator('a.return');
        await copy.waitFor();
        assert.equal(await link.count(), Number(android));
        if (android)
          assert.equal(
            await link.getAttribute('href'),
            'intent://mcp/return#Intent;scheme=truefav;package=io.github.truefav.mobile;end',
          );
        for (const lang of ['en', 'ko', 'zh-CN', 'zh-TW', 'ja']) {
          await tab.locator('fieldset label[lang="' + lang + '"]').click();
          assert.equal(await copy.locator('span:visible').getAttribute('lang'), lang);
          if (android) assert.equal(await link.locator('span:visible').getAttribute('lang'), lang);
          assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        assert.equal(await tab.evaluate(() => window.attempts), 0);
        assert.ok(await manual.isHidden());
        assert.ok(await copied.isHidden());
        await copy.click();
        await manual.waitFor();
        assert.ok(await copied.isHidden());
        assert.ok((await manual.innerText()).includes('長押し'));
        assert.ok(await tab.locator('code').isVisible());
        await copy.click();
        await copied.waitFor();
        assert.ok(await manual.isHidden());
        assert.ok(await tab.evaluate(() => window.attempts === 2 && window.correct));
        assert.equal(tab.url(), target);
        await tab.screenshot({
          path: resolve(out, android ? 'pair-android-320.png' : 'pair-browser-320.png'),
          mask: [tab.locator('code')],
          fullPage: true,
        });
        await tab.close();
      }
    } finally {
      await fixture.close();
    }
  }
  await checkPairingPage();

  // 公式版もローカルの成果物で再現する。接続先の変更だけでは外部と通信しない。
  async function checkOfficialDefaults() {
    const tab = await openLibrary(officialSite);
    await tab.locator('.empty-state').waitFor();
    const { box, press } = await openPanel(tab, 'search');
    const server = box.locator('#remote-server');
    const code = box.locator('#remote-code');
    const next = box.locator('#remote-next');
    const scope = box.locator('#remote-tag');
    const days = box.locator('#remote-days');
    async function checkLinks(expected) {
      assert.equal(await server.inputValue(), expected);
      assert.equal(await code.inputValue(), '');
      assert.ok(await next.isDisabled());
      assert.equal(await scope.isVisible(), false);
      assert.equal(await days.isVisible(), false);
      assert.equal(await box.getByText('公式サーバーを使う').isVisible(), expected !== officialServer);
      for (const provider of ['google', 'dropbox']) {
        const href = await box.locator('#remote-' + provider).getAttribute('href');
        const link = new URL(href);
        assert.equal(link.origin + link.pathname, expected + '/connect/' + provider);
        assert.match(link.searchParams.get('challenge'), /^[\w-]{43}$/);
        assert.equal(link.searchParams.has('returnTo'), false);
      }
    }
    await checkLinks(officialServer);
    await code.fill('a'.repeat(42));
    assert.ok(await next.isDisabled());
    await code.fill('a'.repeat(43));
    assert.ok(await next.isEnabled());
    await server.fill(origin);
    await checkLinks(origin);
    await code.fill('b'.repeat(43));
    await press('公式サーバーを使う');
    await checkLinks(officialServer);
    // 形式だけ満たす架空のコードで2画面目へ進む。共有開始までは通信しない。
    await code.fill('c'.repeat(43));
    await next.click();
    await scope.waitFor();
    assert.equal(await code.isVisible(), false);
    assert.equal(await days.inputValue(), '7');
    assert.deepEqual(await days.locator('option').evaluateAll((items) => items.map((o) => o.value)), [
      '7',
      '30',
      '90',
    ]);
    assert.equal(await box.locator('input[type="checkbox"]:checked').count(), 0);
    assert.ok(await box.locator('#remote-tagged').isChecked());
    assert.equal(await box.locator('#remote-all').isChecked(), false);
    await box.locator('#remote-all').check();
    assert.ok(await box.locator('#remote-tag').isDisabled());
    assert.ok(await box.locator('#remote-all-hint').isVisible());
    await box.locator('#remote-tagged').check();
    assert.equal(await box.locator('#remote-tag').isDisabled(), false);
    await scope.fill('');
    assert.ok(await box.getByRole('button', { name: '共有を開始' }).isDisabled());
    assert.ok(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
    await press('戻る');
    await code.waitFor();
    await server.fill(origin);
    await checkLinks(origin);
    await tab.close();
  }
  await checkOfficialDefaults();
  const page = await openLibrary();
  await page.locator('.empty-state').waitFor();
  const { box, press } = await openPanel(page, 'note');
  assert.equal(await box.locator('#remote-server').inputValue(), '');
  assert.equal(await box.locator('#remote-google, #remote-dropbox').count(), 0);
  assert.equal(await box.getByText('公式サーバーを使う').count(), 0);
  await box.locator('#remote-server').fill(origin);
  const link = await box.locator('#remote-dropbox').getAttribute('href');
  assert.ok(link.startsWith(origin + '/connect/dropbox?challenge='));
  await box.locator('#remote-code').fill(await connect(new URL(link).searchParams.get('challenge')));
  await box.locator('#remote-next').click();
  await box.locator('#remote-tag').waitFor();
  // メモ保存を目的に選んでも、書き込み許可やメモの共有は利用者が明示的に選ぶ。
  assert.equal(await box.locator('input[type="checkbox"]:checked').count(), 0);
  assert.ok(await box.locator('#remote-tagged').isChecked());
  assert.equal(await box.locator('#remote-allow-replace').isDisabled(), true);
  assert.equal(await box.locator('#remote-days').inputValue(), '7');
  await box.locator('#remote-days').selectOption('30');
  await box.getByText(/最終更新から30日間/).waitFor();
  await box.locator('#remote-tag').fill(tag);
  await box.locator('#remote-memos').check();
  await box.locator('#remote-allow-note').check();
  await box.locator('#remote-allow-replace').check();
  assert.equal(await box.locator('[id^="remote-setup-auto-"]').count(), 0);
  assert.ok(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  await page.screenshot({ path: resolve(out, 'settings-390.png') });
  let consent;
  page.once('dialog', (dialog) => {
    consent = dialog.message();
    return dialog.accept();
  });
  await press('共有を開始');
  await page.locator('.mcp-cloud-stats').waitFor();
  assert.match(consent, /メモを追加/);
  assert.match(consent, /置き換え/);
  assert.equal(await box.locator('#remote-save-auto').count(), 0);
  await page.locator('.ai-setup:not([open])').waitFor();
  // モックのDropboxを使った検査用WorkerのD1まで、画面で選んだ期間が届いたことを確認する。
  assert.equal((await db.prepare('SELECT share_days FROM connections').first()).share_days, 30);
  await box.getByText(/最終更新から30日間/).waitFor();
  assert.equal(await box.locator('#remote-invite').count(), 0);
  await press('AI接続コードを発行');
  // 実際の同意画面を経由し、Cookie、フォーム、リダイレクトの組み合わせも確認する。
  const token = await authorize(
    await box.locator('#remote-invite').inputValue(),
    true,
    async (url, secret, write) => {
      const popup = await page.context().newPage();
      const problems = [];
      popup.on('console', (m) => {
        if (m.type() === 'error') problems.push(m.text().split('?')[0].slice(0, 100));
      });
      popup.on('requestfailed', (req) => problems.push(req.failure().errorText));
      popup.setDefaultTimeout(6000);
      await popup.route('**/*', async (route) => {
        const req = route.request(),
          target = new URL(req.url());
        if (target.origin === 'https://ai.example')
          return route.fulfill({ body: 'Callback OK', contentType: 'text/plain' });
        if (target.origin !== origin || target.pathname !== '/authorize') return route.abort();
        const headers = await req.allHeaders();
        if (req.method() === 'POST')
          problems.push(
            'same-origin=' + String(headers.origin === origin) + ' cookie=' + String(!!headers.cookie),
          );
        const response = await send(target.pathname + target.search, {
          method: req.method(),
          headers,
          body: req.postData() ?? undefined,
        });
        problems.push(req.method() + ' ' + response.status);
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      });
      await popup.goto(url);
      await popup.locator('input[name=invite]').fill(secret);
      if (write) await popup.locator('input[name=write]').check();
      // 言語切替で同意フローを再開したり、入力済みのコードや権限の選択を失ったりしないこと。
      assert.equal(await popup.locator('html').getAttribute('lang'), 'ja');
      const grantHandle = await popup.locator('[name="handle"]').inputValue();
      await popup.setViewportSize({ width: 320, height: 760 });
      for (const [lang, button] of [
        ['en', 'Allow connection'],
        ['ko', '연결 허용'],
        ['zh-CN', '允许连接'],
        ['zh-TW', '允許連線'],
        ['ja', '接続を許可'],
      ]) {
        await popup.locator('fieldset label[lang="' + lang + '"]').click();
        await popup.getByRole('button', { name: button, exact: true }).waitFor();
        assert.equal(await popup.locator('h1 span:visible').count(), 1);
        assert.equal(await popup.locator('h1 span:visible').getAttribute('lang'), lang);
        assert.equal(
          await popup.evaluate(() => new FormData(document.querySelector('form')).get('lang')),
          lang,
        );
        assert.ok(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok((await popup.locator('[name="handle"]').inputValue()) === grantHandle);
        assert.ok((await popup.locator('input[name=invite]').inputValue()) === secret);
        assert.equal(await popup.locator('input[name=write]').isChecked(), write);
        await popup.screenshot({ path: resolve(out, 'consent-' + lang + '-320.png'), fullPage: true });
      }
      assert.deepEqual(problems, ['GET 200']);
      await popup.setViewportSize({ width: 390, height: 844 });
      await popup.screenshot({ path: resolve(out, 'consent-390.png') });
      // オフラインでは、302の転送先をPlaywrightが処理する前にブラウザが読み込みを止めることがある。
      // 実際に転送されたナビゲーションを受け取り、模擬AI側の認証処理にそのURLを渡す。
      const [request] = await Promise.all([
        popup.waitForRequest((req) => {
          const url = new URL(req.url());
          return (
            req.isNavigationRequest() &&
            url.origin === 'https://ai.example' &&
            url.pathname === '/oauth/return'
          );
        }),
        popup.getByRole('button', { name: '接続を許可' }).click(),
      ]).catch(() => {
        throw new Error('OAuth browser callback failed ' + problems.join(', '));
      });
      assert.equal(request.method(), 'GET');
      const consent = request.redirectedFrom();
      assert.equal(consent?.method(), 'POST');
      assert.equal((await consent.response())?.status(), 302);
      const callback = new URL(request.url());
      await popup.close();
      return callback;
    },
  );
  const tool = async (name, args = {}) => {
    const response = await call(token, 'tools/call', { name, arguments: args });
    assert.equal(response.status, 200);
    const result = (await response.json()).result;
    assert.equal(result.isError, false);
    return result.structuredContent;
  };
  const query = () => tool('search_bookmarks', { query: '星空' });
  assert.equal((await query()).total, 0);
  // 設定画面を開いている間は自動反映が止まる。タグなしのメモを手動で共有対象に加える。
  const statusOf = ({ requestId }) => tool('get_change_status', { requestId });
  const initial = await tool('create_note', { memo });
  assert.equal(initial.status, 'queued');
  assert.deepEqual(await statusOf(initial), initial);
  assert.equal(cloudFiles().length, 2);
  await press('変更を確認');
  await box.locator('.inbox-card').getByText(memo).waitFor();
  const addTag = box.locator('.inbox-card .inbox-add-share-tag');
  const preview = box.locator('.inbox-card .inbox-sharing [role=status]');
  assert.equal(await addTag.isChecked(), false);
  assert.match(await preview.textContent(), /検索対象外/);
  await addTag.check();
  assert.match(await preview.textContent(), /検索対象になります/);
  assert.equal(await page.locator('.post-grid .note-card').count(), 0);
  assert.equal((await query()).total, 0);
  await page.setViewportSize({ width: 1180, height: 860 });
  await box.locator('.inbox-card').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, 'review.png'), mask: [page.locator('#remote-invite')] });
  await press('反映する');
  await box.getByText('確認が必要な変更 0件').waitFor();
  const updated = await queryUntilReady();
  assert.equal((await statusOf(initial)).status, 'applied');
  assert.equal(updated.items[0].kind, 'note');
  assert.equal(updated.items[0].url, undefined);
  assert.equal(updated.items[0].excerpt, memo);
  assert.deepEqual(updated.items[0].tags, [tag]);
  assert.equal(cloudFiles().length, 1);
  const skipped = await tool('create_note', { memo: dismissed });
  await press('変更を確認');
  assert.equal(await addTag.isChecked(), false);
  await press('見送る');
  await box.getByText('確認が必要な変更 0件').waitFor();
  assert.equal((await statusOf(skipped)).status, 'dismissed');

  // 1件だけの選択と表示分の全選択を区別する。選択後に届いた依頼は承認しない。
  await page.setViewportSize({ width: 390, height: 844 });
  const equipment = ['- [ ] 撮影機材の三脚', '撮影機材のレンズ', '撮影機材の予備電池'];
  const late = '撮影機材の新着依頼';
  const enqueue = async (memo) => {
    assert.equal((await tool('create_note', { memo, tags: [tag] })).status, 'queued');
  };
  for (const entry of equipment) await enqueue(entry);
  await press('変更を確認');
  await box.getByText('確認が必要な変更 3件').waitFor();
  const requests = box.locator('.inbox-card');
  const select = (item) => requests.filter({ hasText: item }).locator('input.inbox-select');
  const all = box.locator('.inbox-batch input.inbox-select-all');
  const batch = box.locator('.inbox-batch button.inbox-apply-selected');
  const approve = async (count, pending) => {
    const messages = [];
    const accept = (dialog) => {
      messages.push(dialog.message());
      return dialog.accept();
    };
    page.on('dialog', accept);
    try {
      await batch.click();
      await box.getByText('確認が必要な変更 ' + pending + '件').waitFor();
      await box.locator(':scope > .inbox-body:not([inert])').waitFor();
    } finally {
      page.off('dialog', accept);
    }
    assert.equal(messages.length, 1);
    assert.ok(messages[0].includes(count + '件'));
    await box.getByText('AIの変更を' + count + '件反映しました。').waitFor();
    assert.equal(await requests.count(), pending);
    assert.equal(await requests.locator('.inbox-select:checked').count(), 0);
    assert.equal(cloudFiles().length, 1 + pending);
  };
  assert.ok(await batch.isDisabled());
  await select(equipment[1]).check();
  assert.ok(await all.evaluate((el) => el.indeterminate));
  assert.equal(await batch.textContent(), '選択した変更を反映（1件）');
  assert.ok(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  await page.screenshot({ path: resolve(out, 'batch-390.png'), mask: [page.locator('#remote-invite')] });
  await approve(1, 2);
  const one = await queryUntilReady('撮影機材', 1);
  assert.equal(one.items[0].excerpt, equipment[1]);
  assert.ok(await batch.isDisabled());
  await all.check();
  assert.ok(await select(equipment[0]).isChecked());
  assert.ok(await select(equipment[2]).isChecked());
  await enqueue(late);
  assert.equal(await requests.count(), 2);
  await approve(2, 1);
  await requests.getByText(late).waitFor();
  const approved = await queryUntilReady('撮影機材', 3);
  assert.deepEqual(approved.items.map((item) => item.excerpt).sort(), [...equipment].sort());
  assert.equal(await page.locator('.post-grid .note-card').filter({ hasText: late }).count(), 0);
  await press('見送る');
  await box.getByText('確認が必要な変更 0件').waitFor();
  assert.equal(cloudFiles().length, 1);
  await page.close();
  // 一覧を開いていない間も、承認済みのメモだけを検索できる。
  assert.deepEqual(await query(), updated);
  assert.deepEqual(await tool('search_bookmarks', { query: '撮影機材' }), approved);

  // 新しいタブで保存済みのメモと共有設定を復元して再送する。
  const reopened = await openLibraryWithNote();
  const remote = await openPanel(reopened);
  await remote.box.getByText(origin + '/mcp', { exact: true }).waitFor();
  await remote.box.getByText('#' + tag, { exact: true }).waitFor();
  await remote.box.getByText(/最終更新から30日間/).waitFor();
  assert.deepEqual(
    cloudFiles().map((f) => f.metadata.name),
    ['snapshot.json'],
  );
  const revision = cloudFiles()[0].metadata.rev;
  const [publish] = await Promise.all([
    reopened.waitForResponse(
      (res) => res.url() === origin + '/publisher/publish' && res.request().method() === 'POST',
    ),
    remote.press('今すぐ更新'),
  ]);
  assert.equal(publish.status(), 200);
  assert.equal((await db.prepare('SELECT share_days FROM connections').first()).share_days, 30);
  assert.notEqual(cloudFiles()[0].metadata.rev, revision);
  assert.deepEqual(await query(), updated);

  // 同じ書き込み権限でも、取得時の版を添えた置き換えだけが次回の起動で反映される。
  await reopened.close();
  const [task, changeTarget, manualTarget] = equipment.map(
    (memo) => approved.items.find((item) => item.excerpt === memo).id,
  );
  const id = changeTarget;
  const { readVersion } = await tool('get_bookmark', { id });
  assert.ok(readVersion);
  const taskInfo = await tool('get_bookmark', { id: task });
  assert.deepEqual(taskInfo.checklistLines, [{ line: 1, checked: false }]);
  const complete = await tool('set_checklist_item', {
    id: task,
    lines: [1],
    checked: true,
    readVersion: taskInfo.readVersion,
  });
  assert.equal(complete.status, 'queued');
  const replacement = '撮影機材の変更を確認済み';
  const change = await tool('replace_memo', { id, memo: replacement, readVersion });
  const rejected = await (
    await call(token, 'tools/call', {
      name: 'replace_memo',
      arguments: { id: manualTarget, memo: '版のない変更' },
    })
  ).json();
  assert.equal(change.status, 'queued');
  assert.equal(rejected.result.isError, true);
  assert.match(rejected.result.content[0].text, /readVersion/);
  const applied = await openLibrary();
  await applied.locator('.post-grid .note-card').filter({ hasText: replacement }).waitFor();
  await queryUntilReady('撮影機材の変更を確認済み', 1);
  assert.equal((await statusOf(change)).status, 'applied');
  assert.equal((await statusOf(complete)).status, 'applied');
  assert.equal((await tool('get_bookmark', { id: task })).memo, '- [x] 撮影機材の三脚');
  assert.equal((await tool('search_bookmarks', { query: '版のない変更' })).total, 0);
  const connected = await openPanel(applied);
  assert.equal(await connected.box.locator('.inbox-card').count(), 0);

  // 個別解除は確認を取り消せる。実行しても共有ファイルと端末のメモは残る。
  const grants = connected.box.locator('.mcp-grants');
  await grants.locator('summary').click();
  await grants.getByText('一覧を取得', { exact: true }).click();
  const revoke = grants.getByRole('button', { name: /このAIだけ解除/ });
  await revoke.waitFor();
  applied.once('dialog', (d) => d.dismiss());
  await revoke.click();
  assert.equal((await call(token, 'ping')).status, 200);
  applied.once('dialog', (d) => d.accept());
  await revoke.click();
  await grants.getByText(/このAIの許可を取り消しました/).waitFor();
  assert.equal((await call(token, 'ping')).status, 401);
  assert.ok(cloudFiles().length > 0);

  // 共有全体を解除してはじめて検索用データも削除する。
  applied.once('dialog', (d) => d.accept());
  await connected.press('接続を解除');
  await connected.box.getByText('接続を解除しました', { exact: true }).waitFor();
  assert.equal(cloudFiles().length, 0);
  assert.equal((await call(token, 'ping')).status, 401);
  const denied = await call(token, 'tools/call', {
    name: 'search_bookmarks',
    arguments: { query: '星空' },
  });
  assert.equal(denied.status, 401);
  await applied.close();
  const local = await openPanel(await openLibraryWithNote());
  await local.box.locator('#remote-server').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: offline browser → simulated cloud → MCP single and batch approval, late arrival, auto-refresh, change status, checklists, versioned replacement, dismissal, reopen, reshare, disconnect and local retention',
  );
  async function queryUntilReady(query = '星空', total = 1) {
    for (let n = 0; n < 24; n++) {
      const response = await call(token, 'tools/call', {
        name: 'search_bookmarks',
        arguments: { query },
      });
      if (response.ok) {
        const result = (await response.json()).result.structuredContent;
        if (result.total === total) return result;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error('Search results did not refresh. ' + errors.join(', '));
  }
} finally {
  await browser?.close();
  await close();
}
