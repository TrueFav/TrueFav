import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { csvFormat } from '../src/integrations/formats/csv';
import { jsonFormat } from '../src/integrations/formats/json';
import { createBookmark } from '../src/lib/bookmark';
import { domainTag } from '../src/lib/domain-tags';
import { describeFile, fileSize } from '../src/lib/file-card';
import { canShareCard } from '../src/lib/mcp-scope';
import { dropboxReference, dropboxReferenceId, fileLink, isFileService } from '../src/lib/file-links';
import { checkTarget } from '../src/lib/link-check';
import { bookmarkKind, filterPosts, searchText } from '../src/lib/query';
import { listRevisitSites, revisitTarget, setRevisitSite } from '../src/lib/repository';
import { normalizeBookmark, normalizePost } from '../src/lib/validation';

const dropbox =
  'https://www.dropbox.com/scl/fi/test/' +
  encodeURIComponent('旅の地図.pdf') +
  '?rlkey=fixture%2B&dl=0#page=4';
const privateFile = dropboxReference('id:Private_Example-ID');
const drive = 'https://docs.google.com/spreadsheets/d/fixture/edit#gid=42';
const local = 'https://files.truefav.invalid/01234567-abcd-4abc-8123-0123456789ab';
const file = { name: '旅程, "まとめ".xlsx', size: 4096, modified: 1700000000000, sha256: 'd'.repeat(64) };
const blank = { text: '', title: '' };

test('共有URLを保持し、タイトルを変えた後もファイル名・種類・サービスで検索できる', async () => {
  const first = await createBookmark({ ...blank, url: dropbox });
  assert.equal(first.url, dropbox);
  assert.equal(first.title, '旅の地図.pdf');
  const saved = { ...first, title: '集合場所' };
  const sheet = await createBookmark({ ...blank, url: drive });
  const page = await createBookmark({ ...blank, url: 'https://example.org/guide.pdf' });
  const posts = [saved, sheet, page];
  assert.equal(describeFile(sheet)?.title, 'Google Drive · 表計算');
  assert.equal(describeFile(saved)?.title, '集合場所');
  assert.equal(describeFile({ ...first, title: new URL(dropbox).hostname })?.title, '旅の地図.pdf');
  assert.equal(bookmarkKind(page), undefined);
  assert.deepEqual(filterPosts(posts, { kind: 'files', text: '地図 pdf Dropbox' }), [saved]);
  assert.deepEqual(filterPosts(posts, { kind: 'files', text: '表計算 drive' }), [sheet]);
  const indexes = new Set([sheet.id]);
  assert.deepEqual(filterPosts(posts, { kind: 'articles' }, undefined, indexes), [sheet]);
  assert.equal(filterPosts(posts, { kind: 'files' }, undefined, indexes).length, 2);
});

test('ファイルか不明なリンクも定期確認と再訪時の本文取得から外す', async () => {
  const folder = 'https://drive.google.com/drive/folders/fixture';
  assert.equal(fileLink(folder), undefined);
  assert.equal(fileLink('https://drive.google.com/open?id=fixture'), undefined);
  assert.equal(isFileService('https://drive.google.com.example.org/'), false);
  for (const url of [
    drive,
    dropbox,
    privateFile,
    folder,
    'https://drive.usercontent.google.com/download?id=abc',
    'https://1drv.ms/f/s!abc',
    'https://dropbox.com/sh/abc',
    local,
  ]) {
    assert.equal(isFileService(url), true);
    assert.equal(checkTarget(url, true), undefined);
    await setRevisitSite(new URL(url).origin, true);
    assert.equal(await revisitTarget(url), undefined);
  }
  assert.deepEqual(await listRevisitSites(), []);
  assert.equal(checkTarget(local), undefined);
});

test('端末用の識別URLをサイトタグや検索語にせず、ファイルの情報を検索する', async () => {
  const saved = await createBookmark({ ...blank, url: local, file, title: '旅行ノート' });
  assert.equal(domainTag(saved.url), '');
  assert.equal(describeFile(saved)?.type, 'sheet');
  assert.equal(describeFile(saved)?.label, 'XLSX');
  assert.equal(fileSize(file.size), '4 KiB');
  assert.equal(fileSize(0), '0 B');
  assert.doesNotMatch(searchText(saved), /truefav\.invalid|01234567|dddddddd/);
  assert.deepEqual(filterPosts([saved], { kind: 'files', text: '旅行 旅程 xlsx' }), [saved]);
});

test('Dropboxの原本IDは検索語・外部サイト・AI共有の対象にしない', async () => {
  const post = await createBookmark({ ...blank, url: privateFile, title: '旅の手引き.pdf' });
  assert.equal(dropboxReferenceId(post.url), 'id:Private_Example-ID');
  assert.equal(dropboxReferenceId(post.url + '?raw=1'), undefined);
  assert.equal(dropboxReferenceId(dropbox), undefined);
  assert.equal(domainTag(post.url), '');
  assert.equal(bookmarkKind(post), 'files');
  assert.doesNotMatch(searchText(post), /truefav\.invalid|private_example/i);
  assert.deepEqual(filterPosts([post], { kind: 'files', text: '旅の手引き Dropbox' }), [post]);
  assert.equal(canShareCard(post, true, true), false);
  assert.equal(canShareCard(await createBookmark({ ...blank, url: dropbox }), true), true);
});

test('CSVとJSONで端末ファイルの情報・Dropboxの原本参照・共有URLを復元できる', async () => {
  const posts = [
    await createBookmark({ ...blank, url: local, file, memo: '旅の記録' }),
    await createBookmark({ ...blank, url: dropbox }),
    await createBookmark({ ...blank, url: privateFile, title: '旅の手引き.pdf' }),
    await createBookmark({ ...blank, url: 'https://example.net/guide' }),
  ];
  for (const format of [csvFormat, jsonFormat]) {
    const restored = format.decode(format.encode(posts)).map(normalizePost);
    assert.deepEqual(restored, posts);
  }
});

test('外部URLに付いた端末ファイル情報や不正な名前と照合値を拒否し、パスと権限を持ち込まない', () => {
  const input = { ...blank, url: local, file };
  assert.throws(() => normalizeBookmark({ ...input, url: drive }));
  for (const invalid of [
    { name: '../file' },
    { name: 'C:\\file' },
    { name: '\u202efdp.exe' },
    { name: '..' },
    { size: -1 },
    { size: Number.MAX_SAFE_INTEGER + 1 },
    { modified: NaN },
    { modified: 1e16 },
    { sha256: 'invalid' },
  ])
    assert.throws(() => normalizeBookmark({ ...input, file: { ...file, ...invalid } }));
  const restored = normalizeBookmark({
    ...input,
    file: { ...file, path: 'path', handle: {}, data: 'private' },
  });
  assert.deepEqual(restored.file, file);
});
