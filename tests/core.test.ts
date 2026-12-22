import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { filterPosts } from '../src/lib/query';
import { normalizePost } from '../src/lib/validation';
import { inlineLinks } from '../src/lib/text-links';
import { parseImport, exportCSV, exportJSON, importData } from '../src/lib/transfer';
import * as repo from '../src/lib/repository';
import type { Post } from '../src/lib/types';
const post = (id = '1234567890123456789', tags = ['旅行']): Post => ({
  kind: 'post',
  id,
  text: '京都のカフェで、読書。\n日本語の検索もできます。',
  author: { name: 'テストさん', handle: 'test_user' },
  url: `https://x.com/test_user/status/${id}`,
  postedAt: '2025-01-01T00:00:00.000Z',
  savedAt: '2025-01-02T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
  media: [],
  links: [],
  tags,
  source: 'like',
});

test('Japanese partial, AND, exclusion, fullwidth, quoted terms and OR tags', () => {
  const posts = [post('1'), { ...post('2', ['技術']), text: 'ＴｙｐｅＳｃｒｉｐｔ の本' }];
  assert.equal(filterPosts(posts, { text: '京都 読書 -大阪' }).length, 1);
  assert.equal(filterPosts(posts, { text: '京都 -読書' }).length, 0);
  assert.equal(filterPosts(posts, { text: 'typescript' })[0].id, '2');
  assert.equal(filterPosts(posts, { tags: ['旅行', '技術'] }).length, 2);
  assert.equal(filterPosts(posts, { text: '"のカフェ"' }).length, 1);
  assert.equal(filterPosts(posts, { kind: 'untagged' }).length, 0);
});
test('X memos are user-owned, searchable and preserved on a second like and in backups', async () => {
  const item = { ...post('531010'), memo: 'サイト側の値' };
  const saved = await repo.savePost(item);
  assert.equal(saved.memo, undefined);
  const memo = '  =自分のメモ\n本棚の採寸と配色\n';
  await repo.updateMemo(item.id, memo);
  const noted = (await repo.listPosts()).find((p) => p.id === item.id)!;
  assert.equal(noted.memo, memo);
  assert.equal(noted.savedAt, saved.savedAt);
  assert.ok(noted.updatedAt > saved.updatedAt);
  assert.deepEqual(
    (await repo.listPending()).find((p) => p.id === item.id),
    noted,
  );
  assert.deepEqual(filterPosts([noted], { text: '京都 "本棚の採寸" test_user' }), [noted]);
  assert.deepEqual(filterPosts([noted], { text: '京都 -配色' }), []);
  await repo.updateMemo(item.id, memo);
  assert.equal((await repo.listPosts()).find((p) => p.id === item.id)?.updatedAt, noted.updatedAt);
  const captured = await repo.savePost(item);
  assert.equal(captured.memo, memo);
  assert.equal(captured.text, saved.text);
  for (const [data, format] of [
    [exportJSON([captured]), 'json'],
    [exportCSV([captured]), 'csv'],
  ] as const) {
    const restored = parseImport(data, format).posts[0];
    assert.equal(restored.memo, memo);
    assert.equal(restored.text, saved.text);
  }
  await assert.rejects(repo.updateMemo(item.id, 'a'.repeat(100001)));
  await repo.updateMemo(item.id, '  ');
  assert.equal((await repo.listPosts()).find((p) => p.id === item.id)?.memo, undefined);
  await repo.removePosts([item.id]);
  await assert.rejects(repo.updateMemo(item.id, '保存できない'), /見つかりません/);
});

test('memo-only edits preserve bookmark labels and concurrent tag updates', async () => {
  const saved = await repo.saveBookmark(
    {
      url: 'https://www.pixiv.net/artworks/1234912',
      title: '絵',
      text: '',
      pixiv: { title: '絵', author: '作者', tags: ['青空'] },
    },
    'capture',
    undefined,
    'like',
  );
  await repo.updateTags([saved.id], ['資料']);
  await repo.updateMemo(saved.id, '背景の参考');
  const noted = (await repo.listPosts()).find((p) => p.id === saved.id)!;
  assert.deepEqual(noted, { ...saved, tags: ['資料'], memo: '背景の参考', updatedAt: noted.updatedAt });
  const captured = await repo.saveBookmark(
    { url: saved.url, title: '', text: '' },
    'capture',
    undefined,
    'bookmark',
  );
  assert.equal(captured.memo, '背景の参考');
  await repo.removePosts([saved.id]);
});

