// 実アカウントを使わず、公開予定のサブディレクトリと同じ構造で操作する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { buildPages } from './build-pages.mjs';

const origin = 'https://pages.invalid';
const base = origin + '/TrueFav/';
const client = '1234-fixture.apps.googleusercontent.com';
const google = 'https://accounts.google.com/gsi/client';
const endpoint = 'https://www.googleapis.com/drive/v3/files';
const metadata = 'https://www.googleapis.com/drive/v2/files/mock-card';
const upload = 'https://www.googleapis.com/upload/drive/v2/files/mock-card?uploadType=media&fields=id';
const link = 'https://drive.google.com/file/d/mock-original/view';
const id = 'web-' + createHash('sha256').update(link).digest('hex');
const common = { ownedByMe: true, shared: false, trashed: false };
const folder = { ...common, mimeType: 'application/vnd.google-apps.folder' };
const qa = { ...folder, appProperties: { truefavQA: 'abc12' } };
const errors = [];

// カードの版と本文は、スマホの画面と PC からの変更で共有する。
function mockDrive() {
  const savedAt = '2024-01-01T00:00:00.000Z';
  return {
    card: {
      kind: 'bookmark',
      url: link,
      id,
      tags: ['drive.google.com'],
      text: '',
      title: '資料.txt',
      memo: '新着のメモ',
      savedAt,
      updatedAt: savedAt,
    },
    present: false,
    version: 1,
    writes: 0,
    shared: false,
  };
}

async function driveResponse(route, mode, drive) {
  const req = route.request();
  const url = req.url();
  const dest = new URL(url);
  const headers = { 'Access-Control-Allow-Origin': origin };
  const json = (data) => route.fulfill({ headers, json: data });
  function disconnect() {
    drive.disconnectedUrl = url;
    return route.abort('internetdisconnected');
  }

  const { card, version } = drive;
  const raw = JSON.stringify(card);
  const size = String(Buffer.byteLength(raw));
  const name = id + '.json';
  const etag = '"revision-' + version + '"';

  // 明示した保存と取り消しに限り、既存の 1 件に対する条件付き PUT を受け取る。
  if (url === upload) {
    assert.equal(mode, 'edit');
    assert.ok(drive.present && !drive.shared);
    assert.equal(req.method(), 'PUT');
    assert.equal(req.headers()['if-match'], etag);
    const next = req.postDataJSON();
    assert.deepEqual(next, { ...card, memo: next.memo, updatedAt: next.updatedAt });
    assert.ok(Date.parse(next.updatedAt) > Date.parse(card.updatedAt));
    assert.notEqual(next.memo, card.memo);
    drive.writes++;

    // 同時保存では双方の PUT が到着するまで確定しない。後の要求は確定後の版と比較する。
    const race = drive.race;
    if (race) {
      if (drive.writes === 2) race.bothReady.resolve();
      const first = req.frame().page() === race.first;
      await (first ? race.bothReady : race.committed).promise;
      if (version !== drive.version) return route.fulfill({ status: 412, headers, body: '' });
    }
    drive.card = next;
    drive.version++;
    race?.committed.resolve();
    // Drive では更新済みだが、スマホには PUT の応答が届かない。
    if (drive.cut === 'after') return disconnect();
    if (drive.delayReply) await drive.delayReply;
    return json({ id: 'mock-card' });
  }

  assert.equal(req.method(), 'GET');
  if (dest.origin + dest.pathname === metadata) {
    assert.equal(mode, 'edit');
    const fields = dest.searchParams.get('fields').split(',');
    for (const field of ['fileSize', 'etag', 'version']) assert.ok(fields.includes(field));
    // 更新に必要な ETag を受け取る直前に圏外になる。この場合は PUT 自体が届かない。
    if (drive.cut === 'before') return disconnect();
    return json({
      id: 'mock-card',
      title: name,
      mimeType: 'application/json',
      fileSize: size,
      parents: [{ id: 'posts' }],
      labels: { trashed: false },
      etag,
      version: String(version),
    });
  }
  if (url === endpoint + '/mock-card?alt=media') {
    if (drive.cut === 'reload') return disconnect();
    return route.fulfill({ headers, contentType: 'application/json', body: raw });
  }

  assert.equal(dest.origin + dest.pathname, endpoint);
  const parent = dest.searchParams.get('q').match(/'([\w-]+)' in parents/)[1];
  const items = {
    root: { ...folder, id: 'base', name: 'remotestorage' },
    base: { ...qa, id: 'trial', name: 'truefavqaabc12', shared: drive.shared },
    trial: { ...qa, id: 'posts', name: 'posts' },
    posts: {
      ...common,
      id: 'mock-card',
      name,
      mimeType: 'application/json',
      size,
      version: String(version),
      sha256Checksum: createHash('sha256').update(raw).digest('hex'),
    },
  };
  assert.ok(Object.hasOwn(items, parent));
  if (parent === 'posts') {
    const fields = dest.searchParams.get('fields');
    assert.equal(fields.includes('version') && fields.includes('sha256Checksum'), mode === 'edit');
    if (!drive.present) return json({ files: [] });
  }
  return json({ files: [{ ...items[parent], parents: [parent] }] });
}

