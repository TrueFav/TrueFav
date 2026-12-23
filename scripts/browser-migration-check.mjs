// Web版と拡張版の一時プロファイルで、ENEX・ブックマーク・CSV・Markdownの取り込みを確認する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

// 同じURLでも、対象外のフォルダーにある名前やタグを引き継がない。
const folders = {
  name: 'folders.html',
  mimeType: 'text/html',
  text: `<!DOCTYPE NETSCAPE-Bookmark-file-1>
    <DL>
      <DT><A HREF="https://walk.example/root">直下のリンク</A>
      <DT><H3>仕事</H3><DL><DT><H3>資料</H3><DL>
        <DT><A HREF="https://walk.example/shared" TAGS="社内">仕事のリンク</A>
      </DL></DL>
      <DT><H3>休日</H3><DL>
        <DT><A HREF="https://walk.example/parent">親のリンク</A>
        <DT><H3>資料</H3><DL>
          <DT><A HREF="https://walk.example/shared" TAGS="散策">休日のリンク</A>
        </DL>
      </DL>
    </DL>`,
};
const taggedNotes = {
  name: 'tags.enex',
  mimeType: 'application/xml',
  text: `<en-export>
    <note><title>山の計画</title><content>&lt;en-note&gt;昼食&lt;/en-note&gt;</content><tag>近場</tag><tag>旅行</tag></note>
    <note><title>帰りの電車</title><content>&lt;en-note&gt;午後&lt;/en-note&gt;</content><tag>旅行</tag></note>
    <note><title>勤務予定</title><content>&lt;en-note&gt;午前&lt;/en-note&gt;</content><tag>仕事</tag></note>
    <note><title>未整理</title><content>&lt;en-note&gt;買い物&lt;/en-note&gt;</content></note>
  </en-export>`,
};
const csv = (text) => ({ name: 'export.csv', mimeType: 'text/csv', text });
const csvSources = [
  {
    source: 'Raindrop',
    header: 'title,url,folder,tags,created',
    row: '"朝市, 駅前",https://walk.example/market,日帰り,買い物,2024-01-01T09:00:00+09:00',
    otherRows: [
      '別の名前,https://walk.example/market,保留,未確認,2025-01-01',
      '水族館,https://walk.example/fish,保留,水辺,2025-01-02',
    ],
    groups: 2,
    select: '日帰り',
    title: '朝市, 駅前',
    url: 'https://walk.example/market',
    savedAt: '2024-01-01T00:00:00.000Z',
    tags: ['買い物', '日帰り'],
  },
  {
    source: 'Pocket',
    header: 'title,url,time_added,tags,status',
    row: '駅弁の記事,https://walk.example/train,1704153600,食事|旅先,unread',
    otherRows: ['工場見学,https://walk.example/tour,1704240000,勤務,archive'],
    groups: 3,
    select: '食事',
    title: '駅弁の記事',
    url: 'https://walk.example/train',
    savedAt: '2024-01-02T00:00:00.000Z',
    tags: ['食事', '旅先'],
  },
];
const notionTitle = '星空観察';
const notionFile = notionTitle + ' a1b2c3d4e5f64789abcdef1234567890.md';
const notionBody = '# 星空観察\n\n[観測地点](場所.md)\n<aside>夜の持ち物</aside>';
const markdown = [
  ['山歩き.md', '---\ntags: [外出]\n---\n# 準備\n[[山の計画]]\n![[地図.png]]'],
  [
    'route.markdown',
    '<script>window.importedScript = true</script>\n<img data-migration-image src="https://images.example/route">',
  ],
  [notionFile, notionBody],
  ...Array.from({ length: 8 }, (_, i) => ['保留' + i + '.md', '取り込まないメモ' + i]),
];

