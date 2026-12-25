import assert from 'node:assert/strict';
import test from 'node:test';
import { appPlatform } from '../src/lib/app-platform';
import { settingsSections } from '../src/ui/settings-sections';
import { createBookmark } from '../src/lib/bookmark';
import { createNote } from '../src/lib/note';
import { cardHeading, cardSource } from '../src/lib/card-heading';

test('同じ設定項目を端末の対応範囲に絞り、許可されていない橋渡しに依存しない', () => {
  const web = appPlatform('web');
  const ext = appPlatform('extension');
  const mobile = appPlatform('android', { mobileBridge: true, cloudBridge: true });
  const phone = appPlatform('ios', { mobileBridge: true });
  const preview = appPlatform('mobile-preview', { mobileBridge: true, cloudBridge: true });
  assert.equal(ext.supports('socialCapture'), true);
  assert.equal(web.supports('browserSharing'), true);
  assert.equal(web.supports('socialCapture'), false);
  for (const user of [web, ext, mobile, phone]) assert(user.supports('socialFeeds'));
  for (const other of [
    preview,
    appPlatform('web', { demo: true }),
    appPlatform('extension', { profile: true }),
    appPlatform('android'),
    appPlatform('ios', { profile: true, mobileBridge: true }),
  ])
    assert.equal(other.supports('socialFeeds'), false);
  assert.equal(phone.supports('widgets'), true);
  assert.equal(phone.supports('quickWidget'), false);
  assert.equal(preview.supports('widgets'), false);
  assert.equal(preview.supports('cloudSync'), false);
  assert.equal(mobile.supports('quickWidget'), true);
  assert(mobile.supports('deviceNotifications'));
  for (const other of [
    web,
    ext,
    phone,
    preview,
    appPlatform('android'),
    appPlatform('android', { mobileBridge: true, profile: true }),
  ])
    assert(!other.supports('deviceNotifications'));
  assert.equal(mobile.supports('linkChecks'), true);
  assert.equal(phone.supports('linkChecks'), true);
  assert.equal(preview.supports('linkChecks'), false);
  assert.equal(mobile.supports('aiSettings'), true);
  assert.equal(phone.supports('multiSelect'), true);
  const separate = appPlatform('android', { profile: true, mobileBridge: true, cloudBridge: true });
  assert.equal(mobile.supports('fileHandoff'), true);
  for (const other of [
    web,
    ext,
    phone,
    preview,
    separate,
    appPlatform('android'),
    appPlatform('android', { demo: true, mobileBridge: true }),
  ]) {
    assert.equal(other.supports('fileHandoff'), false);
  }
  assert.equal(separate.supports('multiSelect'), true);
  assert.equal(separate.supports('profileSync'), true);
  assert.equal(appPlatform('ios', { profile: true, cloudBridge: true }).supports('profileSync'), true);
  assert.equal(preview.supports('profileSync'), false);
  assert.equal(phone.supports('profileSync'), false);
  assert.equal(appPlatform('web', { demo: true }).supports('profileSync'), false);
  for (const key of ['aiSettings', 'cloudSync', 'widgets', 'libraryPlugins', 'linkChecks'] as const)
    assert.equal(separate.supports(key), false);
  assert.equal(appPlatform('android').supports('widgets'), false);
  assert.deepEqual(
    settingsSections(web).map(([id]) => id),
    ['general', 'advanced', 'social', 'storage', 'ai', 'data'],
  );
  assert.deepEqual(
    settingsSections(mobile).map(([id]) => id),
    settingsSections(web)
      .map(([id]) => id)
      .filter((id) => id !== 'social'),
  );
  assert.deepEqual(
    settingsSections(phone).map(([id]) => id),
    ['general', 'advanced', 'ai', 'data'],
  );
  assert.deepEqual(
    settingsSections(separate).map(([id]) => id),
    ['general', 'advanced', 'data'],
  );
  for (const env of [{ demo: true }, { profile: true }]) {
    const isolated = appPlatform('extension', env);
    assert(!isolated.supports('libraryPlugins'));
    assert(!isolated.supports('cloudSync'));
  }
});

test('無題のメモは見出しを省き、端末内の選択肢だけで本文の先頭を使う', async () => {
  const note = await createNote({ title: '  ', memo: '\n  窓際の席\n2行目' });
  const heading = cardHeading(note);
  assert.equal(note.title, '');
  assert.equal(heading.headline, '');
  assert.equal(heading.title, '窓際の席');
  assert.equal(cardHeading({ ...note, title: 'メモ' }).headline, 'メモ');
  assert.equal(cardHeading({ ...note, title: 'My note' }).headline, 'My note');
  assert.equal(cardHeading({ ...note, memo: '😀'.repeat(95) }).title, '😀'.repeat(90));
  assert(!cardHeading({ ...note, memo: '' }).title.includes('truefav.invalid'));
});

test('表示にファイルの共有キーやメモの内部IDを使わず、元のカードを変更しない', async () => {
  const note = await createNote({ title: '散歩', memo: '窓際の席' });
  assert.equal(cardHeading(note).title, '散歩');
  assert(!cardSource(note).includes(note.url));
  const url = 'https://drive.google.com/file/d/abcdeFGHI1234567890/view?resourcekey=secret';
  const file = await createBookmark({ url, title: url, text: '', memo: '' });
  const original = structuredClone(file);
  assert.equal(cardSource(file), 'Google Drive');
  assert(!cardHeading(file).title.includes('secret'));
  assert.deepEqual(file, original);
  const page = await createBookmark({
    url: 'https://www.example.org/path',
    title: 'Museum',
    text: '',
    memo: '',
  });
  assert.equal(cardHeading(page).title, 'Museum');
  assert.equal(cardSource(page), 'example.org');
});