// 許可される前の接続や、余分な権限を要求する実装を検出する。
const auth = `
window.google = { accounts: { oauth2: { initTokenClient(config) {
  if (config.client_id !== '${client}' || config.include_granted_scopes !== false ||
      config.scope !== 'https://www.googleapis.com/auth/drive.file') throw Error('設定が一致しません');
  return { requestAccessToken() {
    const reply = () => config.callback({
      scope: window.mockScope ?? config.scope, token_type: 'Bearer', access_token: 'fixture', expires_in: 3600,
    });
    if (window.delayConsent) window.respondLater = reply;
    else reply();
  }};
}}}};
`;

const browser = await chromium.launch({
  headless: true,
  ...(process.env.TRUEFAV_CHROME
    ? { executablePath: process.env.TRUEFAV_CHROME }
    : { channel: process.platform === 'win32' ? 'chrome' : 'chromium' }),
  proxy: { server: 'http://127.0.0.1:1' },
  args: [
    '--lang=ja',
    '--disable-quic',
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND',
  ],
});
const root = await mkdtemp(join(tmpdir(), 'truefav-pages-browser-'));

async function screenshot(page, name) {
  const out = process.env.TRUEFAV_PAGES_SCREENSHOTS;
  if (out) await page.screenshot({ path: join(out, name + '.png'), fullPage: true });
}

async function checkDraftAfterConflict({ page, press }, draft, current) {
  assert.ok(await page.isDisabled('#save-memo'));
  assert.equal(await page.inputValue('#memo-draft'), draft);
  await press('#reload-memo');
  await page.locator('#memo-help').filter({ hasText: '最新のメモと下書き' }).waitFor();
  assert.equal(await page.textContent('#memo'), current);
  assert.equal(await page.inputValue('#memo-draft'), draft);
  assert.ok(await page.isDisabled('#save-memo'));
}

async function checkEditing(phone, drive) {
  const { page } = phone;
  const draft = page.locator('#memo-draft');
  const save = page.locator('#save-memo');
  const original = drive.card.memo;
  const edited = 'スマホからの追記\n次の行も残す';

  await page.locator('#edit-memo').tap();
  assert.equal(await draft.inputValue(), original);
  assert.ok(await save.isDisabled());
  await page.setViewportSize({ width: 320, height: 640 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 390, height: 844 });
  await draft.fill('あ'.repeat(1025));
  assert.ok(await save.isDisabled());
  await draft.fill('保存しない下書き');
  await page.locator('#cancel-memo').tap();
  assert.equal(await draft.inputValue(), '');
  assert.equal(await page.textContent('#memo'), original);
  assert.equal(drive.writes, 0);

  await page.locator('#edit-memo').tap();
  assert.doesNotMatch(await page.textContent('#status'), /キャンセル/);
  await draft.fill(edited);
  await screenshot(page, 'edit-draft');
  await save.tap();
  await page.locator('#status').filter({ hasText: 'メモを保存しました' }).waitFor();
  assert.equal(drive.card.memo, edited);
  assert.equal(await page.textContent('#memo'), edited);
  assert.equal(drive.writes, 1);

  await page.locator('#undo-memo').tap();
  await page.locator('#status').filter({ hasText: '前のメモに戻しました' }).waitFor();
  assert.equal(drive.card.memo, original);
  assert.equal(drive.writes, 2);

  // 入力中の PC 側の変更を検出したら、下書きを保ったまま保存を止める。
  await page.locator('#edit-memo').tap();
  await draft.fill(edited);
  drive.card.memo = 'PC からの追記';
  drive.version++;
  await page.clock.fastForward(31000);
  await page.locator('#reload-memo').waitFor();
  await screenshot(page, 'edit-conflict');
  await checkDraftAfterConflict(phone, edited, drive.card.memo);
  await draft.fill(drive.card.memo + '\n' + edited);
  assert.ok(await save.isEnabled());
  assert.equal(drive.writes, 2);
}

