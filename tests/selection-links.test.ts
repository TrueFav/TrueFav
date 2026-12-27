import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { appPlatform } from '../src/lib/app-platform';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { noteUrl } from '../src/lib/note-url';
import { androidShareLimit, formatSelectionLinks, selectionLinks } from '../src/lib/selection-links';
import type { Bookmark, Favorite, Post } from '../src/lib/types';

const page: Bookmark = {
  id: 'page',
  kind: 'bookmark',
  title: 'カフェ [駅前]',
  url: 'https://example.org/a(b)',
  text: 'private excerpt',
  memo: 'private memo',
  tags: ['private tag'],
  savedAt: '',
  updatedAt: '',
};
const post: Post = {
  id: 'post',
  kind: 'post',
  url: 'https://x.com/sample/status/123',
  author: { name: 'private author', handle: 'sample' },
  postedAt: null,
  media: [],
  links: [],
  source: 'manual',
  text: 'https://example.org/private',
  tags: [],
  savedAt: '',
  updatedAt: '',
};
const note: Bookmark = {
  ...page,
  id: 'note',
  url: noteUrl('87654321-0000-4000-8000-000000000000'),
  title: 'private title',
  memo: 'https://example.org/body',
};

test('一括コピーは選択順を保ち、元のリンクまたはURLだけのメモを使う', () => {
  const excluded: Favorite[] = [
    { ...note, id: 'text', memo: 'private memo' },
    { ...page, id: 'file', file: { name: 'private', size: 1, modified: 0 } },
    { ...page, id: 'cloud', url: 'https://www.dropbox.com/scl/fi/files/paper.pdf?rlkey=private' },
    { ...page, id: 'internal', url: 'https://files.truefav.invalid/local' },
    { ...page, id: 'deleted', deletedAt: 'deleted' },
    { ...page, id: 'trash', trashedAt: 'trashed' },
  ];
  const ids = new Set(['post', 'page', ...excluded.map((p) => p.id), 'note', 'missing']);
  const links = selectionLinks([page, note, ...excluded, post, { ...page, id: 'other' }], ids);
  assert.deepEqual(links, [
    { url: post.url, title: 'x.com' },
    { url: page.url, title: page.title },
    { url: note.memo, title: 'example.org' },
  ]);
  assert.equal(formatSelectionLinks(links, 'url'), [post.url, page.url, note.memo].join('\n'));
  assert.equal(
    formatSelectionLinks(links, 'title'),
    'x.com\n' + post.url + '\n\n' + page.title + '\n' + page.url + '\n\nexample.org\n' + note.memo,
  );
  assert.equal(
    formatSelectionLinks(links, 'markdown'),
    '- [x.com](' +
      post.url +
      ')\n- [カフェ \\[駅前\\]](https://example.org/a%28b%29)\n- [example.org](' +
      note.memo +
      ')',
  );
  assert.equal(formatSelectionLinks([], 'title'), '');
});

test('貼り付け先でタイトルが改行や別のMarkdownリンクになるのを防ぐ', () => {
  const [link] = selectionLinks([{ ...page, title: 'a\n](url) [b] \u202e' }], new Set(['page']));
  assert.equal(link.title, 'a ](url) [b]');
  assert.equal(
    formatSelectionLinks([link], 'markdown'),
    '- [a \\](url) \\[b\\]](https://example.org/a%28b%29)',
  );
});

test('リンクの共有先選択はAndroid本体の対応環境だけで表示する', () => {
  const native = { mobileBridge: true };
  assert(appPlatform('android', native).supports('linkHandoff'));
  for (const platform of [
    appPlatform('web'),
    appPlatform('extension'),
    appPlatform('android'),
    appPlatform('mobile-preview', native),
    appPlatform('ios', native),
    appPlatform('android', { ...native, profile: true }),
    appPlatform('android', { ...native, demo: true }),
  ])
    assert.equal(platform.supports('linkHandoff'), false);
});

test('共通画面はプレビューにある文字だけを操作時に渡す。コピー拒否時は手動選択、送信上限は全文を残す', async (t) => {
  const win = new Window();
  const copied: string[] = [];
  const shared: string[] = [];
  const clipboard = {
    async writeText(text: string) {
      copied.push(text);
      throw new Error('unavailable');
    },
  };
  for (const [name, value] of Object.entries({
    document: win.document,
    location: win.location,
    navigator: { clipboard },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const { library, selected } = await import('../src/ui/library-state');
  const { selectionLinksButton } = await import('../src/ui/selection-links');
  const { currentDialog } = await import('../src/ui/dialogs');
  currentDialog?.close();
  const old = { posts: library.posts, ids: [...selected], language: currentLanguage() };
  t.after(() => {
    setLanguage(old.language);
    library.posts = old.posts;
    selected.clear();
    for (const id of old.ids) selected.add(id);
    return win.happyDOM.close();
  });
  selected.clear();
  for (const item of [post, page]) selected.add(item.id);
  library.posts = [page, post];
  const open = (android: boolean) => {
    const button = selectionLinksButton({
      chooseApp: android
        ? async (text) => {
            shared.push(text);
            return true;
          }
        : undefined,
    });
    document.body.append(button);
    button.click();
    return document.querySelector<HTMLDialogElement>('dialog[open]')!;
  };
  const names = new Set<string>();
  for (const language of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    setLanguage(language);
    const web = open(false);
    names.add(web.querySelector('h2')!.textContent);
    assert.equal(web.querySelectorAll('.dialog-footer button').length, 1);
    assert.equal(web.querySelector('textarea')!.value, post.url + '\n' + page.url);
    web.close();
  }
  assert.equal(names.size, 5);
  const box = open(true);
  const preview = box.querySelector('textarea')!;
  const pick = box.querySelector('select')!;
  pick.value = 'title';
  pick.dispatchEvent(new win.Event('change') as unknown as Event);
  const expected = 'x.com\n' + post.url + '\n\n' + page.title + '\n' + page.url;
  assert.equal(preview.value, expected);
  assert.deepEqual(shared, []);
  assert.deepEqual(copied, []);
  const [copy, share] = box.querySelectorAll<HTMLButtonElement>('.dialog-footer button');
  share.click();
  await Promise.resolve();
  assert.deepEqual(shared, [expected]);
  copy.click();
  await Promise.resolve();
  assert.deepEqual(copied, [expected]);
  assert.equal(preview.selectionEnd, expected.length);
  box.close();
  library.posts = Array.from({ length: 50 }, (_, i) => ({
    ...page,
    id: String(i),
    url: page.url + 'a'.repeat(750),
  }));
  selected.clear();
  for (const p of library.posts) selected.add(p.id);
  const large = open(true);
  assert.ok(large.querySelector('textarea')!.value.length > androidShareLimit);
  assert.equal(large.querySelector<HTMLButtonElement>('button.secondary')!.disabled, true);
  assert.equal(large.querySelector<HTMLButtonElement>('button.primary')!.disabled, false);
  large.close();
});
