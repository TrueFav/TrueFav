// X・TikTok・Dropboxを外し、リンク確認を「保存元サイト」のひな形に交換した試験版で実行する。
// 通常版とは表示する機能が異なるため、引数で展開済みのChrome拡張を明示する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

if (!process.argv[2]) throw new Error('試験用に機能を差し替えた拡張のフォルダーを指定してください。');
const extension = resolve(process.argv[2]);

// 本体の書き出し処理を使わず、以前のJSONL形式の投稿とブックマークを組み立てる。
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const savedAt = '2026-11-01T00:00:00.000Z';
const dates = { savedAt, updatedAt: savedAt, tags: ['過去の記録'] };
const x = {
  ...dates,
  kind: 'post',
  id: '1234567890123456789',
  url: 'https://x.com/fixture/status/1234567890123456789',
  author: { handle: 'fixture', name: '街角の写真家' },
  text: '旅の記録',
  source: 'like',
  postedAt: null,
  media: [],
  links: [],
};
const video = 'https://www.tiktok.com/@fixture/video/1234567890123456789';
const tiktok = {
  ...dates,
  kind: 'bookmark',
  id: 'web-' + sha256(video),
  url: video,
  title: '冬の港',
  authorOverride: '港の案内人',
  memo: '雪明かり',
  text: '夕方の港を撮影',
  social: { network: 'tiktok', actions: ['like', 'bookmark'] },
};
const oldUrl = 'https://old.example.org/notes/731';
const retired = {
  ...dates,
  kind: 'bookmark',
  id: 'web-' + sha256(oldUrl),
  url: oldUrl,
  title: '山からの便り',
  text: '朝の稜線',
  social: { network: 'retired', actions: ['like'], author: { name: '山の記者', handle: 'ridge' } },
};

const photoUrl = 'https://www.instagram.com/p/Abc123XYZ/';
const photo = {
  ...dates,
  kind: 'bookmark',
  id: 'web-' + sha256(photoUrl),
  url: photoUrl,
  title: '夜の灯台',
  text: '',
};

const clipUrl = 'https://www.youtube.com/watch?v=sample_0001';
const clip = {
  ...dates,
  kind: 'bookmark',
  id: 'web-' + sha256(clipUrl),
  url: clipUrl,
  title: '海辺を歩く動画',
  text: '',
  pageImage: 'https://i.ytimg.com/vi/sample_0001/hqdefault.jpg',
};

const guideUrl = 'https://guide.example.org/page';
const guide = {
  ...dates,
  kind: 'bookmark',
  id: 'web-' + sha256(guideUrl),
  url: guideUrl,
  title: '移行前のタイトル',
  text: '',
};
const articleText = '段々畑に霧がたちこめていた。';
const article = {
  text: articleText,
  truncated: false,
  updatedAt: savedAt,
  digest: sha256('0' + articleText),
};

const samples = [x, tiktok, retired, guide, photo, clip].sort((a, b) => a.id.localeCompare(b.id));
function backup() {
  const lines = [JSON.stringify({ app: 'TrueFav', format: 'library', version: 1, exportedAt: savedAt })];
  for (const post of samples)
    lines.push(JSON.stringify({ post, article: post === guide ? article : undefined }));

  let hash = '';
  for (const line of lines) hash = sha256(hash + line + '\n');
  lines.push(JSON.stringify({ end: true, count: samples.length, articles: 1, hash }));
  return Buffer.from(lines.join('\n') + '\n');
}

