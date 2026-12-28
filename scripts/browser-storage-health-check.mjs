// npm run build:web 後に実行。保存・クリップボード・タブ間の同期状態を一時プロファイル内だけで試す。
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
const out = 'test-results/storage-health';
mkdirSync(out, { recursive: true });
const root = resolve(process.argv[2] || 'web-dist');
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
const site = 'https://verify.example';
try {
  for (const [width, lang] of [
    [1300, 'ja'],
    [320, 'en'],
    [390, 'ko'],
    [390, 'zh-CN'],
    [390, 'zh-TW'],
    [390, 'ja'],
  ]) {
    const context = await browser.newContext({
      offline: true,
      locale: lang,
      serviceWorkers: 'block',
      viewport: { width, height: 815 },
    });
    const errors = [];
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin === site &&
        route.request().method() === 'GET' &&
        /^\/(?:assets\/|icons\/)?[\w-]+\.(?:html|js|css|webmanifest|png|svg|mp4)$/.test(url.pathname)
      )
        return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
      if (url.origin !== site) errors.push('unexpected request ' + url.origin);
      return route.abort();
    });
    context.setDefaultTimeout(10000);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((language) => {
      localStorage.setItem('truefav-language', language);
      window.copies = [];
      window.usage = 92;
      navigator.storage.estimate = async () => ({ usage: window.usage, quota: 100 });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            if (window.deny) throw Error('private.example');
            window.copies.push(text);
          },
        },
      });
    }, lang);
    const shot = (key) =>
      page.screenshot({ path: out + '/' + lang + '-' + width + '-' + key + '.png', animations: 'disabled' });
    const fit = async (name) =>
      assert(
        await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
        'width ' + name + ' ' + lang + width,
      );
    try {
      await page.goto(
        site +
          '/index.html#share=' +
          encodeURIComponent('https://private.example/path?secret=XYZ') +
          '&text=' +
          encodeURIComponent('private-text'),
      );
      await page.locator('#bookmark-form').waitFor();
      await page.locator('#bookmark-form textarea[name=memo]').fill('private-memo');
      await page.locator('#bookmark-form').evaluate((el) => el.requestSubmit());
      await page.locator('.post-card').first().waitFor();
      await page.locator('.space-notice').click();
      await page.locator('.storage-health .backup-health').waitFor();
      const warning = page.locator('.storage-health > strong.health-warning');
      await warning.waitFor();
      assert.match(await page.locator('.health-heading').innerText(), /92/);
      await fit('health');
      await shot('health');
      // 6項目が2段に収まり、キーボードでも同じ列のタブに移れること。
      const tabs = page.locator('.settings-tabs [role=tab]');
      const rows = await tabs.evaluateAll((buttons) =>
        buttons.map((b) => ({
          top: b.offsetTop,
          fits: b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= innerWidth,
        })),
      );
      assert.deepEqual(
        rows.map((r) => r.top),
        [rows[0].top, rows[0].top, rows[0].top, rows[3].top, rows[3].top, rows[3].top],
      );
      assert.ok(rows[0].top < rows[3].top && rows.every((r) => r.fits));
      await page.locator('#settings-tab-general').press('ArrowRight');
      await page.locator('#settings-tab-advanced[aria-selected=true]').waitFor();
      // プラグインを外した構成でも残るサイトアイコンの設定で、タブの切り替えを確認する。
      await page.locator('#settings-panel .setting-row .switch:not(#phixiv-covers)').first().waitFor();
      assert.equal(await page.locator('.side-panel-preferences, .storage-health').count(), 0);
      assert.ok((await page.locator('#settings-panel .preference-group').count()) >= 2);
      await fit('advanced');
      await shot('advanced');
      await page.keyboard.press('ArrowDown');
      await page.locator('#settings-tab-ai[aria-selected=true]').waitFor();
      await page.keyboard.press('ArrowUp');
      await page.locator('#settings-tab-advanced[aria-selected=true]').waitFor();
      await page.keyboard.press('Home');
      await page.locator('.storage-health .backup-health').waitFor();
      assert.equal(await page.locator('.pending-changes:visible').count(), 0);
      await page.locator('.storage-health .health-actions button').first().click();
      await page.locator('#settings-tab-data[aria-selected=true]').waitFor();
      const outside = page.locator('#protection-count');
      await outside.filter({ hasText: /1.*1/ }).waitFor();
      await fit('protection');
      await shot('protection');
      const jump = page.locator('.settings-jumps button');
      assert((await jump.count()) >= 2);
      await jump.last().click();
      assert(await page.locator('.import-heading').evaluate((target) => document.activeElement === target));
      assert.equal(
        await page.locator('input[type=file]').evaluateAll((inputs) => inputs.some((input) => input.value)),
        false,
      );
      await jump.nth(-2).click();
      assert(await page.locator('.backup-heading').evaluate((target) => document.activeElement === target));
      await page.locator('.protection .health-actions button').last().click();
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'backup-shortcuts');
      assert.equal(await page.locator('#backup-shortcuts').isChecked(), false);
      await page.locator('#automatic-backups').check();
      const saved = page.locator('.recovery-point strong').first();
      await saved.waitFor();
      const date = await saved.innerText();
      assert.equal(await page.locator('#automatic-shortcuts').isChecked(), false);
      await page.locator('#automatic-shortcuts').check();
      await page.locator('#automatic-shortcuts:checked:enabled').waitFor();
      assert.equal(await page.locator('#backup-shortcuts').isChecked(), false);
      assert.match(await outside.innerText(), /1.*1/);
      await page.locator('#settings-tab-general').click();
      await page.locator('.backup-health').filter({ hasText: date }).waitFor();
      const guide = './guide/' + (lang === 'ja' ? '' : lang + '/');
      assert.equal(await page.locator('.settings-start').getAttribute('href'), guide);
      assert.equal(await page.locator('.settings-reference').getAttribute('href'), guide + '#contents');
      await page.locator('.issue-trigger').click();
      // 利用者の操作前にはコピーしない。コピーを拒否した場合はテキストを選択できる。
      const preview = page.locator('#issue-preview');
      const copy = preview.locator('button:enabled');
      await copy.waitFor();
      await fit('preview');
      assert.equal(await preview.locator('.issue-choice').count(), 2);
      for (const link of await preview.locator('a').all()) {
        const prompt = await link.evaluate(
          (a) => document.getElementById(a.getAttribute('aria-describedby'))?.textContent,
        );
        assert.ok(prompt?.length > 12);
        if (lang !== 'en') assert.doesNotMatch(prompt, /Which screen|Tell us where/);
      }
      await shot('preview');
      const report = await preview.locator('textarea').inputValue();
      assert(await preview.locator('textarea').evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
      assert.ok(report.includes('Browser storage: low'));
      assert.ok(report.includes('Auto backup: on'));
      assert.ok(report.includes('Sync queue: n/a'));
      assert.doesNotMatch(report, /private|XYZ|secret|https|92%|@/);
      assert.deepEqual(await page.evaluate(() => window.copies), []);
      assert.deepEqual(
        await preview.locator('a').evaluateAll((links) => links.map((a) => [a.href, a.target, a.rel])),
        ['bug_report', 'feature_request'].map((name) => [
          'https://github.com/TrueFav/TrueFav/issues/new?template=' + name + '.yml',
          '_blank',
          'noopener noreferrer',
        ]),
      );
      await copy.click();
      assert.deepEqual(await page.evaluate(() => window.copies), [report]);
      await page.evaluate(() => {
        window.deny = true;
      });
      await copy.click();
      await page.waitForFunction(
        () =>
          document.activeElement?.tagName === 'TEXTAREA' &&
          document.activeElement?.selectionEnd === document.activeElement?.value.length,
      );
      await page.locator('#settings-tab-data').click();
      assert.equal(await preview.isVisible(), false);
      // 設定を検索して要望欄を開いても、入力中の設定は維持される。
      const query = { ja: '要望', en: 'suggest', ko: '제안', 'zh-CN': '建议', 'zh-TW': '建議' }[lang];
      const field = page.locator('.settings-find input');
      await field.fill(query);
      await field.press('Enter');
      await preview.waitFor();
      assert.equal(await page.locator('#settings-tab-data').getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('#automatic-shortcuts').isChecked(), true);
      assert.deepEqual(await page.evaluate(() => window.copies), [report]);
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        window.usage = 74;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.locator('.space-notice').waitFor({ state: 'hidden' });
      if (width === 1300) {
        await page.evaluate(() => {
          navigator.storage.estimate = () => new Promise(() => {});
        });
        await page.locator('.settings-button').click();
        await page.locator('.issue-trigger').click();
        await copy.waitFor();
        const unavailable = await preview.locator('textarea').inputValue();
        assert.match(unavailable, /Browser storage: unknown/);
        assert.match(unavailable, /Auto backup: on/);
        await page.keyboard.press('Escape');
        // 別のタブから同期エラーの通知を模擬し、保存済みのカードと診断の件数非公開を確認する。
        const waiting = await context.newPage();
        await waiting.goto(site + '/index.html');
        await waiting.locator('.sync-tab-notice').waitFor();
        await waiting.locator('.settings-button').click();
        await page.evaluate(() => {
          const status = new BroadcastChannel('truefav-sync-status');
          status.postMessage('error');
          status.close();
        });
        await waiting
          .locator('.storage-health .pending-changes.health-warning')
          .filter({ hasText: /1件/ })
          .waitFor();
        await waiting.locator('.issue-trigger').click();
        await waiting.locator('#issue-preview button:enabled').waitFor();
        const pending = await waiting.locator('#issue-preview textarea').inputValue();
        assert.match(pending, /Sync: other-tab\/error\nSync queue: yes/);
        assert.doesNotMatch(pending, /private|XYZ|secret|https|@|1件/);
        await waiting.locator('.storage-health .health-actions button').last().click();
        await waiting
          .locator('.connection-status .pending-changes.health-warning')
          .filter({ hasText: /1件/ })
          .waitFor();
        await waiting.keyboard.press('Escape');
        await waiting.locator('#notifications-open').click();
        const failed = waiting.locator('.notification-sheet [data-issue=sync]');
        await failed.waitFor();
        assert.doesNotMatch(await failed.innerText(), /private|XYZ|secret|https/);
        await failed.click();
        await waiting.locator('#settings-tab-storage[aria-selected=true]').waitFor();
        await waiting.close();
        console.log('PASS unresponsive storage estimate and pending changes');
      }
      // 30日経った記録から通知する。通知を既読にしても再表示するたびに未読へ戻さない。
      await page.bringToFront();
      await page.evaluate(() => {
        const now = Date.now();
        Date.now = () => now + 31 * 86_400_000;
      });
      const bell = page.locator('#notifications-open');
      await bell.click();
      const backupNotice = page.locator('.notification-sheet [data-issue=backup]');
      await backupNotice.waitFor();
      await fit('notifications');
      assert.doesNotMatch(await backupNotice.innerText(), /private|XYZ|secret|https/);
      await backupNotice.click();
      await page.locator('#settings-tab-data[aria-selected=true]').waitFor();
      assert(await page.locator('.backup-heading').evaluate((target) => document.activeElement === target));
      await page.keyboard.press('Escape');
      await bell.click();
      await backupNotice.waitFor();
      assert.equal(await backupNotice.evaluate((el) => el.classList.contains('unread')), false);
      await page.goto(site + '/index.html?demo=1');
      await page.locator('.post-card').first().waitFor();
      assert.equal(await page.locator('.space-notice').count(), 0);
      if (!(await page.locator('.settings-button').isVisible()))
        await page.locator('.breadcrumbs button').first().click();
      await page.locator('.settings-button').click();
      assert.equal(await page.locator('.issue-trigger,.storage-health,#notifications-open').count(), 0);
      assert.deepEqual(errors, []);
      console.log('PASS', width, lang, root);
    } catch (error) {
      console.error(width, lang, errors);
      await shot('failed');
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
