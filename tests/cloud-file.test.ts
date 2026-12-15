import assert from 'node:assert/strict';
import test from 'node:test';
import { cloudFileTitle, cloudPreviewUrl } from '../src/lib/cloud-file';
import { describeFile } from '../src/lib/file-card';
import { fileLink } from '../src/lib/file-links';
import type { Bookmark } from '../src/lib/types';

const drive = 'https://drive.google.com/file/d/file-ID-1/view?usp=sharing&resourcekey=private-key';
const sheets = 'https://docs.google.com/spreadsheets/u/1/d/sheet-ID/edit?usp=sharing#gid=42';
const dropbox = 'https://www.dropbox.com/scl/fi/opaque-id/route.PDF?rlkey=private%2Bkey&dl=1';
const oneDrive = 'https://1drv.ms/x/s!opaque-id?e=private-key';

function card(url: string, title: string) {
  return Object.freeze({ kind: 'bookmark', url, title }) as Bookmark;
}

test('タブ名は保存先のサービス名だけを取り除き、URL上のファイル名を優先する', () => {
  assert.equal(cloudFileTitle(drive, '調査 - 第2版.PDF - Google ドライブ'), '調査 - 第2版.PDF');
  assert.equal(cloudFileTitle(drive, '地図.jpg – Google Drive'), '地図.jpg');
  assert.equal(cloudFileTitle(drive, 'Dropboxを使う - Google Drive'), 'Dropboxを使う');
  assert.equal(cloudFileTitle(drive, '事例 - Dropbox'), '事例 - Dropbox');
  assert.equal(cloudFileTitle(drive, 'Google Drive'), '');
  assert.equal(cloudFileTitle(drive), '');
  assert.equal(cloudFileTitle(sheets, '今年度予算 - Google スプレッドシート'), '今年度予算');
  assert.equal(cloudFileTitle(oneDrive, '交通費.xlsx - Microsoft OneDrive'), '交通費.xlsx');
  assert.equal(cloudFileTitle(dropbox, 'Dropbox'), 'route.PDF');
  assert.equal(cloudFileTitle('https://example.org/item', '資料.pdf'), '');
});

test('古いカードのタブ名も表示時に判定し、編集したタイトルと元のURLを保持する', () => {
  const page = card(drive, '古地図.PDF - Google Drive');
  const info = describeFile(page)!;
  assert.equal(info.name, '古地図.PDF');
  assert.equal(info.title, '古地図.PDF');
  assert.equal(info.type, 'pdf');
  assert.equal(info.label, 'PDF');
  assert.equal(page.title, '古地図.PDF - Google Drive');
  assert.equal(page.url, drive);
  assert.equal(describeFile(card(drive, '地図.png'))?.type, 'image');
  assert.equal(describeFile(card(sheets, '経費.pdf'))?.type, 'sheet');
  const custom = describeFile(card(dropbox, '集合場所'))!;
  assert.equal(custom.title, '集合場所');
  assert.equal(custom.name, 'route.PDF');
});

test('URL、キー、ファイルIDが混ざった一時的なタブ名は表示名や形式の根拠にしない', () => {
  for (const title of [
    drive,
    drive + ' - Google Drive',
    '共有 ' + drive,
    'https://other.example.org/private.pdf',
    'https%3A%2F%2Fother.example.org%2Fprivate.pdf',
    'drive.google.com/file/d/file-ID-1/view',
    'file-ID-1 - Google Drive',
    'private-key.pdf - Google Drive',
    'resourcekey=private-key',
    '資料\u202efdp.exe',
  ]) {
    assert.equal(cloudFileTitle(drive, title), '');
    const info = describeFile(card(drive, title))!;
    assert.equal(info.type, 'other');
    assert.equal(info.name, undefined);
    assert.equal(info.title, info.source + ' · ' + info.format);
  }
  assert.equal(cloudFileTitle(oneDrive, 'opaque-id - OneDrive'), '');
  assert.equal(cloudFileTitle(oneDrive, 's!opaque-id - OneDrive'), '');
});

test('Drive・Sheetsの閲覧用リンクは元の共有キーやページ位置を維持する', () => {
  assert.equal(cloudPreviewUrl(drive), drive.replace('/view?', '/preview?'));
  assert.equal(cloudPreviewUrl(sheets), sheets.replace('/edit?', '/preview?'));
  const direct = 'https://drive.google.com/uc?id=abc_123&export=download&resourcekey=key&confirm=private';
  assert.equal(cloudPreviewUrl(direct), 'https://drive.google.com/file/d/abc_123/preview?resourcekey=key');
  const page = card(drive, '地図.pdf');
  assert.ok(cloudPreviewUrl(page.url));
  assert.equal(page.url, drive);
  assert.equal(fileLink(page.url)?.type, 'other');
});

test('Dropboxの直接ダウンロード指定だけを通常の閲覧に切り替える', () => {
  assert.equal(cloudPreviewUrl(dropbox), dropbox.replace('dl=1', 'dl=0'));
  assert.equal(cloudPreviewUrl(dropbox.replace('dl=1', 'raw=1')), dropbox.replace('dl=1', 'dl=0'));
  assert.equal(cloudPreviewUrl(dropbox.replace('dl=1', 'dl=0')), undefined);
});

test('曖昧なリンク、配信元の変更、既に閲覧用の画面にはプレビューを提案しない', () => {
  for (const url of [
    oneDrive,
    'https://onedrive.live.com/download?resid=ABC!123',
    'https://drive.google.com/drive/folders/folder-id',
    'https://drive.google.com/uc?id=first&id=second',
    'https://drive.google.com/file/d/abc/preview',
    'https://drive.usercontent.google.com/download?id=abc',
    'https://docs.google.com/document/d/e/pub-id/pub',
    'https://docs.google.com/document/d/item/copy',
    'https://dl.dropboxusercontent.com/s/id/item.pdf?dl=1',
    'https://www.dropbox.com/scl/fo/key/folder?dl=1',
    'https://user@drive.google.com/file/d/id/view',
    'https://drive.google.com.example.org/file/d/id/view',
    'https://files.truefav.invalid/01234567-abcd-4abc-8123-0123456789ab',
    'not a URL',
  ])
    assert.equal(cloudPreviewUrl(url), undefined, url);
});
