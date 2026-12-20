// Web版と拡張版の一時プロファイルで、ファイル選択欄からENEXとブックマークを取り込む。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const desktop = { width: 1280, height: 840 };
const noteTitle = '湖畔の散歩 &lt;img data-migration-image src="https://images.example/cover"&gt;';
const note = (tag, extra = '') => `<note>
  <title>${noteTitle}</title>
  <content><![CDATA[<!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd">
    <en-note><h2>持ち物</h2><div>水筒<br/>帽子</div>
    <img src="https://images.example/photo"/><script>window.importedScript = true</script>
    </en-note>]]></content>
  <created>20240501T123456Z</created><tag>${tag}</tag>
  <note-attributes><source-url>https://walk.example/lake</source-url></note-attributes>
  ${extra}
</note>`;
const link = 'https://walk.example/map?from=1&to=2';
const files = [
  {
    name: 'walk.ENEX',
    mimeType: 'application/xml',
    title: '湖畔の散歩 <img data-migration-image src="https://images.example/cover">',
    tags: ['週末', '散歩'],
    heading: 'Evernoteからメモを取り込む',
    text: `<?xml version="1.0" encoding="UTF-8"?>
      <!DOCTYPE en-export SYSTEM "https://xml.evernote.com/pub/evernote-export4.dtd">
      <en-export>
        ${note('週末', '<resource><data encoding="base64">QUJD</data><mime>image/png</mime></resource>')}
        ${note('散歩')}
        <note><title>暗号化のみ</title><content><![CDATA[<en-note><en-crypt>秘密</en-crypt></en-note>]]></content></note>
      </en-export>`,
    broken: '<en-export><note><title>途中までのノート</title></note>',
  },
  {
    name: 'bookmarks.html',
    mimeType: 'text/html',
    title: '駅前 & 湖畔',
    tags: ['地図', 'お出かけ', '散歩'],
    heading: 'ブラウザからブックマークを取り込む',
    text: `<!DOCTYPE NETSCAPE-Bookmark-file-1>
      <TITLE>Bookmarks</TITLE><script>window.importedScript = true</script>
      <DL><p>
        <DT><H3>お出かけ</H3>
        <DL><p>
          <DT><A HREF="https://walk.example/map?from=1&amp;to=2" ADD_DATE="1704067200"
            ICON_URI="https://images.example/icon" TAGS="地図">駅前 &amp; 湖畔</A>
          <DD>駅から徒歩15分<img src="https://images.example/detail">
          <DT><A HREF="https://walk.example/map?from=1&amp;to=2" TAGS="散歩">同じリンク</A>
          <DT><A HREF="javascript:alert(1)">対象外のリンク</A>
        </DL><p>
      </DL><p>`,
    broken: '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://walk.example/broken">途中</A>',
  },
];

async function webPage(browser, width) {
  const mobile = width === 320;
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width, height: desktop.height },
    hasTouch: mobile,
    isMobile: mobile,
    offline: true,
    serviceWorkers: 'block',
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w-][\w.-]*$/.test(url.pathname))
      return route.abort();
    return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
  });
  return page;
}

