import assert from 'node:assert/strict';
import test from 'node:test';
import { cardDisplay } from '../src/lib/card-display';
import { Window } from 'happy-dom';
import { externalCardUrl, shareableCardLink, singleBodyLink } from '../src/lib/card-external';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { noteUrl } from '../src/lib/note-url';
import type { Bookmark, Post } from '../src/lib/types';

const body = 'https://example.org/read?a=1&b=2#part';
const original = 'https://x.com/example/status/31415';
const post: Post = {
  id: '31415',
  url: original,
  kind: 'post',
  text: '  ' + body + '\n',
  author: { name: '', handle: 'example' },
  source: 'like',
  postedAt: null,
  links: [body],
  media: [],
  tags: ['private'],
  memo: '自分だけのメモ',
  savedAt: '',
  updatedAt: '',
};
const note: Bookmark = {
  kind: 'bookmark',
  id: 'memo',
  title: '',
  text: '',
  memo: body,
  tags: [],
  url: noteUrl('87654321-0000-4000-8000-000000000000'),
  savedAt: '',
  updatedAt: '',
};

test('本文を開く操作と元の投稿・ページのURLだけをコピーする操作を区別する', () => {
  assert.equal(singleBodyLink(post), body);
  assert.equal(shareableCardLink(post), original);
  const page = { ...note, url: 'http://example.com/path', text: body };
  assert.equal(singleBodyLink(page), body);
  assert.equal(shareableCardLink(page), page.url);
  const shortened = { ...post, text: 'example…', textLinks: [{ start: 0, end: 8, url: body }] };
  assert.equal(singleBodyLink(shortened), body);
  assert.equal(singleBodyLink({ ...shortened, text: 'example… ほか' }), undefined);
  assert.equal(shareableCardLink({ ...post, deletedAt: 'deleted' }), undefined);
});

test('単独メモの本文がURLだけの場合は、内部キーを含めずURLをコピーできる', () => {
  assert.equal(singleBodyLink(note), body);
  assert.equal(shareableCardLink(note), body);
  assert.equal(shareableCardLink({ ...note, memo: ' <' + body + '>\n' }), body);
  for (const memo of [
    '説明 ' + body,
    body + ' 続き',
    body + '\n' + body,
    body + '、' + body,
    body + '…',
    '[[' + body + ']]',
    '[[別のメモ]]',
    '`' + body + '`',
  ]) {
    assert.equal(shareableCardLink({ ...note, memo }), undefined);
  }
});

test('資格情報・内部キー・ファイルの共有リンクを外部コピーに出さない', () => {
  for (const value of [
    note.url,
    'https://files.truefav.invalid/dropbox/secret',
    'https://files.truefav.invalid./local',
    'javascript:alert(1)',
    'file:///secret',
    'https://user:pass@example.com/',
    'https://example.com/\u202efoo',
    'https://example.com/x\\y',
    'https://exam\nple.com/',
  ]) {
    assert.equal(externalCardUrl(value), undefined);
    assert.equal(shareableCardLink({ ...note, memo: value }), undefined);
  }
  const file = 'https://www.dropbox.com/scl/fi/files/paper.pdf?rlkey=private';
  assert.equal(shareableCardLink({ ...note, url: file, text: body }), undefined);
  assert.equal(shareableCardLink({ ...note, memo: file }), undefined);
  assert.equal(
    shareableCardLink({ ...note, url: body, fileCloudUrl: file, file: { name: 'a', size: 0, modified: 0 } }),
    undefined,
  );
});

test('投稿の詳細だけで元の短縮URLも選べる。コピーを拒否されても選択したURLだけを表示する', async (t) => {
  const win = new Window();
  const language = currentLanguage();
  const copied: string[] = [];
  const clipboard = {
    async writeText(text: string) {
      copied.push(text);
      throw new Error('Clipboard unavailable');
    },
  };
  for (const [key, value] of Object.entries({ document: win.document, navigator: { clipboard } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => {
    setLanguage(language);
    return win.happyDOM.close();
  });
  const { appendDetailCopyButtons, copyUrlButton } = await import('../src/ui/copy-card-link');
  const link = {
    ...note,
    url: 'https://www.tiktok.com/@artist/video/1234567890123456789',
    originalShortUrl: 'https://vt.tiktok.com/ZTest123/',
  };
  const tools = document.createElement('div');
  document.body.append(tools);
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    setLanguage(lang);
    tools.replaceChildren();
    appendDetailCopyButtons(tools, link);
    const labels = Array.from(tools.querySelectorAll('button'), (button) => button.textContent);
    assert.equal(labels.length, 2);
    assert.notEqual(labels[0], labels[1]);
  }
  assert.deepEqual(copied, []);
  for (const [selector, expected] of [
    ['.copy-short-url', link.originalShortUrl],
    ['.copy-url', link.url],
  ]) {
    tools.querySelector<HTMLButtonElement>(selector)!.click();
    await Promise.resolve();
    assert.equal(copied.at(-1), expected);
    assert.equal(tools.querySelectorAll('input').length, 1);
    assert.equal(tools.querySelector('input')!.value, expected);
  }
  assert.ok(copyUrlButton(link, true)?.matches('.copy-url:not(.copy-short-url)'));
  for (const card of [
    { ...link, originalShortUrl: undefined },
    { ...link, originalShortUrl: 'https://vt.tiktok.com.example/ZTest123/' },
    { ...link, url: note.url },
    { ...link, deletedAt: 'deleted' },
    { ...link, trashedAt: 'trashed' },
    { ...link, purged: true as const },
    { ...link, file: { name: 'a', size: 0, modified: 0 } },
    post,
  ]) {
    tools.replaceChildren();
    appendDetailCopyButtons(tools, card);
    assert.equal(tools.querySelector('.copy-short-url'), null);
  }
});

test('各版の一覧と詳細で元のURL・投稿内の別リンク・無題メモを区別する', () => {
  const page = { ...note, url: original, text: original, title: original };
  assert.equal(cardDisplay(page).titleIsUrl, true);
  assert.equal(cardDisplay(page).repeatedLink, true);
  assert.equal(cardDisplay(post).repeatedLink, false);
  assert.equal(cardDisplay(post).bodyLink, body);
  assert.equal(cardDisplay(note).headline, '');
  assert.equal(cardDisplay(note).bodyLink, body);
  assert.equal(cardDisplay(note).repeatedLink, false);
});