const profile = await mkdtemp(join(tmpdir(), 'truefav-modules-'));
let context;
try {
  // 許可ダイアログを出さないよう、試験用のコピーだけに架空のサイトの権限を付ける。
  const copy = join(profile, 'extension');
  await cp(extension, copy, { recursive: true });
  const manifestPath = join(copy, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.content_scripts, undefined);
  manifest.host_permissions = ['https://social.example/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  context = await launchFixture(join(profile, 'profile'), copy, { width: 1366, height: 920 });
  // テストの入力データやリンクから実サイトへ接続しない。
  await context.route(/^https?:/, (route) => route.abort());
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    // 再配布前の表示設定を残し、ファイル選択に対応しない環境でのダウンロードを試す。
    localStorage.setItem('truefav-card-layout', 'compact');
    localStorage.setItem('truefav.cardPreview.v1.youtube', 'allow');
    window.showSaveFilePicker = undefined;
  });
  await page.goto(new URL('index.html', worker.url()).href);
  await page.locator('.empty-state').waitFor();

  const modal = page.getByRole('dialog');
  const close = async () => {
    await modal.locator('.dialog-footer').getByRole('button', { name: '閉じる', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
  };

  // 機能を外しても他サイトと他の保存先の設定は残る。
  await page.locator('.settings-button').click();
  assert.equal(await page.locator('.layout-switch, .post-grid[data-layout]').count(), 0);
  await modal.locator('#settings-tab-advanced').click();
  assert.equal(await modal.getByText('記事の保存時に本文も取得する').count(), 0);
  await modal.locator('#settings-tab-social').click();
  for (const name of ['pixiv', 'YouTube', 'Bluesky'])
    await modal.getByLabel(name + 'と連携', { exact: true }).waitFor({ state: 'attached' });
  for (const name of ['X', 'TikTok'])
    assert.equal(await modal.getByLabel(name + 'と連携', { exact: true }).count(), 0);
  await modal.locator('#settings-tab-storage').click();
  await modal.locator('#provider-tab-remotestorage').waitFor();
  await modal.locator('#provider-tab-googledrive').waitFor();
  assert.equal(await modal.locator('#provider-tab-dropbox').count(), 0);
  await close();

  await page.getByRole('button', { name: 'URLを貼り付ける', exact: true }).click();
  await modal.locator('input[type=url]').fill('https://guide.example.org/page');
  await modal.getByLabel('タイトル', { exact: true }).fill('手動で追加した記事');
  await modal.getByRole('button', { name: '保存する', exact: true }).click();
  const cards = page.locator('.post-grid .post-card');
  await cards.getByText('手動で追加した記事', { exact: true }).waitFor();

  await page.locator('.settings-button').click();
  await modal.locator('#settings-tab-ai').click();
  await modal.getByText('この環境では新しいAI連携を設定できません。').waitFor();
  await modal.locator('.mcp-export, .mcp-remote').first().waitFor({ state: 'detached' });
  assert.equal(await modal.locator('.ai-setup, .mcp-inbox').count(), 0);
  await modal.locator('#settings-tab-data').click();
  assert.equal(await modal.locator('#automatic-backups').count(), 0);
  assert.equal(await modal.getByText('記事の全文検索').count(), 0);
  // TrueFavのCSV交換を外しても、Pocketなどの移行元は独立してCSVを受け付ける。
  assert.deepEqual(await modal.locator('.export-actions button').allTextContents(), ['JSONで書き出す']);
  const input = modal.locator('.upload-area input:not([multiple])');
  const accepts = (await input.getAttribute('accept')).split(',');
  assert.ok(accepts.includes('.jsonl') && accepts.includes('.json') && accepts.includes('.csv'));
  assert.equal(await modal.locator('#migration-source option[value=keep]').count(), 0);
  assert.ok(accepts.includes('.example'));
  await input.setInputFiles({
    name: 'new.example',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(JSON.stringify({ format: 'example-note-v1', title: '旅先', text: '港で集合' })),
  });
  const example = page.locator('dialog.migration-preview[open]');
  await example.getByText('旅先', { exact: true }).waitFor();
  await example.getByRole('button', { name: 'キャンセル', exact: true }).click();
  await modal.locator('#transfer-import-status[data-state=done]').waitFor();
  const csv = (text) =>
    input.setInputFiles({ name: 'cards.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  await csv('tweet_id,page_url,page_title\n,https://guide.example.org/csv,試験');
  await modal
    .locator('#transfer-import-status[data-state=error]')
    .filter({ hasText: 'このファイル形式には対応していません' })
    .waitFor();
  await csv('title,url,time_added,tags,status\n駅弁,https://guide.example.org/train,1704153600,旅,unread');
  const preview = page.getByRole('dialog', { name: 'Pocketから記事を取り込む' });
  await preview.getByRole('button', { name: 'キャンセル', exact: true }).click();
  await modal
    .locator('#transfer-import-status[data-state=done]')
    .filter({ hasText: '追加されませんでした' })
    .waitFor();
  assert.equal(await cards.count(), 1);

  page.once('dialog', (dialog) => dialog.accept());
  await input.setInputFiles({
    name: 'old-library.jsonl',
    mimeType: 'application/x-ndjson',
    buffer: backup(),
  });
  await modal.locator('.import-result').filter({ hasText: '追加 5件、本文復元 1件、スキップ 0件' }).waitFor();
  await cards.nth(samples.length - 1).waitFor();
  await close();
  await page.reload();
  await cards.nth(samples.length - 1).waitFor();
  assert.equal(await cards.count(), samples.length);

  const fallback = cards.filter({ hasText: photo.title });
  await fallback.locator('a.original-link[href="' + photo.url + '"]').waitFor();
  assert.equal(await fallback.locator('.instagram-open, iframe').count(), 0);
  // 埋め込みを許可していた動画も元のカードで開ける。表示枠や有効化ボタンは作らない。
  const restored = cards.filter({ hasText: clip.title });
  await restored.locator('a.original-link[href="' + clip.url + '"]').waitFor();
  assert.equal(await restored.locator('truefav-preview, .embed-open, iframe').count(), 0);
  await restored.locator('.card-detail-open').click();
  await page.locator('dialog.card-detail[open]').waitFor();
  assert.equal(await modal.locator('truefav-preview, .embed-open, iframe').count(), 0);
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  console.log('PASS: saved YouTube link in list and detail with the embedding plugin removed.');
  console.log('PASS: replaced migration reader, restored card without its presentation plugin.');

  // 自動取得できないサービスでも、保存してあった表示名・操作・メモで検索できる。
  const search = page.getByRole('searchbox');
  await search.fill('段々畑');
  await page.locator('.search-empty').waitFor();
  assert.equal(await cards.count(), 0);
  for (const [query, name] of [
    ['旅の記録 街角の写真家', x.author.name],
    ['港の案内人 雪明かり セーブ', tiktok.authorOverride],
    ['山の記者 @ridge retired', retired.social.author.name],
  ]) {
    await search.fill(query);
    await cards.locator('.author-name').filter({ hasText: name }).waitFor();
    assert.equal(await cards.count(), 1, query);
  }
  await search.fill('');
  await cards.nth(samples.length - 1).waitFor();

  // 同じひな形がサイドバーでは全件、選択欄では選択中のカードだけを集計する。
  assert.equal(await page.locator('.link-nav').count(), 0);
  await page.locator('.main-nav .sources-nav').click();
  const summary = modal.locator('.dialog-body p');
  assert.deepEqual((await summary.allTextContents()).sort(), [
    'guide.example.org · 1',
    'instagram.com · 1',
    'old.example.org · 1',
    'tiktok.com · 1',
    'x.com · 1',
    'youtube.com · 1',
  ]);
  await close();
  await cards.filter({ hasText: tiktok.authorOverride }).getByRole('checkbox').check();
  assert.equal(await page.locator('.batch-bar button[aria-label="リンク確認"]').count(), 0);
  await page.locator('.batch-bar button[aria-label="保存元サイト"]').click();
  assert.deepEqual(await summary.allTextContents(), ['tiktok.com · 1']);
  await close();

  // 再出力したファイルの内容も検査する。ブラウザの一時ダウンロードはプロファイルと一緒に破棄する。
  await page.locator('.settings-button').click();
  await modal.locator('#settings-tab-data').click();
  // 全文検索を使えない構成でも、元の本文とその検証用ハッシュを欠落させない。
  await modal.getByRole('button', { name: '検索用の本文をすべて削除' }).waitFor();
  await modal.getByText('検索用の本文をすべて削除', { exact: true }).click();
  await modal.getByText(/同期先とほかの端末にも反映/).waitFor();
  await modal.getByRole('button', { name: 'キャンセル' }).click();
  await page.locator('.settings-button').click();
  await modal.locator('#settings-tab-data').click();
  const [archive] = await Promise.all([
    page.waitForEvent('download'),
    modal.getByRole('button', { name: '本文を含めてバックアップ' }).click(),
  ]);
  const rows = (await readFile(await archive.path(), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(rows.at(-1).articles, 1);
  assert.deepEqual(rows.find((row) => row.post?.id === guide.id)?.article, article);
  console.log('PASS: reduced modules, regular cards, article retention and manual JSONL round trip.');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    modal.getByRole('button', { name: 'JSONで書き出す', exact: true }).click(),
  ]);
  const { posts } = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(posts.length, samples.length);
  assert.equal(posts.find((post) => post.id === guide.id)?.title, '手動で追加した記事');
  for (const original of [x, tiktok, retired, photo, clip]) {
    const saved = posts.find((item) => item.id === original.id);
    assert.ok(saved);
    for (const field of [
      'url',
      'source',
      'author',
      'authorOverride',
      'social',
      'memo',
      'text',
      'tags',
      'pageImage',
    ])
      assert.deepEqual(saved[field], original[field], original.id + ' ' + field);
  }
  // 追加したSNSで、連携前には保存せず、連携後のボタンだけが保存されることを確認。
  await close();
  const site = await context.newPage();
  site.on('pageerror', (error) => errors.push(error.message));
  await site.route('https://social.example/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><main><article><button data-favorite aria-pressed="false" onclick="this.ariaPressed=\'true\'">お気に入り</button></article></main>',
    }),
  );
  const url = 'https://social.example/posts/42';
  await site.goto(url);
  await site.getByRole('button').click();
  await site.waitForTimeout(900);
  assert.equal(await cards.count(), samples.length);
  await page.locator('.settings-button').click();
  await modal.locator('#settings-tab-social').click();
  await modal.getByLabel(/保存前に内容を確認/).uncheck();
  await page.getByText('設定を保存しました').waitFor();
  await modal.getByLabel('Exampleと連携', { exact: true }).check();
  await page.getByText('Exampleの連携を開始しました').waitFor();
  await close();
  await site.reload();
  await site.waitForTimeout(600);
  await site.getByRole('button').click();
  await page
    .locator('.post-card')
    .filter({ hasText: 'Example · いいね' })
    .locator('a.original-link[href="' + url + '"]')
    .waitFor();
  assert.equal(await cards.count(), samples.length + 1);
  console.log('PASS: newly registered example site captures an opted-in action.');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: reduced SNS/cloud list, manual save, JSONL restore, search, replacement feature, JSON export.',
  );
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