async function check(page, entry, target) {
  const { width } = page.viewportSize();
  const prefix = target === 'web' ? String(width) : target + '-' + width;
  // 拡張では両方のタグを保存し、Web版では画面幅ごとに異なる選択を試す。
  const includeTags = (file) => target === 'extension' || (file === files[0] ? width !== 320 : width === 320);
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => {
    errors.push(dialog.message());
    return dialog.dismiss();
  });
  page.context().on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && (target !== 'web' || url.origin !== origin))
      errors.push(request.url());
  });
  const shot = (name) =>
    page.screenshot({
      path: 'test-results/migration/' + prefix + '-' + name + '.png',
      animations: 'disabled',
    });
  const input = page.locator('.upload-area input');
  const status = page.locator('#transfer-import-status:is([data-state=done], [data-state=error])');
  const preview = page.locator('dialog.migration-preview[open]');
  const tags = preview.locator('.migration-tags input');
  const samples = preview.locator('.migration-samples');
  const press = (name) => preview.getByRole('button', { name, exact: true }).click();
  const choose = ({ name, mimeType, text }) =>
    input.setInputFiles({ name, mimeType, buffer: Buffer.from(text) });

  async function dataPanel() {
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-data').click();
    const extensions = (await input.getAttribute('accept')).split(',');
    for (const ext of ['.enex', '.html', '.htm']) assert.ok(extensions.includes(ext));
    assert.ok(await page.locator('.upload-area').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }

  async function finish(message, state = 'done') {
    await preview.waitFor({ state: 'hidden' });
    await status.waitFor();
    assert.equal(await status.getAttribute('data-state'), state, await status.textContent());
    assert.match(await status.textContent(), message);
    assert.ok(await input.isEnabled());
    assert.equal(await input.inputValue(), '');
    assert.equal(await page.locator('[data-migration-image]').count(), 0);
    assert.equal(await page.evaluate(() => window.importedScript), undefined);
  }

  async function review(file, existing = false) {
    await choose(file);
    await preview.or(status).waitFor();
    assert.ok(await preview.isVisible(), await page.locator('#transfer-import-status').textContent());
    assert.ok(await input.isDisabled());
    assert.equal(await preview.locator('h2').textContent(), file.heading);
    assert.deepEqual(
      await preview.locator('.migration-counts strong').allTextContents(),
      existing ? ['0', '2', '0', '1'] : ['1', '0', '1', '1'],
    );
    if (existing) {
      assert.equal(await preview.locator('.primary, .migration-tags').count(), 0);
      return;
    }
    assert.ok(await tags.isChecked());
    assert.equal(await samples.locator('strong').textContent(), file.title);
    assert.equal(await samples.locator('span').textContent(), file.tags.join(' · '));
    assert.match(await preview.locator('.migration-privacy').textContent(), /AI/);
    if (file === files[0]) assert.match(await preview.textContent(), /添付ファイルは1件、暗号化部分は1か所/);
    const fits = await preview.evaluate((box) => {
      const nodes = [box, ...box.querySelectorAll('.dialog-body, .dialog-footer, .dialog-footer button')];
      return nodes.every((node) => {
        const rect = node.getBoundingClientRect();
        return (
          node.scrollWidth <= node.clientWidth + 1 &&
          rect.left >= 0 &&
          rect.right <= innerWidth + 1 &&
          rect.bottom <= innerHeight + 1
        );
      });
    });
    assert.ok(fits, width + 'px ' + file.name);
  }

  try {
    await page.goto(entry);
    await page.locator('.empty-state').waitFor();
    await dataPanel();
    for (const file of files) {
      await review(file);
      await shot(file.name + '-preview');
      await tags.uncheck();
      assert.ok(await samples.locator('span').isHidden());
      await press('キャンセル');
      await finish(/追加されませんでした/);

      await choose({ ...file, text: file.broken });
      await finish(/ファイルを読み取れません/, 'error');
    }

    // プレビューの取り消しと壊れたファイルの拒否で保存件数が変わらないことを確認する。
    await page.reload();
    await page.locator('.empty-state').waitFor();
    await dataPanel();
    for (const file of files) {
      await review(file);
      if (!includeTags(file)) await tags.uncheck();
      await press('1件を取り込む');
      await finish(/1件を取り込みました（2件をスキップ）/);
      await review(file, true);
      await press('閉じる');
      await finish(/追加されませんでした/);
    }

    // 同じファイルを選び直しても、先に選んだタグの有無と最初のタイトルが残る。
    await page.reload();
    const memo = page.locator('.post-grid .note-card');
    const bookmark = page.locator('.post-grid .bookmark-card:not(.note-card)');
    await memo.waitFor();
    await bookmark.waitFor();
    assert.equal(await page.locator('.post-grid .post-card').count(), 2);
    assert.equal(await memo.locator('.page-title').textContent(), files[0].title);
    assert.equal(
      await memo.locator('.post-text').textContent(),
      '持ち物\n水筒\n帽子\n\nhttps://walk.example/lake',
    );
    assert.equal(await memo.locator('.saved-date').getAttribute('datetime'), '2024-05-01T12:34:56.000Z');
    assert.deepEqual(
      await memo.locator('.card-tags .tag-pill').allTextContents(),
      includeTags(files[0]) ? files[0].tags : [],
    );
    assert.equal(await bookmark.locator('.page-title').textContent(), files[1].title);
    assert.equal(await bookmark.locator('.page-title').getAttribute('href'), link);
    assert.equal(await bookmark.locator('.memo-text').textContent(), '駅から徒歩15分');
    assert.equal(await bookmark.locator('.saved-date').getAttribute('datetime'), '2024-01-01T00:00:00.000Z');
    assert.deepEqual(
      await bookmark.locator('.card-tags .tag-pill').allTextContents(),
      includeTags(files[1]) ? files[1].tags : [],
    );
    assert.equal(await page.locator('[data-migration-image]').count(), 0);
    await shot('saved');
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      target,
      width,
      'ENEX and bookmarks, cancel, invalid file, preview, tags, duplicates, persistence, no external requests',
    );
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const width of [desktop.width, 320])
    await check(await webPage(browser, width), origin + '/index.html', 'web');
} finally {
  await browser.close();
}

const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await extension.route(/^https?:/, (route) => route.abort());
  await extension.setOffline(true);
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href, 'extension');
} finally {
  await extension.close();
}
