import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeSidePanelSettings,
  panelTags,
  sidePanelCandidates,
  sidePanelNetwork,
  savedPanelLink,
} from '../src/lib/side-panel';
import type { Bookmark, Favorite, Post } from '../src/lib/types';

const date = '2025-01-01T00:00:00.000Z';
function link(id: string, url = 'https://example.org/' + id, tags: string[] = []): Bookmark {
  return { kind: 'bookmark', id, title: 'ページ' + id, url, tags, text: '', savedAt: date, updatedAt: date };
}
const post: Post = {
  kind: 'post',
  id: '456',
  url: 'https://x.com/travel/status/456',
  author: { handle: 'travel', name: '旅人' },
  text: '駅から朝の散歩',
  source: 'like',
  tags: ['旅', 'x.com'],
  media: [],
  links: [],
  postedAt: null,
  savedAt: '2025-01-02T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
};

test('追加を許可した表示だけにピン留め済みの単独メモを混ぜる。検索・サイト・タグの条件は維持', () => {
  const note = {
    ...link('note', 'https://notes.truefav.invalid/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ['観測']),
    memo: '架空の記録',
  };
  const cards = [note, link('other'), post, link('web'), { ...note, id: 'trash', trashedAt: date }];
  const options = { links: ['web', 'trash', 'note', '456'], pinnedNotes: true };
  const ids = (items: Favorite[]) => items.map((i) => i.id);
  const all = { mode: 'all' } as const;
  assert.deepEqual(ids(sidePanelCandidates(cards, all, options).items), ['web', 'note', '456', 'other']);
  assert.deepEqual(ids(sidePanelCandidates(cards, all, { links: options.links }).items), [
    'web',
    '456',
    'other',
  ]);
  assert.deepEqual(
    ids(sidePanelCandidates(cards, all, { ...options, links: [] }).items).includes('note'),
    false,
  );
  assert.deepEqual(ids(sidePanelCandidates(cards, { mode: 'social' }, options).items), ['456']);
  assert.deepEqual(ids(sidePanelCandidates(cards, { ...all, network: 'x' }, options).items), ['456']);
  const selected = sidePanelCandidates(
    cards,
    { mode: 'bookmarks', tag: '観測' },
    { ...options, query: '架空' },
  );
  assert.deepEqual(ids(selected.items), ['note']);
  assert(selected.tags.includes('観測'));
  assert.equal(savedPanelLink(cards, note.url), undefined);
});
test('ピン留めした今日のメモは固定欄に残し、過去分も検索やタグ絞り込みでは除外する', () => {
  const journal = {
    ...link('journal', 'https://notes.truefav.invalid/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', [
      '観測',
      '日誌',
    ]),
    daily: { journal: '2025-01-01' },
    memo: '架空の星空',
  };
  const note = {
    ...link('note', 'https://notes.truefav.invalid/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', [
      '観測',
      '今日のメモ',
    ]),
    memo: '架空の記録',
  };
  const cards = [journal, note];
  const options = { links: ['journal', 'note'], pinnedNotes: true, pinned: ['日誌'] };
  const panel = (query = '', tags: string[] = []) =>
    sidePanelCandidates(cards, { mode: 'bookmarks', tags }, { ...options, query });

  assert.deepEqual(panel().items, cards);
  for (const result of [panel('架空'), panel('', ['観測']), panel('-曇天')]) {
    assert.deepEqual(result.items, [note]);
    assert.equal(result.total, 1);
    assert.equal(result.first, note);
    assert(!result.tags.includes('日誌'));
    assert.deepEqual(result.pinned, []);
  }
  assert.deepEqual(panel('星空').items, []);
  assert.deepEqual(panel('', ['観測', '日誌']).items, []);
  assert.deepEqual(panel('  ').items, cards);
});

test('サイドパネルは通常のブックマークが既定。不正な設定や他の値を引き継がない', () => {
  for (const value of [undefined, null, [], false, { mode: 'unknown' }, Object.create({ mode: 'all' })])
    assert.deepEqual(normalizeSidePanelSettings(value), { mode: 'bookmarks' });
  assert.deepEqual(normalizeSidePanelSettings({ mode: 'bookmarks', network: 'x', query: '一時入力' }), {
    mode: 'bookmarks',
  });
  assert.deepEqual(normalizeSidePanelSettings({ mode: 'social', tag: ' カ\u3099イド ', network: 'x' }), {
    mode: 'social',
    tag: 'ガイド',
    network: 'x',
  });
  assert.deepEqual(
    normalizeSidePanelSettings({ mode: 'all', tag: 'a'.repeat(81), network: 'https://x.com' }),
    { mode: 'all' },
  );
});

test('サイドバーの複数タグは正規化して保存し、1件に減らしたら旧版と同じ形式に戻る', () => {
  const settings = normalizeSidePanelSettings({
    mode: 'all',
    tag: '置き換え前',
    tags: [' カ\u3099イド ', 'ガイド', '', '旅', 5, 'a'.repeat(81)],
    query: '一時入力',
  });
  assert.deepEqual(settings, { mode: 'all', tag: 'ガイド', tags: ['ガイド', '旅'] });
  assert.deepEqual(normalizeSidePanelSettings(settings), settings);
  assert.deepEqual(normalizeSidePanelSettings({ ...settings, tags: ['旅'] }), { mode: 'all', tag: '旅' });
  assert.deepEqual(normalizeSidePanelSettings({ ...settings, tags: [] }), { mode: 'all' });
  assert.deepEqual(panelTags(normalizeSidePanelSettings({ tag: '旅' })), ['旅']);
  assert.deepEqual(panelTags(normalizeSidePanelSettings(Object.create({ tags: ['旅'] }))), []);
  assert.equal(
    panelTags(normalizeSidePanelSettings({ tags: Array.from({ length: 100 }, (_, i) => String(i)) })).length,
    32,
  );
});

test('サイドバーはタグをすべて含む保存リンクをSNS・複数の検索語・除外語と組み合わせて検索する', () => {
  const match = { ...post, tags: ['旅', '公園'] };
  const other = link('公園の散歩', undefined, ['旅', '公園']);
  const rows = [match, other, link('公園', undefined, ['公園']), link('散歩', undefined, ['旅'])];
  const settings = { mode: 'all' as const, tags: ['公園', '旅'] };
  assert.deepEqual(sidePanelCandidates(rows, settings, { links: [other.id] }).items, [other, match]);
  assert.deepEqual(sidePanelCandidates(rows, { ...settings, network: 'x' }).items, [match]);
  assert.deepEqual(sidePanelCandidates(rows, settings, { query: '公園 散歩 -朝' }).items, [other]);
  assert.deepEqual(sidePanelCandidates(rows, { ...settings, tags: ['公園', '消えたタグ'] }).items, []);
  const tab = sidePanelCandidates(rows, settings, {
    query: '駅 散歩',
    excludeUrls: new Set(rows.map((row) => row.url)),
  });
  assert.deepEqual([...tab.matchingTabs], [match.url]);
  assert.equal(tab.first, match);
  assert.equal(tab.total, 0);
});

test('保存時のSNS情報がない投稿URLも本体と同じくSNSに分類する', () => {
  const urls = {
    x: ['https://mobile.twitter.com/user/status/123?x=1', 'https://x.com/i/web/status/456'],
    youtube: ['https://youtu.be/abcdefghijk', 'https://www.youtube.com/shorts/abcdefghijk'],
    pixiv: ['https://www.pixiv.net/artworks/456', 'https://m.pixiv.net/novel/show.php?id=12'],
    bluesky: ['https://bsky.app/profile/user.example/post/ab3'],
    misskey: ['https://misskey.io/notes/abcd'],
    mastodon: ['https://mastodon.social/@user/1234'],
    niconico: ['https://nico.ms/sm123'],
    seiga: ['https://nico.ms/im123'],
    tiktok: ['https://www.tiktok.com/@travel/video/123'],
    facebook: ['https://fb.watch/123', 'https://m.facebook.com/user/posts/123'],
    instagram: ['https://instagr.am/p/ABC/'],
    reddit: ['https://old.reddit.com/r/test/comments/id/slug'],
    threads: ['https://www.threads.net/@user/post/abc'],
  };
  assert.equal(sidePanelNetwork(post), 'x');
  for (const [network, list] of Object.entries(urls))
    for (const url of list) assert.equal(sidePanelNetwork(link('a', url)), network, url);
  for (const url of [
    'https://x.com/user',
    'https://x.com.example/a/status/123',
    'https://www.youtube.com/@user',
    'https://example.com/notes/abcdef',
    'https://reddit.com.example/posts',
    'https://note.com/user/n/abc',
  ])
    assert.equal(sidePanelNetwork(link('b', url)), undefined, url);
  const fediverse = {
    ...link('c', 'https://social.example/@sample/123'),
    social: { network: 'mastodon', actions: [] },
  };
  assert.equal(sidePanelNetwork(fediverse), 'mastodon');
  assert.equal(
    sidePanelNetwork({ ...fediverse, social: { network: 'custom-site', actions: [] } }),
    'custom-site',
  );
});

test('ゴミ箱、削除済み、内部キー、認証情報付き・不正なURLは件数や候補にも入れない', () => {
  const blocked: Favorite[] = [
    { ...post, trashedAt: date },
    { ...link('a'), deletedAt: date },
    { ...link('b'), purged: true },
    ...[
      '',
      '壊れたリンク',
      'javascript:alert(1)',
      'data:text/plain,example',
      'file:///test.txt',
      'https://user:pass@example.org/',
      'https://notes.truefav.invalid/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'https://files.truefav.invalid./anything',
      'https://deleted.invalid/',
      'https://tmp.truefav.invalid/',
    ].map((url) => link('bad', url)),
    {
      ...link('local', 'https://files.truefav.invalid/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      file: { name: '端末内.txt', size: 10, modified: 100 },
      fileCloudUrl: 'https://drive.google.com/file/d/abc/view',
    },
  ];
  const cloud = link('cloud', 'https://drive.google.com/file/d/abc/view', ['クラウド']);
  const list = [...blocked.map((item) => ({ ...item, tags: ['非表示'] })), cloud];
  for (const mode of ['bookmarks', 'all'] as const)
    assert.deepEqual(sidePanelCandidates(list, { mode }, { pinned: ['非表示'] }), {
      items: [cloud],
      first: cloud,
      total: 1,
      tags: ['クラウド'],
      pinned: [],
      networks: [],
      matchingTabs: new Set(),
    });
});

test('保存日時の降順で最新50件。古いカードも検索でき、元の並びを変えない', () => {
  const pages = Array.from({ length: 60 }, (_, i) => ({
    ...link(String(i)),
    savedAt: new Date(Date.parse(date) + i * 1000).toISOString(),
    updatedAt: new Date(Date.parse(date) + (60 - i) * 1000).toISOString(),
  }));
  const settings = normalizeSidePanelSettings();
  const result = sidePanelCandidates(pages, settings);
  assert.equal(result.total, 60);
  assert.deepEqual(result.items, pages.slice(10).reverse());
  assert.equal(pages[0].id, '0');
  assert.deepEqual(sidePanelCandidates(pages, settings, { query: 'ページ０', limit: 1 }).items, [pages[0]]);
  assert.deepEqual(sidePanelCandidates(pages, settings, { limit: 0 }).items, []);
  assert.equal(sidePanelCandidates(pages, settings, { limit: 1 }).total, 60);
});

test('開いているタブは件数と表示枠から先に除き、未選択の Enter には元の先頭を使う', () => {
  const pages = Array.from({ length: 60 }, (_, i) => ({
    ...link(String(i)),
    savedAt: new Date(Date.parse(date) + i * 1000).toISOString(),
  }));
  const excludeUrls = new Set([pages[0].url, pages[59].url, pages[8].url]);
  const settings = normalizeSidePanelSettings();
  const result = sidePanelCandidates(pages, settings, { query: 'ページ', excludeUrls });
  assert.equal(result.total, 57);
  assert.equal(result.first, pages[59]);
  assert.deepEqual(result.items, pages.slice(9, 59).reverse());
  const pinned = sidePanelCandidates(pages, settings, {
    links: ['0', '5', '8'],
    limit: 2,
    excludeUrls,
  });
  assert.equal(pinned.total, 57);
  assert.equal(pinned.first, pages[0]);
  assert.deepEqual(pinned.items, [pages[5], pages[58]]);
  const only = sidePanelCandidates(pages, settings, { query: 'ページ59', excludeUrls });
  assert.equal(only.total, 0);
  assert.equal(only.first, pages[59]);
  assert.deepEqual(only.items, []);
});

test('マイタグとピン留めが検索語や選択中のSNSで消えず、保存元サイトはマイタグから除く', () => {
  const blog = { ...link('blog', undefined, ['日記', 'example.org']), memo: '朝の散歩で駅に寄る' };
  const video = link('video', 'https://youtu.be/abcdefghijk', ['映像', 'youtube.com']);
  const list = [blog, video, post];
  const pinned = ['旅', '日記', '旅', '映像', '未使用', 'example.org'];
  const current = sidePanelCandidates(list, { mode: 'bookmarks' }, { pinned });
  assert.deepEqual(current.items, [blog]);
  assert.deepEqual(current.pinned, ['日記']);
  assert.deepEqual(current.tags, ['日記']);
  const social = sidePanelCandidates(
    list,
    { mode: 'social', tag: '旅', network: 'x' },
    { pinned, query: '該当なし' },
  );
  assert.deepEqual(social.items, []);
  assert.deepEqual(social.networks, ['x', 'youtube']);
  assert.deepEqual(social.pinned, ['旅', '映像']);
  assert.deepEqual(new Set(social.tags), new Set(['映像', '旅']));
  const both = sidePanelCandidates(list, { mode: 'all', network: 'youtube' }, { pinned });
  assert.deepEqual(both.items, [video]);
  assert.deepEqual(both.pinned, ['旅', '日記', '映像']);
  assert.deepEqual(both.networks, social.networks);
  assert.deepEqual(sidePanelCandidates(list, { mode: 'all', tag: '旅' }).items, [post]);
  assert.deepEqual(sidePanelCandidates(list, { mode: 'social' }).items, [post, video]);
  const search = (query: string) => sidePanelCandidates(list, { mode: 'all' }, { query }).items;
  assert.deepEqual(search('"朝の散歩" -寄る'), [post]);
  assert.deepEqual(search('駅 -旅人'), [blog]);
  assert.deepEqual(search('＃映像'), [video]);
  assert.deepEqual(search('x.com/travel'), [post]);
  assert.deepEqual(search(''), [post, blog, video]);
});

test('ピン留めは選択中の種類・タグ・検索の内側に限定し、件数を切る前に優先する', () => {
  const rows = [link('a', undefined, ['旅']), link('b', undefined, ['旅']), link('c'), post];
  assert.deepEqual(
    sidePanelCandidates(rows, { mode: 'all' }, { links: ['b', 'a', post.id], limit: 1 }).items,
    [rows[1]],
  );
  assert.deepEqual(
    sidePanelCandidates(rows, { mode: 'bookmarks', tag: '旅' }, { links: [post.id, 'c', 'b'] }).items,
    [rows[1], rows[0]],
  );
  assert.deepEqual(
    sidePanelCandidates(rows, { mode: 'bookmarks' }, { links: ['b'], query: 'ページa' }).items,
    [rows[0]],
  );
  assert.deepEqual(sidePanelCandidates(rows, { mode: 'social' }, { links: ['a', 'b'] }).items, [post]);
});
test('開いているページの照合に表示モードやタグは影響しない。別表記は同じ動画、再生位置は別', () => {
  const video = link('a', 'https://youtu.be/abcdefghijk?si=abc');
  const old = { ...link('deleted'), trashedAt: date };
  const rows = [video, old, post];
  assert.equal(savedPanelLink(rows, old.url), undefined);
  assert.equal(savedPanelLink(rows, 'https://www.youtube.com/watch?v=abcdefghijk'), video);
  assert.equal(savedPanelLink(rows, 'https://www.youtube.com/watch?v=abcdefghijk&t=50'), undefined);
  assert.equal(savedPanelLink(rows, 'https://twitter.com/old/status/456?s=20'), post);
  assert.equal(savedPanelLink(rows, 'chrome://settings'), undefined);
});
