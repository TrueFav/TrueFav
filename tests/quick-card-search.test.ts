import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { detailVisit } from '../src/lib/library-visit';
import { noteUrl } from '../src/lib/note-url';
import { setCardPin } from '../src/lib/pins';
import { profileLinks } from '../src/lib/profile-search';
import { searchFilterKey } from '../src/lib/quick-search';
import { quickLinks, searchSuggestions } from '../src/lib/quick-search-results';
import { removePosts, saveNote, savePost } from '../src/lib/repository';
import type { Bookmark, CapturedPost } from '../src/lib/types';

const capture: CapturedPost = {
  kind: 'post',
  id: '234000000019',
  url: 'https://x.com/example/status/234000000019',
  author: { name: '観測係', handle: 'example' },
  source: 'like',
  text: '日誌の続き。'.repeat(40) + '流星群の観測は明日です。',
  media: [],
  links: [],
  postedAt: null,
};

test('本体のクイック検索ではサイドバーの絞り込みにかかわらずメモの題名・本文とXの本文を探す', async (t) => {
  const pinned = await saveNote({ title: '旅行の予定', memo: '行き先' });
  const note = await saveNote({ title: '旅行の持ち物', memo: '折り畳み傘' });
  const untitled = await saveNote({ memo: '切符の予約\n往復料金を確認' });
  const post = await savePost(capture);
  await setCardPin(pinned.id, true);
  t.after(async () => {
    await removePosts([pinned.id, note.id, untitled.id, post.id]);
  });

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settings: Record<string, unknown> = {};
  const api = { storage: { local: { get: async () => settings } } } as unknown as typeof chrome;
  const source = { active: true, incognito: false, id: 1 } as chrome.tabs.Tab;
  const expected = { url: '', title: note.title, detail: detailVisit(note) };
  for (const filter of [
    undefined,
    { mode: 'bookmarks', tags: ['未使用'] },
    { mode: 'social', network: 'pixiv' },
  ]) {
    settings[searchFilterKey] = filter;
    assert.deepEqual(await quickLinks(api, '持ち物', 6, true), [expected]);
    assert.deepEqual(await searchSuggestions(api, '折り畳み傘', source, true), [expected]);
    assert.deepEqual(await quickLinks(api, '往復料金', 6, true), [
      { url: '', title: '切符の予約', detail: detailVisit(untitled) },
    ]);
    // URLが空でも異なるメモを統合せず、ピン留めしたものを先に選べる。
    assert.deepEqual(await searchSuggestions(api, '旅行', source, true), [
      { url: '', title: pinned.title, detail: detailVisit(pinned) },
      expected,
    ]);
    const links = await quickLinks(api, '流星群', 6, true);
    assert.equal(links.length, 1);
    assert.equal(links[0].url, post.url);
    assert.deepEqual(links[0].detail, detailVisit(post));
    assert.match(links[0].title, /観測係.*流星群/);
    assert.deepEqual(await searchSuggestions(api, '流星群', source, true), links);
    assert.deepEqual(await quickLinks(api, '流星群'), []);
  }

  // 同じ一覧のキャッシュを使う外部向け候補にはメモ・本文抜粋・内部IDを出さない。
  settings[searchFilterKey] = { mode: 'all' };
  assert.deepEqual(await quickLinks(api, '旅行'), []);
  assert.deepEqual(await searchSuggestions(api, '往復料金', source, false), []);
  assert.deepEqual(await searchSuggestions(api, '流星群', source), [
    { url: post.url, title: post.author.name },
  ]);
  t.mock.timers.tick(30000);
  t.mock.timers.reset();
});

test('追加プロファイルでも通常のメモとXを探し、今日のメモ・ゴミ箱・削除済みはピン留めでも含めない', () => {
  const stamp = '2026-12-01T00:00:00.000Z';
  function makeNote(id: string, extra: Partial<Bookmark> = {}): Bookmark {
    return {
      kind: 'bookmark',
      id,
      url: noteUrl(crypto.randomUUID()),
      savedAt: stamp,
      updatedAt: stamp,
      title: '天体観測',
      memo: '望遠鏡の準備',
      tags: ['非公開のタグ'],
      text: '',
      ...extra,
    };
  }
  const visible = makeNote('visible');
  const hidden = [
    makeNote('journal', { daily: { journal: '2026-12-01' } }),
    makeNote('trash', { trashedAt: stamp }),
    makeNote('deleted', { deletedAt: stamp }),
    makeNote('purged', { purged: true }),
  ];
  const pins = hidden.map((item) => item.id);
  const post = { ...capture, tags: [], savedAt: stamp, updatedAt: stamp };
  const posts = [...hidden, visible, post];
  for (const text of ['天体観測', '望遠鏡']) {
    const query = { mode: 'all', text } as const;
    assert.deepEqual(profileLinks(posts, { ...query, withDetails: true }, pins), {
      links: [{ url: '', title: visible.title, detail: detailVisit(visible) }],
      tags: [],
      total: 1,
    });
    assert.deepEqual(profileLinks(posts, query, pins).links, []);
    assert.deepEqual(profileLinks(posts, { ...query, page: 0, withDetails: true }).links, []);
  }
  const query = { mode: 'all', text: '流星群' } as const;
  const { links } = profileLinks(posts, { ...query, withDetails: true });
  assert.equal(links.length, 1);
  assert.equal(links[0].url, post.url);
  assert.match(links[0].title, /流星群/);
  assert.deepEqual(links[0].detail, detailVisit(post));
  assert.deepEqual(profileLinks(posts, { ...query, withDetails: false }).links, [
    { url: post.url, title: post.author.name },
  ]);
});