test('同期で受信したメモを古い下書きで消さず、同じ内容の再保存は許す', async () => {
  const saved = await repo.savePost(post('531011'));
  const item = async () => (await repo.listPosts()).find((p) => p.id === saved.id)!;
  const pending = async () => (await repo.listPending()).some((p) => p.id === saved.id);
  const remote = {
    ...saved,
    memo: 'スマホで追記',
    updatedAt: new Date(Date.parse(saved.updatedAt) + 1).toISOString(),
  };
  assert.ok(await repo.mergeRemote(remote));
  const received = await item();

  // 空欄から書き始めた下書きも、別の保存が先に届いたら競合する。
  await assert.rejects(
    repo.updateMemo(saved.id, 'PCの下書き', ''),
    (error) => error instanceof repo.MemoConflictError && error.currentMemo === remote.memo,
  );
  await assert.rejects(
    repo.updateAnnotations(saved.id, { memo: '', tags: ['同時に変更'] }, undefined, '以前のメモ'),
    repo.MemoConflictError,
  );
  await assert.rejects(repo.updateMemo(saved.id, '  スマホで追記  ', ''), repo.MemoConflictError);
  await repo.updateMemo(saved.id, remote.memo, '');
  assert.deepEqual(await item(), received);
  assert.equal(await pending(), false);

  // 最新のメモを確認した後なら、途中でタグを編集してもメモを消去できる。
  await repo.updateTags([saved.id], ['資料']);
  await repo.updateMemo(saved.id, '', remote.memo);
  assert.deepEqual((await item()).tags, ['資料']);
  assert.equal((await item()).memo, undefined);
  assert.equal(await pending(), true);
  await assert.rejects(
    repo.updateMemo(saved.id, '古い画面からの再編集', remote.memo),
    (error) => error instanceof repo.MemoConflictError && error.currentMemo === '',
  );
  await repo.removePosts([saved.id]);
});

test('ブックマークのタイトルだけ編集した場合は、同期で届いた最新のメモを保持する', async () => {
  const draft = { url: 'https://example.test/stale-note', title: '旧タイトル', text: '', memo: '編集前' };
  const saved = await repo.saveBookmark(draft);
  const remote = {
    ...saved,
    memo: '別の端末の変更',
    updatedAt: new Date(Date.parse(saved.updatedAt) + 1).toISOString(),
  };
  assert.ok(await repo.mergeRemote(remote));
  const edit = (memo: string) =>
    repo.saveBookmark(
      { ...draft, title: '新タイトル', memo },
      'edit',
      undefined,
      undefined,
      undefined,
      false,
      draft.memo,
    );

  await assert.rejects(edit('別の下書き'), repo.MemoConflictError);
  const unchanged = (await repo.listPosts()).find((p) => p.id === saved.id);
  assert.ok(unchanged?.kind === 'bookmark');
  assert.equal(unchanged.title, draft.title);
  assert.equal(
    (await repo.listPending()).some((p) => p.id === saved.id),
    false,
  );

  await assert.rejects(edit('  編集前  '), repo.MemoConflictError);
  const renamed = await edit(draft.memo);
  assert.equal(renamed.title, '新タイトル');
  assert.equal(renamed.memo, remote.memo);
  assert.equal((await edit(remote.memo)).updatedAt, renamed.updatedAt);
  assert.deepEqual(
    (await repo.listPending()).find((p) => p.id === saved.id),
    renamed,
  );
  await repo.removePosts([saved.id]);
});

