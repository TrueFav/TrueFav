import assert from 'node:assert/strict';
import test from 'node:test';
import { fileLink, fileType } from '../src/lib/file-links';

test('local file references accept only the UUID v4 and do not suggest a filename', () => {
  const base = 'https://files.truefav.invalid/';
  const id = '01234567-abcd-4abc-8123-0123456789ab';
  assert.deepEqual(fileLink(base + id), { provider: 'local', type: 'other' });
  for (const value of [
    base,
    base + 'file.pdf',
    base + id.replace('-4abc', '-5abc'),
    base + id.replace('-8123', '-0123'),
    base + id + '/',
    base + id + '?name=notes.txt',
    base + id + '#',
    base + 'other/../' + id,
    'file:///folder/notes.txt',
  ])
    assert.equal(fileLink(value), undefined, value);
});

test('Drive and Google editors identify individual files without exposing IDs as titles', () => {
  const cases = [
    ['drive.google.com/file/d/file_ID-1/view?usp=sharing', 'other'],
    ['drive.google.com/file/u/0/d/file_ID-1/preview', 'other'],
    ['drive.google.com/uc?export=download&id=file_ID-1', 'other'],
    ['drive.usercontent.google.com/download?id=file_ID-1&export=download', 'other'],
    ['docs.google.com/document/d/doc_id/edit?tab=t.0', 'document'],
    ['docs.google.com/spreadsheets/u/2/d/sheet_id/edit#gid=1', 'sheet'],
    ['docs.google.com/presentation/d/slide_id/present', 'slides'],
    ['docs.google.com/document/d/e/published-id/pub', 'document'],
  ];
  for (const [url, type] of cases) assert.deepEqual(fileLink('https://' + url), { provider: 'drive', type });
});

test('Dropbox shows only the decoded filename, excluding the sharing key, query and fragment', () => {
  const link = 'https://www.dropbox.com/scl/fi/opaque-key/';
  assert.deepEqual(fileLink(link + '%E8%B3%87%E6%96%99%20A+B.PDF?rlkey=private&dl=0#page=1'), {
    provider: 'dropbox',
    name: '資料 A+B.PDF',
    extension: 'pdf',
    type: 'pdf',
  });
  assert.deepEqual(fileLink('https://dropbox.com/s/file-key/README?name=hidden.pdf'), {
    provider: 'dropbox',
    name: 'README',
    type: 'other',
  });
  assert.deepEqual(fileLink('https://dl.dropboxusercontent.com/s/file-key/画像.avif'), {
    provider: 'dropbox',
    name: '画像.avif',
    extension: 'avif',
    type: 'image',
  });
  assert.deepEqual(fileLink(link + 'archive.data'), {
    provider: 'dropbox',
    name: 'archive.data',
    extension: 'data',
    type: 'other',
  });
});

test('a shared link still identifies a file when its apparent name repeats a private key', () => {
  const base = 'https://www.dropbox.com/scl/fi/private-id/';
  for (const tail of ['private-id', 'private-id.pdf', 'my-key.pdf?rlkey=my-key', 'rlkey=private']) {
    const link = fileLink(base + tail);
    assert.equal(link?.provider, 'dropbox');
    assert.equal(link?.name, undefined);
  }
});

test('OneDrive recognizes file viewers and typed sharing links without using the sharing key', () => {
  const cases = [
    ['onedrive.live.com/view.aspx?resid=ABC%21123&authkey=hidden', 'other'],
    ['onedrive.live.com/download?id=ABC!123', 'other'],
    ['onedrive.live.com/?cid=ABC&id=ABC!123&o=OneUp', 'other'],
    ['1drv.ms/x/s!ABCD_efgh-123?e=hidden', 'sheet'],
    ['1drv.ms/b/c/example/opaque-key?e=hidden', 'pdf'],
    ['onedrive.live.com/:p:/g/personal/account/token', 'slides'],
    ['team-my.sharepoint.com/:w:/g/personal/account/token?e=hidden', 'document'],
  ];
  for (const [url, type] of cases)
    assert.deepEqual(fileLink('https://' + url), { provider: 'onedrive', type });
});