async function webPage(browser, width) {
  const mobile = width <= 390;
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
  let confirmUndo;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => {
    if (
      confirmUndo !== undefined &&
      dialog.type() === 'confirm' &&
      /今回追加した1件.*ゴミ箱.*同期.*AI/.test(dialog.message())
    ) {
      const accepted = confirmUndo;
      confirmUndo = undefined;
      return accepted ? dialog.accept() : dialog.dismiss();
    }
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
  const input = page.locator('.upload-area input:not([multiple])');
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
    for (const ext of ['.enex', '.html', '.htm', '.csv']) assert.ok(extensions.includes(ext));
    assert.ok(
      await page
        .locator('.upload-area')
        .evaluateAll((areas) => areas.every((el) => el.scrollWidth <= el.clientWidth + 1)),
    );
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
    await checkLayout(file.name);
  }

  async function checkLayout(name) {
    const fits = await preview.evaluate((box) => {
      const nodes = [
        box,
        ...box.querySelectorAll(
          '.dialog-body, .dialog-footer, .dialog-footer button, .migration-filter, .migration-search',
        ),
      ];
      return nodes.every((node) => {
        const rect = node.getBoundingClientRect();
        return (
          (node.matches('input') || node.scrollWidth <= node.clientWidth + 1) &&
          rect.left >= 0 &&
          rect.right <= innerWidth + 1 &&
          (node.matches('.dialog-body *') || rect.bottom <= innerHeight + 1)
        );
      });
    });
    assert.ok(fits, width + 'px ' + name);
  }

  async function reviewCsv(file) {
    await choose(csv([file.header, file.row, ...file.otherRows].join('\r\n')));
    await preview.or(status).waitFor();
    assert.ok(await preview.isVisible(), await page.locator('#transfer-import-status').textContent());
    assert.ok((await preview.locator('h2').textContent()).includes(file.source));
    assert.deepEqual(await preview.locator('.migration-counts strong').allTextContents(), [
      '2',
      '0',
      file.source === 'Raindrop' ? '1' : '0',
      '0',
    ]);
    assert.ok(await tags.isChecked());
  }

  async function checkCsvRejection() {
    // 実データは使わない。未対応の列を足した保存一覧や列ずれのあるCSVも部分的に取り込ませない。
    const { header, row } = csvSources[0];
    for (const text of [
      'name,url,username,password,note\n例,https://walk.example/login,demo,sample-secret,',
      header + ',private_field\n' + row + ',sample-secret',
      header + '\n' + row + '\n"sample-secret',
    ]) {
      await choose(csv(text));
      await preview.or(status).waitFor();
      assert.equal(await preview.count(), 0);
      await finish(/CSV|ファイル|形式/, 'error');
      assert.doesNotMatch(await page.locator('body').innerText(), /sample-secret/);
    }
  }

  async function checkSelection() {
    await dataPanel();
    const options = preview.locator('.migration-option');
    const option = (text) => options.filter({ hasText: text }).locator('input[type="checkbox"]');
    const submit = preview.locator('.dialog-footer .primary');
    async function count(n, titles) {
      assert.equal(await preview.locator('.migration-counts strong').first().textContent(), String(n));
      assert.equal(await submit.isDisabled(), n === 0);
      if (n) assert.equal(await submit.textContent(), n + '件を取り込む');
      if (titles)
        assert.deepEqual((await samples.locator('strong').allTextContents()).sort(), titles.slice().sort());
    }
    async function clearSelection(size) {
      await preview.locator('.migration-filter').waitFor();
      assert.equal(await options.locator('input:checked').count(), size);
      await preview.locator('.migration-select-none').click();
      assert.equal(await options.locator('input:checked').count(), 0);
      await count(0, []);
    }

    await choose(folders);
    await clearSelection(4);
    await options
      .filter({ hasNotText: /仕事|休日/ })
      .locator('input')
      .check();
    await count(1, ['直下のリンク']);
    await preview.locator('.migration-select-all').click();
    await count(3);
    await preview.locator('.migration-select-none').click();
    await option(/休日.*資料/).check();
    await count(1, ['休日のリンク']);
    assert.equal(await samples.locator('span').textContent(), '散策 · 休日 · 資料');
    await checkLayout(folders.name);
    await shot('folders');
    await submit.click();
    await finish(/1件を取り込みました/);

    // 複数タグに一致したノートは1件。タグを保存するかどうかは、選択した範囲と独立。
    await choose(taggedNotes);
    await clearSelection(4);
    const untagged = options.filter({ hasNotText: /近場|旅行|仕事/ }).locator('input');
    await untagged.check();
    await count(1, ['未整理']);
    await untagged.uncheck();
    await option('近場').check();
    await count(1, ['山の計画']);
    await option('旅行').check();
    await count(2, ['山の計画', '帰りの電車']);
    await option('近場').uncheck();
    await tags.uncheck();
    await count(2, ['山の計画', '帰りの電車']);
    await checkLayout(taggedNotes.name);
    await shot('tags');
    await submit.click();
    await finish(/2件を取り込みました/);

    for (const file of csvSources) {
      await reviewCsv(file);
      await clearSelection(file.groups);
      await option(file.select).check();
      await count(1, [file.title]);
      assert.equal(await samples.locator('span').textContent(), file.tags.join(' · '));
      assert.equal(await preview.locator('.migration-counts strong').nth(2).textContent(), '0');
      if (file.source === 'Pocket') {
        // 同じ記事の2つのタグを選択しても1件。選択とマイタグの引き継ぎは別々。
        await option('旅先').check();
        await tags.uncheck();
        await count(1, [file.title]);
        assert.ok(await samples.locator('span').isHidden());
      }
      await checkLayout(file.source);
      await shot(file.source.toLowerCase());
      await submit.click();
      await finish(/1件を取り込みました/);

      // 取り込んだ行だけ再度選ぶと既存1件。未選択の行は再送しない。
      await choose(csv(file.header + '\n' + file.row));
      await preview.waitFor();
      assert.deepEqual(await preview.locator('.migration-counts strong').allTextContents(), [
        '0',
        '1',
        '0',
        '0',
      ]);
      assert.equal(await submit.count(), 0);
      await press('閉じる');
      await finish(/追加されませんでした/);
    }

    // TrueFav自身のCSVは従来どおり移行プレビューを経由せずに読み込む。
    const localUrl = 'https://walk.example/original';
    const localId = 'web-' + createHash('sha256').update(localUrl).digest('hex');
    await choose(
      csv(
        'tweet_id,user_screen_name,text,saved_at,tags_json,media_json,kind,bookmark_id,page_url,page_title\n' +
          `,,,2024-01-03T00:00:00.000Z,[],[],bookmark,${localId},${localUrl},元の一覧`,
      ),
    );
    await finish(/1件を取り込みました/);

    // はてなブックマークはコメントのタグでも選べる。非公開の項目は候補にも出さない。
    await page.locator('#migration-source').selectOption('hatena');
    await page.locator('#import-hatena + input').setInputFiles({
      name: 'hatena.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://hatena.example/1" TAGS="書店">森の本屋</A><DD>[散歩]駅の北側<DT><A HREF="https://hatena.example/2" PRIVATE="1">非公開の場所</A></DL>',
      ),
    });
    await clearSelection(2);
    await option('散歩').check();
    await count(1, ['森の本屋']);
    assert.doesNotMatch(await preview.textContent(), /非公開の場所/);
    await checkLayout('Hatena');
    await submit.click();
    await finish(/1件を取り込みました/);

    // 任意の列を選ぶ専用画面。無効な列の重複指定も、割り当てない列の内容も取り込まない。
    await page.locator('#migration-source').selectOption('notion');
    await page.locator('#import-notion + input').setInputFiles({
      name: 'places.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '名前,公式サイト,タグ,用途,担当者\n花の図書館,https://notion.example/1,図書館,本を借りる,非表示の項目\n木の家,https://notion.example/2,住宅,,非表示の項目',
      ),
    });
    const columns = page.locator('dialog.migration-notion[open]');
    await columns.waitFor();
    assert.doesNotMatch(await columns.textContent(), /非表示の項目/);
    const urlColumn = columns.locator('select[name=url]');
    assert.ok(await submit.isDisabled());
    await urlColumn.selectOption('0');
    assert.ok(await submit.isDisabled());
    await urlColumn.selectOption('1');
    await columns.locator('select[name=note]').selectOption('3');
    await checkLayout('Notion CSV');
    await shot('notion-columns');
    await submit.click();
    await clearSelection(2);
    await option('図書館').check();
    await count(1, ['花の図書館']);
    await submit.click();
    await finish(/1件を取り込みました/);
    const undo = page.locator('#undo-migration');
    await undo.waitFor();
    confirmUndo = false;
    await undo.click();
    assert.equal(confirmUndo, undefined);
    assert.ok(await undo.isEnabled());
    confirmUndo = true;
    await undo.click();
    await undo.waitFor({ state: 'hidden' });
    assert.equal(confirmUndo, undefined);
    await finish(/ゴミ箱に移動しました（1件）.*0件/);

    // Markdown専用ボタンから複数選択。検索結果にないファイルの選択も維持する。
    await page.locator('#migration-source').selectOption('markdown');
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#import-markdown').click(),
    ]);
    assert.ok(picker.isMultiple());
    await picker.setFiles(
      markdown.map(([name, text]) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })),
    );
    await clearSelection(markdown.length);
    assert.equal(await tags.isChecked(), false);
    await option('山歩き.md').check();
    const search = preview.locator('.migration-search');
    await search.fill('route');
    await option('山歩き.md').waitFor({ state: 'hidden' });
    await count(1, ['山歩き']);
    await option('route.markdown').check();
    await search.fill('');
    await option('山歩き.md').waitFor();
    assert.ok(await option('山歩き.md').isChecked());
    await count(2, ['山歩き', 'route']);
    await option(notionTitle).check();
    await count(3, ['山歩き', 'route', notionTitle]);
    await checkLayout('Markdown');
    await shot('markdown');
    await submit.click();
    await finish(/3件を取り込みました/);

    // 読み込み直し後の一覧で、対象外の項目や同じリンクに付いた別のタグが混ざらないことも確認。
    await page.reload();
    const cards = page.locator('.post-grid .post-card');
    const expected = [
      files[0].title,
      files[1].title,
      '休日のリンク',
      '山の計画',
      '帰りの電車',
      ...csvSources.map((file) => file.title),
      '元の一覧',
      '森の本屋',
      '山歩き',
      'route',
      notionTitle,
    ];
    await cards.nth(expected.length - 1).waitFor();
    assert.deepEqual((await cards.locator('.page-title').allTextContents()).sort(), expected.sort());
    const card = (title) => cards.filter({ has: page.getByText(title, { exact: true }) });
    assert.deepEqual(await card('休日のリンク').locator('.card-tags .tag-pill').allTextContents(), [
      '散策',
      '休日',
      '資料',
    ]);
    for (const file of csvSources) {
      const saved = card(file.title);
      assert.equal(await saved.locator('.page-title').getAttribute('href'), file.url);
      assert.equal(await saved.locator('.saved-date').getAttribute('datetime'), file.savedAt);
      assert.deepEqual(
        await saved.locator('.card-tags .tag-pill').allTextContents(),
        file.source === 'Pocket' ? [] : file.tags,
      );
    }
    assert.equal(await card('元の一覧').locator('.page-title').getAttribute('href'), localUrl);
    assert.equal(await card('森の本屋').locator('.memo-text').textContent(), '[散歩]駅の北側');
    assert.deepEqual(await card('森の本屋').locator('.card-tags .tag-pill').allTextContents(), [
      '書店',
      '散歩',
    ]);
    assert.equal(await card('花の図書館').count(), 0);
    for (const title of ['山の計画', '帰りの電車', '山歩き', 'route', notionTitle])
      assert.equal(await card(title).locator('.card-tags .tag-pill').count(), 0);
    for (const title of ['山歩き', 'route', notionTitle])
      assert.equal(await card(title).locator('.post-text.markdown-body').count(), 1);
    assert.equal(await card('山歩き').locator('.post-text h1').textContent(), '準備');
    assert.equal(await card('山歩き').locator('.post-text button').textContent(), '山の計画');
    assert.equal(await card(notionTitle).locator('.post-text h1').textContent(), notionTitle);
    assert.equal(await page.locator('[data-migration-image]').count(), 0);
    assert.equal(await page.evaluate(() => window.importedScript), undefined);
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
    for (const file of csvSources) {
      await reviewCsv(file);
      await press('キャンセル');
      await finish(/追加されませんでした/);
    }
    await checkCsvRejection();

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
    assert.deepEqual(await memo.locator('.post-text p').allTextContents(), [
      '持ち物\n水筒\n帽子',
      'https://walk.example/lake',
    ]);
    assert.equal(await memo.locator('.post-text a').getAttribute('href'), 'https://walk.example/lake');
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
    await checkSelection();
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      target,
      width,
      'ENEX, bookmarks, Hatena, Raindrop, Pocket, TrueFav CSV, Markdown, Notion pages and CSV, selection, cancel, undo, invalid file, preview, tags, duplicates, persistence, no external requests',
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
async function checkMigrationLinks(browser, locale, width) {
  const page = await webPage(browser, width);
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.origin !== origin) errors.push(url.origin);
  });
  await page.addInitScript((lang) => localStorage.setItem('truefav-language', lang), locale);
  const select = page.locator('#migration-source');
  let opened = 0;
  page.on('filechooser', () => opened++);
  try {
    const entry = origin + '/index.html';
    await page.goto(entry + '#migrate=bookmarks');
    await select.waitFor();
    assert.equal(await select.inputValue(), 'bookmarks');
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    assert.equal(page.url(), entry);
    assert.ok(await page.locator('#import-bookmarks').isVisible());
    assert.ok(await select.evaluate((el) => el.getBoundingClientRect().top < innerHeight));
    await page.keyboard.press('Escape');
    await select.waitFor({ state: 'detached' });
    await page.goto(entry + '#migrate=keep');
    await page.locator('#import-keep').waitFor();
    assert.equal(await select.inputValue(), 'keep');
    assert.equal(opened, 0);
    const row = page.locator('.migration-import');
    assert.ok(
      await row.evaluate(async (el) => {
        await document.fonts.ready;
        return [el, ...el.querySelectorAll('button,select,p')].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        );
      }),
    );
    await page.screenshot({ path: 'test-results/migration/keep-' + locale + '.png', animations: 'disabled' });
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#import-keep').click(),
    ]);
    assert.ok(picker.isMultiple());
    const stamp = 1700000000000000;
    const files = [
      {
        title: '買い物リスト',
        labels: [{ name: '旅行' }],
        listContent: [
          { text: 'お茶', isChecked: true },
          { text: '水', isChecked: false },
        ],
      },
      { title: '秘密の本文', labels: [{ name: '日常' }], textContent: '対象外' },
      { title: 'ゴミ箱', textContent: '対象外', isTrashed: true },
    ];
    await picker.setFiles(
      files.map((note, i) => ({
        name: i + '.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ createdTimestampUsec: stamp + i, ...note })),
      })),
    );
    const preview = page.locator('dialog.migration-preview[open]');
    await preview.waitFor();
    assert.deepEqual(await preview.locator('.migration-counts strong').allTextContents(), [
      '2',
      '0',
      '0',
      '1',
    ]);
    await preview.locator('.migration-option').filter({ hasText: '日常' }).locator('input').uncheck();
    assert.equal(await preview.locator('.migration-samples strong').textContent(), '買い物リスト');
    await preview.locator('.primary').click();
    await page.locator('#transfer-import-status[data-state=done]').waitFor();
    await page.keyboard.press('Escape');
    await page.reload();
    const card = page.locator('.post-grid .note-card');
    await card.waitFor();
    assert.equal(await card.count(), 1);
    const tasks = card.locator('.post-text .markdown-task');
    assert.deepEqual(await tasks.allTextContents(), ['お茶', '水']);
    assert.equal(await tasks.nth(0).locator('input').isChecked(), true);
    assert.equal(await tasks.nth(1).locator('input').isChecked(), false);
    // 移行したチェックリストも、通常のメモと同様に一覧から変更できる。
    assert.equal(await tasks.locator('input:enabled').count(), 2);
    const original = await tasks.nth(1).locator('input').elementHandle();
    // 保存が速いと check() の状態再確認前に元の input が消える。押下後の結果を再読み込みで確かめる。
    await original.click();
    // チェックマークはクリック直後に変わる。保存完了で一覧が描き直されてから再読み込みする。
    await original.waitForElementState('hidden');
    await page.reload();
    await tasks.locator('input:checked').nth(1).waitFor();
    assert.equal(await card.locator('.tag-pill').textContent(), '旅行');
    assert.equal(await select.count(), 0);
    await page.goto(entry + '#migrate=__proto__');
    assert.equal(await select.count(), 0);
    assert.equal(opened, 1);
    assert.deepEqual(errors, []);
    console.log('PASS', locale, width, 'migration links, Keep multi-file selection, labels, persistence');
  } finally {
    await page.close();
  }
}
try {
  for (const [locale, width] of [
    ['ja', 1280],
    ['ko', 390],
    ['en', 320],
    ['zh-CN', 320],
    ['zh-TW', 320],
  ])
    await checkMigrationLinks(browser, locale, width);
  for (const width of [desktop.width, 390, 320])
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