async function openPage(site, mode, drive, mobile = true) {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'ja-JP',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e));
  page.on('console', (m) => {
    if (m.location().url === upload && m.text().includes('412')) return;
    if (m.location().url === drive.disconnectedUrl && m.text().includes('ERR_INTERNET_DISCONNECTED')) return;
    if (m.type() === 'error') errors.push(m.text());
  });
  const calls = { requests: 0, signIns: 0 };

  async function respond(route) {
    const req = route.request();
    const url = req.url();
    if (url.startsWith(base)) {
      assert.equal(req.method(), 'GET');
      const name = url.slice(base.length) || 'index.html';
      assert.match(name, /^[\w-]+\.(js|css|svg|html)$/);
      return route.fulfill({ path: join(site, name) });
    }

    assert.notEqual(mode, 'demo');
    if (url === google) {
      assert.equal(req.method(), 'GET');
      calls.signIns++;
      return route.fulfill({ contentType: 'text/javascript', body: auth });
    }

    assert.equal(req.headers().authorization, 'Bearer fixture');
    assert.equal(req.headers().referer, undefined);
    calls.requests++;
    return driveResponse(route, mode, drive);
  }
  await context.route(/^https?:/, (route) =>
    respond(route).catch((error) => {
      errors.push(error);
      return route.abort();
    }),
  );

  await page.clock.install();
  await page.goto(base);
  await page.locator(mode === 'demo' ? '#simulate' : '#connect').waitFor();
  assert.equal(await page.locator('#edit-memo').isVisible(), false);
  assert.equal(calls.signIns + calls.requests, 0);

  function press(selector) {
    const button = page.locator(selector);
    return mobile ? button.tap() : button.click();
  }
  async function connect() {
    await page.locator('#code').fill('ABC12');
    if (!calls.signIns) await press('#connect');
    await page.getByText('Google Drive に接続する', { exact: true }).waitFor();
    await press('#connect');
  }
  return { context, page, calls, press, connect };
}

// PC とスマホは別々のブラウザー環境で同じ編集ページを開き、模擬 Drive だけを共有する。
async function checkConcurrentSave(site, firstDevice) {
  const drive = mockDrive();
  drive.present = true;

  async function prepare(device) {
    const editor = await openPage(site, 'edit', drive, device === 'スマホ');
    await editor.connect();
    await editor.press('#edit-memo');
    assert.equal(await editor.page.inputValue('#memo-draft'), drive.card.memo);
    const memo = device + ' からの追記';
    await editor.page.fill('#memo-draft', memo);
    return { ...editor, memo };
  }

  const [pc, phone] = await Promise.all([prepare('PC'), prepare('スマホ')]);
  const [first, second] = firstDevice === 'PC' ? [pc, phone] : [phone, pc];
  drive.race = { first: first.page, bothReady: Promise.withResolvers(), committed: Promise.withResolvers() };
  const [saved, blocked] = await Promise.all([
    first.page.waitForResponse(upload),
    second.page.waitForResponse(upload),
    pc.press('#save-memo'),
    phone.press('#save-memo'),
  ]);
  assert.deepEqual([saved.status(), blocked.status()], [200, 412]);
  await first.page.locator('#status').filter({ hasText: 'メモを保存しました' }).waitFor();
  assert.equal(await first.page.textContent('#memo'), first.memo);

  // 競合した端末は定期確認の時刻を過ぎても再送せず、再取得後も下書きを残す。
  await second.page.locator('#status').filter({ hasText: '別の端末で更新されました' }).waitFor();
  const count = second.calls.requests;
  await second.page.clock.fastForward(61000);
  assert.equal(second.calls.requests, count);
  await checkDraftAfterConflict(second, second.memo, first.memo);
  assert.equal(drive.card.memo, first.memo);
  assert.equal(drive.version, 2);
  assert.equal(drive.writes, 2);
  await Promise.all([pc.context.close(), phone.context.close()]);
}

