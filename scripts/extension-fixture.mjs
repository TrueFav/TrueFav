import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

// The installed desktop Chrome and Playwright Chromium both support loading
// a test extension through CDP in an isolated, temporary browser profile.
export async function launchFixture(
  profile,
  extension,
  viewport,
  { testDiscard = false, offline = false } = {},
) {
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    ...(process.env.TRUEFAV_CHROME
      ? { executablePath: process.env.TRUEFAV_CHROME }
      : { channel: 'chromium' }),
    locale: 'ja-JP',
    viewport,
    ...(offline && { offline: true, proxy: { server: 'http://127.0.0.1:1' } }),
    // Chrome for Testing 151 は Playwright の強制設定下で休止タブの置き換え時に終了する。
    // 休止試験だけ、ブラウザ本来の機能設定を使う。
    ignoreDefaultArgs: ['--disable-extensions', ...(testDiscard ? ['--disable-field-trial-config'] : [])],
    args: [
      '--enable-unsafe-extension-debugging',
      '--lang=ja',
      '--disable-gpu',
      ...(offline ? ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'] : []),
    ],
  });
  try {
    const session = await context.browser().newBrowserCDPSession();
    await session.send('Extensions.loadUnpacked', { path: extension });
    context.setDefaultTimeout(15000);
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}

// 試験用のコピーだけに、架空の1サイトでのactiveTab相当の許可とアイコン操作を用意する。
// 検索・固定や一覧との連携は通常の認証を経た拡張フレーム内で行う。
export async function launchSidebarFixture(extension, viewport, { favicon = false, history = false } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'truefav-sidebar-'));
  const dir = join(temp, 'extension');
  const siteUrl = 'https://sidebar.example/fixture';
  let context;
  async function close() {
    try {
      await context?.close();
    } finally {
      await rm(temp, { force: true, recursive: true });
    }
  }
  try {
    await cp(extension, dir, { recursive: true });
    const file = join(dir, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    manifest.host_permissions = [new URL(siteUrl).origin + '/*'];
    // 権限ダイアログを操作せず、許可済みという条件だけを試験用コピーで作る。
    if (history) {
      if (!manifest.optional_permissions?.includes('history'))
        throw Error('Missing optional history permission');
      manifest.optional_permissions = manifest.optional_permissions.filter((key) => key !== 'history');
      manifest.permissions.push('history');
    }
    if (favicon) {
      if (manifest.optional_permissions?.[0] !== 'favicon')
        throw Error('Missing optional favicon permission');
      delete manifest.optional_permissions;
      manifest.permissions.push('favicon');
    }
    await writeFile(file, JSON.stringify(manifest));
    const background = join(dir, 'background.js');
    const original = await readFile(background, 'utf8');
    await writeFile(
      background,
      `
      const add = chrome.action.onClicked.addListener.bind(chrome.action.onClicked);
      chrome.action.onClicked.addListener = fn => { self.clickAction = fn; add(fn); };
      ` + original,
    );
    context = await launchFixture(join(temp, 'profile'), dir, viewport);
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    async function open(site) {
      await site.bringToFront();
      if (site.url() !== siteUrl) {
        await site.route(siteUrl, (route) =>
          route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><title>Sidebar test</title><link rel="icon" href="data:,"><p>Sample page</p>',
          }),
        );
        await site.goto(siteUrl);
      }
      // 非表示タブはフレームだけを破棄する。復帰時にもう一度押すと閉じるため、初回だけ押す。
      if (!(await site.locator('html > div').count()))
        await worker.evaluate(async (url) => {
          const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          if (tab?.url !== url) throw Error('Expected the sidebar fixture tab');
          await self.clickAction(tab);
        }, siteUrl);
      const sidebar = /\/page-panel\.html$/;
      const frame =
        site.frame({ url: sidebar }) ??
        (await site.waitForEvent('framenavigated', { predicate: (f) => sidebar.test(f.url()) }));
      await frame.locator('#panel[data-in-page=true] .panel-search').waitFor();
      return frame;
    }
    return { context, worker, siteUrl, open, close };
  } catch (error) {
    await close();
    throw error;
  }
}
