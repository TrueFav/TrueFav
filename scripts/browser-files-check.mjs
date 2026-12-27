// node scripts/browser-files-check.mjs [展開したChrome拡張のディレクトリ]
// 実ファイルや個人のブラウザ設定は使わない。リンク先にはアクセスしない。
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { checkFileRestore } from './file-restore-fixture.mjs';

const extension = await realpath(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist');
const temporary = await realpath(tmpdir());
const profile = await mkdtemp(join(temporary, 'truefav-files-'));

const drive = {
  provider: 'Google Drive',
  url: 'https://drive.google.com/file/d/TrueFav_fixture-01/view?usp=sharing&resourcekey=fixture-drive',
  title: '春の散策地図',
};
const dropbox = {
  provider: 'Dropbox',
  url:
    'https://www.dropbox.com/scl/fi/mock-02/' + encodeURIComponent('旅程表.pdf') + '?rlkey=fixture-box&dl=0',
  title: '旅程表.pdf',
};
const oneDrive = {
  provider: 'OneDrive',
  url: 'https://1drv.ms/x/s!TrueFav_fixture-03?e=fixture-sheet',
  title: '交通費の表',
};
const ordinary = { url: 'https://walks.example/guide', title: '通常のページ' };
const secondDevice = 'https://drive.google.com/file/d/fixture-04/view?resourcekey=keep-this-key#page=2';
const note = 'ファイル本文だけの文字列\n<b>文字として表示</b>';

async function exercise(page) {
  const heading = page.locator('.heading-actions');
  const modal = page.getByRole('dialog');
  const form = modal.locator('#bookmark-form');
  const grid = page.locator('.post-grid .post-card');
  const search = page.getByRole('searchbox');
  const filter = (name) => page.locator('.filter-row').getByRole('button', { name, exact: true });
  const card = (title) => grid.filter({ has: page.getByText(title, { exact: true }) });

  async function save() {
    await modal.getByRole('button', { name: '保存する', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
  }

  async function addUrl({ url, title, provider }) {
    await heading.getByRole('button', { name: /^URLを(追加|貼り付ける)$/ }).click();
    await form.getByLabel('URL', { exact: true }).fill(url);
    if (provider) await form.locator('.file-link-hint strong').filter({ hasText: provider }).waitFor();
    // Dropbox はファイル名をタイトルとして使えるので、入力欄を空のまま保存する。
    if (provider !== 'Dropbox') await form.getByLabel('タイトル').fill(title);
    await save();
    await card(title).waitFor();
  }

  async function checkCloud({ provider, title, url }) {
    const saved = card(title);
    await saved.locator('.card-header').filter({ hasText: provider }).waitFor();
    const link = saved.locator('a.page-title');
    assert.equal(await link.textContent(), title);
    assert.equal(await link.getAttribute('href'), url);
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await saved.locator('a.original-link').getAttribute('href'), url);
    assert.doesNotMatch(await saved.innerText(), /fixture-drive|fixture-box|fixture-sheet/);
  }

  const addForm = modal.locator('#cloud-file-form');
  const register = modal.getByRole('button', { name: 'リンクを登録', exact: true });
  async function addFile(url, name, mimeType, buffer) {
    await heading.locator('.add-file').click();
    await addForm.locator('[name=url]').fill(url);
    if (buffer) {
      await addForm.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
      assert.equal(await addForm.locator('[name=title]').inputValue(), name);
    } else await addForm.locator('[name=title]').fill(name);
    await register.click();
    await modal.waitFor({ state: 'hidden' });
    await card(name).locator('a.page-title').waitFor();
  }

  async function edit(title, revised, memo, url) {
    await card(title).getByRole('button', { name: 'ファイル情報を編集' }).click();
    const address = form.locator('input[type=url]');
    assert.equal(await address.inputValue(), url);
    assert.equal(await address.isEditable(), false);
    await form.getByLabel('タイトル').fill(revised);
    await form.locator('textarea[name=memo]').fill(memo);
    await save();
    await card(revised).waitFor();
  }

  async function searchFor(query) {
    await search.fill(query);
    await page.locator('.post-grid:not([aria-busy="true"])').waitFor({ state: 'attached' });
  }

  async function findOne(query, title) {
    await searchFor(query);
    await card(title).waitFor();
    assert.equal(await grid.count(), 1, query);
    await searchFor('');
  }

  async function closePreview() {
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
  }

  await page.locator('.empty-state').waitFor();
  assert.equal(await grid.count(), 0);

  // 試験用に描いた画像と、検索用の語を含む2ページのPDFを使う。
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 90;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#386379';
    ctx.fillRect(0, 0, 90, 60);
    ctx.fillStyle = '#f0c990';
    ctx.fillRect(10, 10, 20, 30);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const documentPage = await page.context().newPage();
  await documentPage.setContent(`<style>
    body { margin: 36px; font: 20px sans-serif; color: #135543 }
    header { background: #135543; color: white; padding: 42px 35px; }
    h1 { font-size: 43px; line-height: 1.4 }
    section { break-before: page }
    </style><header>FIELD NOTES &nbsp; / &nbsp; 01<h1>川辺の散歩道</h1>春の野鳥観察マップ</header>
    <p>RiverSurvey2026</p><section>BlueKingfisher</section>`);
  const pdf = await documentPage.pdf({ format: 'A5', printBackground: true });
  await documentPage.close();

  await heading.locator('.add-file').click();
  await addForm.waitFor();
  assert.doesNotMatch(await modal.innerText(), /コピーを保存|元ファイルを参照/);
  assert.equal(await modal.locator('.file-mode').count(), 0);
  await addForm.locator('[name=url]').fill('https://drive.google.com/drive/folders/fake');
  await register.click();
  await modal.locator('.toast.error').filter({ hasText: '個別ファイル' }).waitFor();
  await closePreview();
  for (const item of [ordinary, drive, dropbox]) await addUrl(item);
  await addFile(oneDrive.url, oneDrive.title);
  await filter('ファイル').click();
  assert.equal(await grid.count(), 3);
  assert.equal(await card(ordinary.title).count(), 0);
  for (const item of [drive, dropbox, oneDrive]) await checkCloud(item);
  await filter('すべて').click();
  await card(ordinary.title).waitFor();

  const revisedDrive = { ...drive, title: '地図の改訂版' };
  await edit(drive.title, revisedDrive.title, '散策の集合場所', drive.url);
  const textUrl = 'https://drive.google.com/file/d/fixture-note/view';
  await addFile(textUrl, '散歩の覚書.txt', 'text/plain', Buffer.from(note));
  await edit('散歩の覚書.txt', '河原で見た鳥', '野鳥観察の記録', textUrl);
  await addFile(
    'https://drive.google.com/file/d/fixture-photo/view',
    '川岸の風景.png',
    'image/png',
    Buffer.from(png, 'base64'),
  );
  await addFile(secondDevice, '案内図.pdf', 'application/pdf', pdf);
  const pdfCard = card('案内図.pdf');

  // 再読み込み後にタイトル・URL・編集したメモ・元のファイル名が残る。
  await page.reload();
  await card('案内図.pdf').waitFor();
  assert.equal(await grid.count(), 7);
  await filter('ファイル').click();
  assert.equal(await grid.count(), 6);
  assert.equal(await grid.locator('a[href*="files.truefav.invalid"]').count(), 0);
  for (const item of [revisedDrive, dropbox, oneDrive]) await checkCloud(item);
  await findOne('散策の集合場所', revisedDrive.title);
  await findOne('旅程表', dropbox.title);
  await findOne('OneDrive', oneDrive.title);
  await findOne('野鳥観察', '河原で見た鳥');

  await searchFor('ファイル本文だけの文字列');
  assert.equal(await grid.count(), 0, 'ファイル本文をカードの検索索引に複製しない');
  await searchFor('');

  const companion = pdfCard.locator('a.page-title');
  assert.equal(await companion.getAttribute('href'), secondDevice);
  assert.equal(await companion.getAttribute('rel'), 'noopener noreferrer');
  assert.doesNotMatch(await pdfCard.innerText(), /keep-this-key/);
  const cover = pdfCard.locator('.pdf-thumbnail img');
  await cover.scrollIntoViewIfNeeded();
  const size = await cover.evaluate(async (image) => {
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  assert.ok(size[0] > 300 && size[1] >= 510 && size[1] <= 512);
  // 端末の表紙だけを更新する操作はカードの保存日時を変えない。一覧を再読込せず反映する。
  const unchanged = await card(revisedDrive.title).elementHandle();
  await pdfCard.locator('.file-data-open').click();
  await modal.getByRole('button', { name: 'この端末から消す' }).click();
  await modal.waitFor({ state: 'hidden' });
  await cover.waitFor({ state: 'detached' });
  await pdfCard.locator('.file-data-open').click();
  await modal.locator('input[type=file]').setInputFiles({
    name: '案内図.pdf',
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await modal.waitFor({ state: 'hidden' });
  await cover.waitFor();
  assert.equal(await unchanged.evaluate((row) => row.isConnected), true);
  const viewer = card(revisedDrive.title).locator('.cloud-file-preview');
  assert.equal(await viewer.getAttribute('href'), drive.url.replace('/view?', '/preview?'));
  assert.equal(await viewer.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await card(oneDrive.title).locator('.cloud-file-preview').count(), 0);

  const fileData = page.getByRole('checkbox', { name: 'ファイルの検索情報も使う' });
  assert.equal(await fileData.isChecked(), false);
  await fileData.check();
  await findOne('散歩の覚書.txt', '河原で見た鳥');
  await findOne('ファイル本文だけの文字列', '河原で見た鳥');
  await findOne('BlueKingfisher', '案内図.pdf');
  await findOne('RiverSurvey2026', '案内図.pdf');
  await findOne('川辺の散歩道', '案内図.pdf');
  await fileData.uncheck();
  await searchFor('BlueKingfisher');
  assert.equal(await grid.count(), 0);
  await searchFor('');
  console.log('PASS: PDF cover, cloud viewer and opt-in local text and PDF search');

  const photo = card('川岸の風景.png');
  await photo.scrollIntoViewIfNeeded();
  const image = photo.locator('.file-thumbnail img');
  assert.equal(
    await image.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth < 90 && img.naturalHeight < 60;
    }),
    true,
  );
  assert.equal(await pdfCard.locator('.file-thumbnail').getAttribute('href'), secondDevice);
  await checkStoredData(page);

  for (const [name, buffer, message] of [
    ['改名.pdf', pdf, /保存済み/],
    ['メモ.txt', Buffer.from('{"app":"TrueFav","version":1,"format":"library"}\n'), /バックアップ/],
    ['巨大.txt', Buffer.from('dummy'), /100 MiB/],
  ]) {
    await heading.locator('.add-file').click();
    await addForm.locator('[name=url]').fill('https://drive.google.com/file/d/other/view');
    const input = addForm.locator('input[type=file]');
    if (name === '巨大.txt')
      await input.evaluate((input) => {
        const huge = new File(['test'], '巨大.txt');
        Object.defineProperty(huge, 'size', { value: 100 * 1024 * 1024 + 1 });
        Object.defineProperty(input, 'files', { value: [huge] });
        input.dispatchEvent(new Event('change'));
      });
    else await input.setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
    await register.click();
    await modal.locator('.toast.error').filter({ hasText: message }).waitFor();
    await closePreview();
    assert.equal(await grid.count(), 6);
  }
  console.log('PASS: duplicate, backup, oversized and folder inputs blocked');
  await checkFileRestore(page, '案内図.pdf', secondDevice);
  console.log('PASS: JSONL restored the original link on a second device without local data');

  await pdfCard.locator('.file-data-open').click();
  await modal.locator('.file-details').waitFor();
  await modal.getByRole('button', { name: 'この端末から消す' }).click();
  await modal.waitFor({ state: 'hidden' });
  await cover.waitFor({ state: 'detached' });
  await fileData.check();
  await searchFor('BlueKingfisher');
  assert.equal(await grid.count(), 0);
  await searchFor('');
  await pdfCard.locator('.file-data-open').click();
  await modal
    .locator('input[type=file]')
    .setInputFiles({ name: '案内図.pdf', mimeType: 'application/pdf', buffer: pdf });
  await modal.waitFor({ state: 'hidden' });
  await cover.waitFor();
  await fileData.check();
  await findOne('BlueKingfisher', '案内図.pdf');
  await checkStoredData(page);
  console.log('PASS: explicit clearing and regeneration of PDF search data');
  await filter('すべて').click();
  await checkMemoConflicts(page, revisedDrive.title);
  await checkLegacyCard(page);
  // 別の端末から来たDropboxの原本参照は接続していなくても編集できる。
  const original = card('共有リンクなし.txt');
  await original.locator('button.page-title').click();
  await modal.locator('.detail-read').getByRole('button', { name: 'Dropboxから原本を保存' }).waitFor();
  assert.doesNotMatch(await modal.innerText(), /truefav\.invalid|PrivateExample/);
  assert.equal(await page.locator('a[href*="files.truefav.invalid"]').count(), 0);
  await page.keyboard.press('Escape');
  await original.getByRole('button', { name: 'ファイル情報を編集' }).click();
  assert.equal(await form.locator('input[type=url]:visible').count(), 0);
  await form.getByLabel('タイトル').fill('非公開のメモ.txt');
  await save();
  await card('非公開のメモ.txt').locator('button.original-link').waitFor();
  console.log('PASS: private Dropbox card details and editing without an external link');
}

// 同じ保存先を開いた別タブから、編集中のカードに新しいメモを届ける。
async function checkMemoConflicts(page, fileTitle) {
  const other = await page.context().newPage();
  const card = (tab, title) =>
    tab.locator('.post-grid .post-card').filter({ has: tab.getByText(title, { exact: true }) });

  async function compare(title, action, choice) {
    const first = card(page, title);
    const second = card(other, title);
    const draft = action + '・下書き';
    const latest = action + '・別タブのメモ';
    await first.getByRole('button', { name: action, exact: true }).click();
    const editor = action === 'メモを編集' ? first.locator('.memo-editor') : page.getByRole('dialog');
    const input = editor.locator('textarea[name=memo]');
    const save = editor.getByRole('button', { name: /^保存(する)?$/ });
    await input.fill(draft);

    await other.bringToFront();
    await other.goto(page.url());
    await second.getByRole('button', { name: /^(ファイル情報|ブックマーク)を編集$/ }).click();
    const dialog = other.getByRole('dialog');
    await dialog.locator('textarea[name=memo]').fill(latest);
    await dialog.getByRole('button', { name: '保存する', exact: true }).click();
    await second.getByText(latest, { exact: true }).waitFor();

    await page.bringToFront();
    await save.click();
    const panel = editor.locator('.memo-conflict');
    await panel.waitFor();
    assert.equal(await panel.locator('.memo-latest').textContent(), latest);
    assert.equal(await input.inputValue(), draft);
    assert.ok(await save.isDisabled());
    await panel.locator(choice).click();
    assert.ok(await panel.isHidden());
    const expected = choice === '.memo-use-latest' ? latest : draft;
    assert.equal(await input.inputValue(), expected);
    assert.ok(await save.isEnabled());

    // 比較欄で選んだだけでは書き換わらず、再度保存した内容だけが残る。
    await other.reload();
    await second.getByText(latest, { exact: true }).waitFor();
    await save.click();
    await editor.waitFor({ state: 'hidden' });
    await page.reload();
    await first.getByText(expected, { exact: true }).waitFor();
  }

  try {
    await compare(fileTitle, 'メモを編集', '.memo-keep-draft');
    await compare(fileTitle, 'ファイル情報を編集', '.memo-use-latest');
    await compare(ordinary.title, 'ブックマークを編集', '.memo-keep-draft');
    console.log('PASS: memo conflicts in the list, file and bookmark editors across two tabs');
  } finally {
    await other.close();
  }
}

// 旧版を起動せず、試験用の保存先に旧形式の架空カードを置く。
async function checkLegacyCard(page) {
  const name = '旧版のメモ.txt';
  const target = 'https://drive.google.com/file/d/fixture-legacy/view';
  await page.evaluate(async (name) => {
    const url = 'https://files.truefav.invalid/' + crypto.randomUUID();
    const content = '旧版の本文';
    async function digest(text) {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
    }
    const id = 'web-' + (await digest(url));
    const original = 'https://files.truefav.invalid/dropbox/PrivateExample';
    const originalId = 'web-' + (await digest(original));
    const source = new Blob([content]);
    const info = { name, size: source.size, modified: Date.now(), sha256: await digest(content) };
    const now = new Date().toISOString();
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const tx = db.transaction(['posts', 'meta'], 'readwrite');
      tx.objectStore('posts').add({
        kind: 'bookmark',
        id,
        url,
        title: name,
        text: '',
        file: info,
        tags: [],
        savedAt: now,
        updatedAt: now,
      });
      tx.objectStore('meta').put({ info, source }, 'local-file:' + id);
      tx.objectStore('posts').add({
        kind: 'bookmark',
        id: originalId,
        url: original,
        title: '共有リンクなし.txt',
        text: '',
        tags: [],
        savedAt: now,
        updatedAt: now,
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }, name);
  await page.reload();
  const card = page.locator('.post-card').filter({ hasText: name });
  const modal = page.getByRole('dialog');
  const remove = modal.getByRole('button', { name: '旧コピー・参照を削除' });
  await card.locator('button.local-file-title').click();
  await modal.getByText('旧版の本文', { exact: true }).waitFor();
  assert.equal(await remove.count(), 0);
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: 'ファイル情報を編集' }).click();
  await modal.getByLabel('別の端末で開くリンク').fill(target);
  await modal.getByRole('button', { name: '保存する', exact: true }).click();
  await modal.waitFor({ state: 'hidden' });
  const title = card.locator('a.page-title');
  assert.equal(await title.getAttribute('href'), target);
  const oldFile = card.getByRole('button', { name: '端末のファイル' });
  await oldFile.click();
  page.once('dialog', (d) => d.dismiss());
  await remove.click();
  await modal.getByText('旧版の本文', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await oldFile.click();
  await modal.getByText('旧版の本文', { exact: true }).waitFor();
  page.once('dialog', (d) => d.accept());
  await remove.click();
  await modal.waitFor({ state: 'hidden' });
  await page.reload();
  assert.equal(await title.getAttribute('href'), target);
  await oldFile.click();
  await modal.getByText(/開ける旧ファイルがありません/).waitFor();
  await page.keyboard.press('Escape');
  await checkStoredData(page);
  console.log('PASS: legacy copy retained until explicit removal, cloud link preserved');
}

// IndexedDB を直接点検して本文やファイル参照を持たないことを確認する。
async function checkStoredData(page) {
  const data = await page.evaluate(async () => {
    const read = (r) =>
      new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const tx = db.transaction(['meta', 'posts']);
      const meta = tx.objectStore('meta');
      const [keys, values, posts] = await Promise.all([
        read(meta.getAllKeys()),
        read(meta.getAll()),
        read(tx.objectStore('posts').getAll()),
      ]);
      const rows = values.filter((_, i) => String(keys[i]).startsWith('file-cache:'));
      return {
        legacy: keys.filter((k) => String(k).startsWith('local-file:')).length,
        bodies: JSON.stringify([values, posts]).includes('ファイル本文だけの文字列'),
        files: rows.map((r) => Object.keys(r).sort().join(',')).sort(),
        covers: rows
          .filter((r) => r.thumbnail)
          .every(
            (r) =>
              !(r.thumbnail instanceof File) &&
              r.thumbnail.type === 'image/webp' &&
              r.thumbnail.size <= 200 * 1024,
          ),
        terms: rows
          .filter((r) => r.terms)
          .every((r) => r.terms instanceof Uint32Array && r.terms.byteLength <= 256 * 1024),
      };
    } finally {
      db.close();
    }
  });
  assert.deepEqual(data, {
    legacy: 0,
    bodies: false,
    files: ['name,sha256,size,terms', 'name,sha256,size,terms,thumbnail', 'name,sha256,size,thumbnail'],
    covers: true,
    terms: true,
  });
}

let context;
try {
  // 拡張を読み込む前から通信を止め、意図しないリンク取得も検出する。
  context = await chromium.launchPersistentContext(profile, {
    headless: true,
    offline: true,
    locale: 'ja-JP',
    viewport: { width: 1366, height: 920 },
    ...(process.env.TRUEFAV_CHROME
      ? { executablePath: process.env.TRUEFAV_CHROME }
      : { channel: process.platform === 'win32' ? 'chrome' : 'chromium' }),
    proxy: { server: 'http://127.0.0.1:1' },
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--enable-unsafe-extension-debugging',
      '--lang=ja',
      '--disable-gpu',
      '--disable-quic',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  context.setDefaultTimeout(15000);
  let requests = 0;
  await context.route(/^https?:/i, (route) => {
    requests++;
    return route.abort('blockedbyclient');
  });
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: extension });
  const errors = [];
  context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)));
  const page = await context.newPage();
  await page.goto('chrome-extension://' + id + '/index.html');
  await exercise(page);
  assert.equal(requests, 0, 'ファイルの保存・表示で外部への通信を試みた');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: cloud links, file filters, local search data, edits, search and previews. No external requests.',
  );
} finally {
  await context?.close();
  if (dirname(profile) !== temporary || (await realpath(profile)) !== profile)
    throw new Error('Unexpected profile path');
  await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
}