// 切断中は端末からは成否が分からない。再取得だけで書き込みが増えないことも確かめる。
async function checkInterruptedSave(site) {
  const drive = mockDrive();
  drive.present = true;
  const original = drive.card.memo;
  const phone = await openPage(site, 'edit', drive);
  const { context, page, calls, press } = phone;
  await phone.connect();
  const draft = page.locator('#memo-draft');
  const reload = page.locator('#reload-memo');
  const edited = '移動中の下書き\n二行目も残す';

  async function interrupt(action, when) {
    const before = drive.writes;
    drive.cut = when;
    const [failed] = await Promise.all([page.waitForEvent('requestfailed'), press(action)]);
    assert.equal(failed.url(), drive.disconnectedUrl);
    assert.equal(failed.failure().errorText, 'net::ERR_INTERNET_DISCONNECTED');
    await page.locator('#reload-memo:enabled').waitFor();
    drive.cut = undefined;
    assert.equal(drive.writes, before + (when === 'after' ? 1 : 0));
    assert.ok(await page.isDisabled('#save-memo'));
    assert.ok(await page.isHidden('#undo-memo'));

    const count = calls.requests;
    await page.clock.fastForward(61000);
    assert.equal(calls.requests, count, '成否が不明な間は定期確認や再送を行わない');
  }

  async function recover() {
    const before = drive.writes;
    await reload.tap();
    await reload.waitFor({ state: 'hidden' });
    assert.equal(drive.writes, before, '再取得は読み取りだけ');
    assert.equal(await page.textContent('#memo'), drive.card.memo);
  }

  // 送信前の切断なら、同じ版を確認した後で下書きを書き直さずに再試行できる。
  await press('#edit-memo');
  await draft.fill(edited);
  await interrupt('#save-memo', 'before');
  assert.equal(await draft.inputValue(), edited);
  assert.equal(drive.card.memo, original);
  await recover();
  assert.equal(await draft.inputValue(), edited);
  assert.ok(await page.isEnabled('#save-memo'));

  // 再試行で保存は成功したが、応答が届かない。再取得で確認し、取り消しもできる。
  await interrupt('#save-memo', 'after');
  assert.equal(await draft.inputValue(), edited);
  assert.equal(drive.card.memo, edited);
  // 一度目の再取得でも通信が途切れる。二度目には保存結果を判別できる必要がある。
  await interrupt('#reload-memo', 'reload');
  assert.equal(await draft.inputValue(), edited);
  await recover();
  assert.match(await page.textContent('#status'), /メモの保存を確認しました/);
  assert.ok(await draft.isHidden());
  assert.ok(await page.isVisible('#undo-memo'));
  assert.equal(drive.writes, 1);

  await interrupt('#undo-memo', 'before');
  await recover();
  assert.ok(await page.isVisible('#undo-memo'));
  await interrupt('#undo-memo', 'after');
  await recover();
  assert.match(await page.textContent('#status'), /前のメモへの復元を確認しました/);
  assert.ok(await page.isHidden('#undo-memo'));
  assert.equal(drive.card.memo, original);
  assert.equal(drive.writes, 2);

  // 切断後に書き足した文章まで保存済みとして消さない。
  await press('#edit-memo');
  await draft.fill(edited);
  await interrupt('#save-memo', 'after');
  const more = edited + '\n切断中の追記';
  await draft.fill(more);
  await recover();
  assert.equal(drive.card.memo, edited);
  assert.match(await page.textContent('#status'), /その後の下書きはまだ保存されていません/);
  assert.equal(await draft.inputValue(), more);
  assert.ok(await page.isEnabled('#save-memo'));

  // スマホが送信できない間に PC が更新した場合、再取得後も自動では再送しない。
  await interrupt('#save-memo', 'before');
  drive.card.memo = '移動中に PC から変更';
  drive.version++;
  await checkDraftAfterConflict(phone, more, drive.card.memo);
  assert.equal(drive.writes, 3);
  assert.equal(drive.version, 5);

  // 別端末が同じ文を保存しても更新日時が違えば、スマホの取り消し対象にはしない。
  await draft.fill('どちらの端末も同じ文');
  await interrupt('#save-memo', 'after');
  drive.card.updatedAt = new Date(Date.parse(drive.card.updatedAt) + 1).toISOString();
  drive.version++;
  await recover();
  assert.equal(await draft.inputValue(), drive.card.memo);
  assert.ok(await page.isDisabled('#save-memo'));
  await press('#cancel-memo');
  assert.ok(await page.isVisible('#edit-memo'));
  assert.ok(await page.isHidden('#undo-memo'));
  assert.equal(drive.writes, 4);

  // 通信エラーがすぐに返らず、端末側の 20 秒の制限に達した場合も送信済みなら再送しない。
  await press('#edit-memo');
  const delayed = '保存後に応答が遅れたメモ';
  await draft.fill(delayed);
  const reply = Promise.withResolvers();
  drive.delayReply = reply.promise;
  try {
    await Promise.all([page.waitForRequest(upload), press('#save-memo')]);
    await page.clock.fastForward(21000);
    await reload.waitFor();
    assert.equal(drive.card.memo, delayed);
    assert.equal(await draft.inputValue(), delayed);
    assert.ok(await page.isDisabled('#save-memo'));
  } finally {
    reply.resolve();
  }
  await recover();
  assert.match(await page.textContent('#status'), /メモの保存を確認しました/);
  assert.equal(drive.writes, 5);

  await press('#stop');
  assert.equal(await draft.inputValue(), '');
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  assert.deepEqual(await context.storageState({ indexedDB: true }), { cookies: [], origins: [] });
  await context.close();
}