test('同じメモから同時に保存すると片方だけが確定する', async () => {
  const saved = await repo.savePost(post('531012'));
  const results = await Promise.allSettled(
    ['下書きA', '下書きB'].map((memo) => repo.updateMemo(saved.id, memo, '')),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const rejected = results.find((r) => r.status === 'rejected');
  assert.ok(rejected?.reason instanceof repo.MemoConflictError);
  const current = (await repo.listPosts()).find((p) => p.id === saved.id);
  assert.equal(rejected.reason.currentMemo, current?.memo);
  assert.deepEqual(
    (await repo.listPending()).find((p) => p.id === saved.id),
    current,
  );
  await repo.removePosts([saved.id]);
});

test('new CSV and JSON roundtrip preserves snowflakes, newlines, tags with spaces', () => {
  const p = post(undefined, ['あとで 読む', '旅']);
  assert.deepEqual(parseImport(exportJSON([p]), 'json').posts, [p]);
  const csv = parseImport(exportCSV([p]), 'csv');
  assert.equal(csv.skipped, 0);
  assert.equal(csv.posts[0].id, p.id);
  assert.equal(csv.posts[0].text, p.text);
  assert.deepEqual(csv.posts[0].tags, p.tags);
});
test('inline positions survive backups including an initial @mention, newlines and repeated links', () => {
  const p = post('84128');
  const label = 'example.com/long…';
  p.text = '@user 🌸\n' + label + ' と ' + label;
  p.links = ['https://example.com/long1', 'https://example.com/long2'];
  p.textLinks = [p.text.indexOf(label), p.text.lastIndexOf(label)].map((start, i) => ({
    start,
    end: start + label.length,
    url: p.links[i],
  }));
  for (const [value, format] of [
    [exportCSV([p]), 'csv'],
    [exportJSON([p]), 'json'],
  ] as const) {
    const [copy] = parseImport(value, format).posts;
    assert.ok(copy.kind !== 'bookmark');
    assert.equal(copy.text, p.text);
    assert.deepEqual(inlineLinks(copy.text, copy), p.textLinks);
  }
});
test('abbreviated labels need a captured destination, complete URLs stay clickable', () => {
  const text = 'example.org/a… https://example.org/short... https://example.org/ok';
  const saved = { ...post(), links: ['https://t.co/one', 'https://t.co/two', 'https://example.org/ok'] };
  assert.deepEqual(
    inlineLinks(text, saved).map((link) => link.url),
    ['https://example.org/ok'],
  );
  const link = { start: 0, end: text.indexOf(' '), url: saved.links[0] };
  assert.deepEqual(inlineLinks(text, { textLinks: [link] })[0], link);
});
test('plain URLs leave punctuation outside, reject credentials and preserve balanced parentheses', () => {
  const text =
    '参照（https://example.org/文?q=1&x=2）。(http://a.test/a(b)), https://name:pass@private.test/ javascript:alert(1)';
  assert.deepEqual(
    inlineLinks(text).map((l) => text.slice(l.start, l.end)),
    ['https://example.org/文?q=1&x=2', 'http://a.test/a(b)'],
  );
});
test('invalid, overlapping and unsafe link ranges cannot replace text or create executable links', () => {
  const valid = { start: 2, end: 4, url: 'https://test.example/foo' };
  const p = normalizePost({
    ...post(),
    text: '見てここ！',
    textLinks: [
      null,
      { ...valid, start: -1 },
      { ...valid, start: 1.5 },
      { ...valid, end: 999 },
      { ...valid, url: 'javascript:alert(1)' },
      { ...valid, url: 'data:text/html,x' },
      valid,
      { ...valid, start: 3, end: 5 },
    ],
  });
  assert.ok(p.kind !== 'bookmark');
  assert.deepEqual(p.textLinks, [valid]);
});
test('shorter recapture cannot replace link offsets of a longer post', async () => {
  const p = post('84129');
  p.links = ['https://example.com/full'];
  p.textLinks = [{ start: 3, end: 6, url: p.links[0] }];
  await repo.savePost(p);
  const next = await repo.savePost({
    ...p,
    text: '別…',
    links: ['https://t.co/temp'],
    textLinks: [{ start: 0, end: 2, url: 'https://t.co/temp' }],
  });
  assert.equal(next.text, p.text);
  assert.deepEqual(next.links, p.links);
  assert.deepEqual(next.textLinks, p.textLinks);
});
test('CSV import reads media and tags and rejects executable input', () => {
  const csv =
    'tweet_id,user_screen_name,user_name,text,created_at,media_str,tags\n1234567890123456789,test,名前,"本文, 改行\n続き",2018-01-01 00:00:00+00:00,https://example.com/a.mp4,本 旅';
  const data = parseImport(csv, 'csv');
  assert.equal(data.posts.length, 1);
  assert.ok(data.posts[0].kind !== 'bookmark');
  assert.equal(data.posts[0].media[0].type, 'video');
  assert.deepEqual(data.posts[0].tags, ['本', '旅']);
  assert.throws(() => parseImport('text,tags\n本文,旅行', 'csv'), /このCSVの列を認識できません/);
  assert.throws(() => parseImport('window.YTD.like.part0 = []', 'json'));
});
test('untrusted URLs and invalid IDs are rejected or removed; CSV formulas escaped', () => {
  assert.throws(() => normalizePost({ ...post(), id: '../bad' }));
  const p = normalizePost({
    ...post(),
    links: ['javascript:alert(1)', 'https://example.com'],
    media: [{ type: 'image', url: 'data:text/html,foo' }],
    author: { handle: 'test', name: '<script>', avatarUrl: 'javascript:x' },
  });
  assert.ok(p.kind !== 'bookmark');
  assert.equal(p.links.length, 1);
  assert.equal(p.media.length, 0);
  assert.equal(p.author.avatarUrl, undefined);
  assert.match(exportCSV([{ ...post(), text: '=1+1' }]), /'=1\+1/);
});
test('persisted capture retains tags, text and saved date; pending revisions and tombstones converge', async () => {
  const id = '2222222222222222222';
  await repo.savePost(post(id));
  await repo.updateTags([id], ['本', '旅行']);
  const original = (await repo.listPosts()).find((p) => p.id === id)!;
  await repo.savePost({ ...post(id), postedAt: null, text: '京都', tags: [] });
  const current = (await repo.listPosts()).find((p) => p.id === id)!;
  assert.deepEqual(current.tags, ['本', '旅行']);
  assert.equal(current.savedAt, original.savedAt);
  assert.equal(current.text, original.text);
  assert.equal(current.postedAt, original.postedAt);
  assert.equal(await repo.mergeRemote(post(id)), false);
  await repo.markSynced(id, original.updatedAt);
  assert.equal((await repo.listPending()).filter((p) => p.id === id).length, 1);
  await repo.markSynced(id, current.updatedAt);
  assert.equal((await repo.listPending()).filter((p) => p.id === id).length, 0);
  await repo.removePosts([id]);
  assert.equal(
    (await repo.listPosts()).some((p) => p.id === id),
    false,
  );
  assert.equal((await repo.listRecords()).find((p) => p.id === id)?.deletedAt != null, true);
  assert.equal(await repo.mergeRemote(current), false);
});
test('settings only retain the supported boolean switches', async () => {
  const before = await repo.getSettings();
  const supported = {
    captureEnabled: true,
    confirmBeforeSave: true,
    tagPromptEnabled: false,
    indexArticles: false,
    domainTags: true,
  };
  try {
    await repo.setMeta('settings', { ...supported, unsupportedFlag: true });
    assert.deepEqual(await repo.getSettings(), supported);
    await repo.updateSettings({ captureEnabled: false });
    assert.deepEqual(await repo.getMeta('settings'), { ...supported, captureEnabled: false });
  } finally {
    await repo.setMeta('settings', before);
  }
});
test('imports do not overwrite edited or deleted records', async () => {
  const p = post('3333333333333333333');
  assert.equal((await importData(exportJSON([p]), 'json')).imported, 1);
  await repo.updateTags([p.id], ['変更済']);
  assert.equal((await importData(exportJSON([p]), 'json')).skipped, 1);
  assert.deepEqual((await repo.listPosts()).find((x) => x.id === p.id)?.tags, ['変更済']);
  await repo.removePosts([p.id]);
  assert.equal((await importData(exportJSON([p]), 'json')).imported, 0);
});
