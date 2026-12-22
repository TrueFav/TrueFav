// 実機の認証器は使わない。空の一時ブラウザ内だけで仮想の本人確認とPRFを試す。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const web = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = process.argv[3] || process.env.TRUEFAV_BUILD;
const origin = 'https://profiles.invalid';
const viewport = { width: 1280, height: 850 };
const phrase = '試験用の草原と紙飛行機と淡い月';
const secret = 'DeviceProfileSample461523';

async function check(context, url) {
  const errors = [];
  context.on('weberror', (event) => errors.push(event.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const at = new URL(route.request().url());
    if (at.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(at.pathname))
      return route.fulfill({ path: resolve(web, at.pathname.slice(1)) });
    errors.push('外部通信 ' + at.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const session = await context.newCDPSession(page);
  await session.send('WebAuthn.enable', { enableUI: false });
  const addDevice = (hasPrf) =>
    session.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        ctap2Version: 'ctap2_1',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
        hasPrf,
      },
    });
  const { authenticatorId } = await addDevice(true);
  // テスト結果にはイベントの回数のみを使い、認証情報自体を保存しない。
  let registrations = 0;
  let assertions = 0;
  session.on('WebAuthn.credentialAdded', () => registrations++);
  session.on('WebAuthn.credentialAsserted', () => assertions++);

  const menu = page.locator('.topbar .profile-menu');
  const exit = page.locator('.topbar .profile-exit');
  const create = page.locator('.profile-create');
  const row = page.locator('.profile-entry[data-name="個人用"]');
  const form = row.locator('.profile-device-form');
  const setup = row.locator('.profile-device-setup');
  const remove = row.locator('.profile-device-remove');
  const unlock = page.locator('.profile-unlock');
  const device = unlock.locator('.profile-device-unlock');
  const card = page.locator('.post-grid .note-card').filter({ hasText: secret });
  const password = (box) => box.locator('input[name=password]');
  const submit = (box) => box.locator('button[type=submit]').click();
  const warning = (box) => box.locator('[role=alert]').filter({ hasText: /\S/ }).waitFor();

  async function layout() {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html, dialog[open], .profile-entry, .profile-device-form, .profile-unlock',
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName),
    );
    assert.deepEqual(overflow, [], page.viewportSize().width + 'px');
  }
  async function open() {
    if (!(await row.isVisible())) await menu.click();
    await row.locator('.profile-open').click();
    await password(unlock).waitFor();
    assert.equal(await password(unlock).inputValue(), '');
    assert.equal(await card.count(), 0);
  }
  async function byPassword() {
    await password(unlock).fill(phrase);
    await submit(unlock);
    await exit.waitFor();
  }
  async function lock() {
    await exit.click();
    await page.locator('.empty-state').waitFor();
    assert.equal(await card.count(), 0);
  }

  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const later = page.locator('#social-start-later');
  if (await later.isVisible()) await later.click();
  await menu.click();
  await create.locator('[name=profileName]').fill('個人用');
  await create.locator('[name=lock]').check();
  await password(create).fill(phrase);
  await create.locator('[name=confirm]').fill(phrase);
  await submit(create);
  await setup.waitFor();
  await open();
  assert.ok(!(await device.isVisible()));
  await byPassword();
  await page.locator('.heading-actions .add-note').click();
  await page.locator('#note-form textarea[name=memo]').fill(secret);
  await page.locator('button[form=note-form][type=submit]').click();
  await card.waitFor();
  await lock();
  await page.setViewportSize({ width: 320, height: 780 });

  // メインに戻れる人であっても、正しいパスワードを入力しない限り登録できない。
  await menu.click();
  await setup.click();
  await layout();
  if (process.env.TRUEFAV_SCREENSHOTS)
    await row.screenshot({
      path: resolve(process.env.TRUEFAV_SCREENSHOTS, 'device-setup.png'),
      animations: 'disabled',
    });
  await password(form).fill('これは間違ったパスワードです');
  await submit(form);
  await warning(form);
  assert.equal(registrations, 0);
  await layout();
  // 拡張側では、初回の作成時は対応状況だけを知らせ、取得時にPRFを返す環境も再現する。
  const needsSecondStep = url.startsWith('chrome-extension:');
  if (needsSecondStep)
    await page.evaluate(() => {
      const proto = PublicKeyCredential.prototype;
      const original = proto.getClientExtensionResults;
      proto.getClientExtensionResults = function () {
        const extensions = original.call(this);
        if (this.response instanceof AuthenticatorAttestationResponse && extensions.prf?.enabled)
          return { prf: { enabled: true } };
        return extensions;
      };
    });
  await password(form).fill(phrase);
  await submit(form);
  await remove.waitFor();
  assert.equal(registrations, 1);
  if (needsSecondStep) assert.equal(assertions, 1);
  await layout();

  // 端末認証はボタンを押すまで開始しない。パスワードで作成済みのメモを開ける。
  const enrolled = assertions;
  await page.reload();
  await open();
  await device.waitFor();
  assert.equal(assertions, enrolled);
  await layout();
  if (process.env.TRUEFAV_SCREENSHOTS)
    await unlock.screenshot({
      path: resolve(process.env.TRUEFAV_SCREENSHOTS, 'device-unlock.png'),
      animations: 'disabled',
    });
  await device.click();
  await card.waitFor();
  assert.equal(assertions, enrolled + 1);
  await page.reload();
  await page.locator('.empty-state').waitFor();
  assert.equal(await card.count(), 0);

  // 仮想認証器による本人確認が失敗しても、パスワードを引き続き利用できる。
  await open();
  await session.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await device.click();
  await warning(unlock);
  assert.equal(await card.count(), 0);
  await layout();
  await byPassword();
  await card.waitFor();
  await lock();

  // 端末の登録を解除してもプロファイルとそのメモは削除しない。
  await menu.click();
  await remove.click();
  await layout();
  await submit(form);
  await setup.waitFor();
  await page.reload();
  await menu.click();
  await setup.waitFor();
  assert.ok(!(await remove.isVisible()));
  await open();
  assert.ok(!(await device.isVisible()));
  await byPassword();
  await card.waitFor();
  await lock();
  assert.equal(registrations, 1);

  // ブラウザはPRF対応を報告しても、実際のパスキーが対応していない場合がある。
  // そのとき端末の登録を完了せず、次回もパスワードで復元できる。
  await session.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
  await addDevice(false);
  await menu.click();
  await setup.click();
  await password(form).fill(phrase);
  await submit(form);
  await warning(form);
  assert.equal(registrations, 2);
  await layout();
  await page.reload();
  await menu.click();
  await setup.waitFor();
  assert.ok(!(await remove.isVisible()));
  await open();
  await byPassword();
  await card.waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    'WebAuthn PRF: enrollment, wrong password, unlock, reload, UV refused, fallback, removal, unsupported PRF, 320px',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const context = await browser.newContext({ viewport, locale: 'ja-JP', serviceWorkers: 'block' });
  await check(context, origin + '/index.html');
} finally {
  await browser.close();
}
if (extension) {
  const context = await launchFixture('', resolve(extension), viewport);
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await check(context, new URL('/index.html', worker.url()).href);
  } finally {
    await context.close();
  }
}