async function check(mode) {
  const site = await buildPages(mode, client, root);
  const drive = mockDrive();
  const phone = await openPage(site, mode, drive);
  const { context, page, calls, connect } = phone;
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, mode);

  if (mode === 'demo') {
    await page.locator('#simulate').tap();
    assert.match(await page.innerText('#memo'), /喫茶店/);
    await page.goto(pathToFileURL(join(site, 'index.html')).href);
    await page.locator('#simulate').tap();
    assert.match(await page.innerText('#memo'), /喫茶店/);
    await context.close();
    return;
  }

  await page.locator('#code').fill('zzzzz');
  await page.locator('#connect').tap();
  assert.equal(calls.signIns, 0);
  await connect();
  await page.getByText('カードの到着を待っています', { exact: false }).waitFor();
  assert.equal(calls.requests, 4);
  assert.equal(await page.locator('#edit-memo').isVisible(), false);
  drive.present = true;
  await page.clock.fastForward(31000);
  await page.getByText(drive.card.memo).waitFor();
  assert.equal(await page.getAttribute('#original', 'href'), link);

  // 画面が隠れた間は自動確認を止める。前面へ戻ったら待たずに確認する。
  const visibility = (hidden) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await visibility(true);
  const before = calls.requests;
  drive.card.memo = '更新 <b>サンプル</b>';
  drive.version++;
  await page.clock.fastForward(61000);
  assert.equal(calls.requests, before);
  await visibility(false);
  await page.getByText(drive.card.memo).waitFor();
  assert.equal(await page.locator('#memo b').count(), 0);
  if (mode === 'edit') await checkEditing(phone, drive);
  else assert.equal(await page.locator('#edit-memo').isVisible(), false);
  await page.locator('#stop').tap();
  const count = calls.requests;
  await page.clock.fastForward(61000);
  assert.equal(calls.requests, count);
  assert.equal(await page.getAttribute('#original', 'href'), null);
  assert.equal(await page.textContent('#memo'), '');
  assert.equal(await page.locator('#edit-memo').isVisible(), false);
  if (mode === 'edit') assert.equal(await page.inputValue('#memo-draft'), '');
  assert.deepEqual(await context.storageState({ indexedDB: true }), { cookies: [], origins: [] });
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);

  // 終了済みの接続への遅い応答、または想定外の権限では Drive にアクセスしない。
  await page.evaluate(() => {
    window.delayConsent = true;
  });
  await connect();
  await page.locator('#stop').tap();
  await page.evaluate(() => {
    window.respondLater();
    window.delayConsent = false;
    window.mockScope = 'https://www.googleapis.com/auth/drive';
  });
  await connect();
  await page.getByText('Google の接続を確認できませんでした', { exact: false }).waitFor();
  assert.equal(calls.requests, count);
  await page.evaluate(() => {
    delete window.mockScope;
  });

  drive.shared = true;
  await connect();
  const blocked = mode === 'edit' ? '取得できませんでした' : '取得を停止しました';
  await page.locator('#status').filter({ hasText: blocked }).waitFor();
  await page.clock.fastForward(61000);
  assert.equal(await page.locator('#edit-memo').isVisible(), false);
  assert.equal(calls.requests, count + 2);
  assert.equal(calls.signIns, 1);
  await context.close();
  if (mode === 'edit') {
    await checkConcurrentSave(site, 'PC');
    await checkConcurrentSave(site, 'スマホ');
    await checkInterruptedSave(site);
  }
}

try {
  await check('demo');
  await check('drive');
  await check('edit');
  assert.deepEqual(errors, []);
  console.log(
    'Pages OK · デモ、自動受信、メモ編集・取り消し、PC・スマホ同時保存の両順序、下書き保護、送信前後の通信断・復旧、共有時の停止',
  );
} catch (error) {
  console.error(errors);
  throw error;
} finally {
  await browser.close();
  await rm(root, { recursive: true, force: true });
}