test('OneDrive displays a filename only when the link contains an explicit file path', () => {
  const base = 'https://team-my.sharepoint.com/:x:/';
  assert.deepEqual(fileLink(base + 'r/personal/account/Documents/予算%202026.XLSX?d=private'), {
    provider: 'onedrive',
    name: '予算 2026.XLSX',
    extension: 'xlsx',
    type: 'sheet',
  });
  assert.deepEqual(fileLink(base + 'r/personal/account/_layouts/15/Doc.aspx?sourcedoc=private'), {
    provider: 'onedrive',
    type: 'sheet',
  });
  assert.deepEqual(fileLink(base + 'g/personal/account/opaque.key'), { provider: 'onedrive', type: 'sheet' });
});

test('home pages, folders, ambiguous IDs and untyped short links stay ordinary bookmarks', () => {
  for (const value of [
    'drive.google.com/drive/u/0/home',
    'drive.google.com/drive/folders/folder-ID',
    'drive.google.com/open?id=maybe-folder',
    'drive.google.com/file/d/',
    'docs.google.com/document/u/0/',
    'www.dropbox.com/home/report.pdf',
    'www.dropbox.com/sh/key/report.pdf',
    'www.dropbox.com/scl/fo/key/folder.pdf',
    'www.dropbox.com/scl/fi/key/',
    'onedrive.live.com/?id=ABC!123',
    'onedrive.live.com/?cid=ABC',
    '1drv.ms/f/s!folder',
    '1drv.ms/s!maybe-folder',
    '1drv.ms/w/',
    'team.sharepoint.com/:f:/s/team/folder',
    'example.org/file.pdf',
  ])
    assert.equal(fileLink('https://' + value), undefined, value);
});

test('reject credentials, lookalike hosts, malformed paths and misleading filenames', () => {
  for (const value of [
    'http://drive.google.com/file/d/abc/view',
    'https://name:pass@drive.google.com/file/d/abc/view',
    'https://www.dropbox.com@evil.test/s/key/name.jpg',
    'https://evil.test@www.dropbox.com/s/key/name.jpg',
    'https://www.dropbox.com:8080/s/key/name.jpg',
    'https://www.dropbox.com.example.org/s/key/name.jpg',
    'https://www.dropbox.com./s/key/name.jpg',
    'https://www.%64ropbox.com/s/key/name.jpg',
    'https://notsharepoint.com/:w:/g/personal/account/token',
    'https://1drv.ms.example.org/x/s!key',
    'https://drive.google.com/folders/%2e%2e/file/d/abc',
    'https://www.dropbox.com/s/key/folder%2Fname.pdf',
    'https://www.dropbox.com/s/key/%5Cname.pdf',
    'https://www.dropbox.com/s/key/bad%00name.pdf',
    'https://www.dropbox.com/s/key/name.pdf%0A',
    'https://www.dropbox.com/s/key/bad%E2%80%AEname.pdf',
    'https://www.dropbox.com/s/key/%E3%81.pdf',
    'https://www.dropbox.com/s/key/%.pdf',
    'not a URL',
  ])
    assert.equal(fileLink(value), undefined, value);
});

test('file type uses only the final extension, ignoring case', () => {
  const cases = [
    ['資料.PdF', 'pdf'],
    ['photo.JPEG', 'image'],
    ['見積.docx', 'document'],
    ['table.csv', 'sheet'],
    ['slides.pptx', 'slides'],
    ['README.md', 'text'],
    ['music.m4a', 'audio'],
    ['clip.webm', 'video'],
    ['backup.tar.gz', 'archive'],
    ['report.pdf.exe', 'other'],
    ['.pdf', 'other'],
    ['constructor', 'other'],
    ['file.', 'other'],
  ];
  for (const [name, type] of cases) assert.equal(fileType(name), type, name);
});
