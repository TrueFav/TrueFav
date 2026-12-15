import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { MAX_AVATAR_BYTES, MAX_AVATAR_EDGE, imageSrc } from '../src/lib/attachments';
import { readBackupSnapshot, writeBackup } from '../src/lib/backup';
import { sharedCard } from '../src/lib/mcp-scope';
import {
  commitReview,
  listPending,
  listRecords,
  mergeRemote,
  removePosts,
  saveBookmark,
  savePost,
  updateAnnotations,
  updateTrash,
} from '../src/lib/repository';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import type { CapturedPost, Favorite } from '../src/lib/types';
import { normalizeAvatarOverride, normalizeCapture, normalizePost } from '../src/lib/validation';
import { alpha, attached, blue, red } from './image-fixture';

const local = imageSrc({ data: alpha });
const previous = 'https://images.example/previous-avatar.webp';
const page = { url: 'https://example.org/avatar-settings', title: '手元の記事', text: '' };
const capture: CapturedPost = {
  kind: 'post',
  id: '9034111098',
  author: { name: '空', handle: 'sky', avatarUrl: 'https://images.example/current-avatar.jpg' },
  postedAt: null,
  url: 'https://x.com/sky/status/9034111098',
  text: '夕焼け',
  source: 'like',
  links: [],
  media: [],
};

async function saved(id: string) {
  const card = (await listRecords()).find((item) => item.id === id);
  assert.ok(card);
  return card;
}

test('アイコンは小さな静止画のWebPか、認証情報を含まないHTTPSのURLだけを許可する', () => {
  assert.equal(normalizeAvatarOverride(local), local);
  assert.equal(normalizeAvatarOverride(previous), previous);
  assert.equal(normalizeAvatarOverride(''), undefined);
  assert.equal(normalizeAvatarOverride(undefined), undefined);
  assert.equal(MAX_AVATAR_BYTES, 32 * 1024);
  assert.equal(MAX_AVATAR_EDGE, 192);

  const wide = Buffer.from(red, 'base64');
  wide.writeUInt16LE(MAX_AVATAR_EDGE + 1, 26);
  for (const invalid of [
    null,
    [],
    'http://images.example/insecure.png',
    'https://name:password@images.example/profile.png',
    'https://images.example/' + 'a'.repeat(8192),
    'https://images.example/' + '空'.repeat(1000),
    'javascript:alert(1)',
    'data:image/svg+xml,<svg/>',
    'data:image/webp;base64,AAAA',
    imageSrc({ data: wide.toString('base64') }),
    imageSrc({ data: 'A'.repeat(4 * Math.ceil(MAX_AVATAR_BYTES / 3) + 4) }),
  ]) {
    assert.throws(() => normalizeAvatarOverride(invalid));
  }

  // サイトから送られた情報は手動の変更として扱わない。
  assert.ok(!('avatarOverride' in normalizeCapture({ ...capture, avatarOverride: local })));
});

test('投稿の再取得と確認画面を経ても手動の表示を維持し、解除時は自動取得の画像に戻せる', async (t) => {
  const post = await savePost(capture, true);
  t.after(() => removePosts([post.id]));
  await commitReview(post, { authorOverride: '自分用の名前', avatarOverride: local });

  const newer = { ...capture.author, name: '新しい名前', avatarUrl: previous };
  const draft = await savePost({ ...capture, author: newer }, true);
  assert.equal(draft.avatarOverride, local);
  assert.equal(draft.author.avatarUrl, previous);

  // 保存済み画像が確認画面に送られない場合も、無関係な編集で消えない。
  delete draft.avatarOverride;
  await commitReview(draft, { memo: '後から読む' });
  const edited = await saved(post.id);
  assert.equal(edited.avatarOverride, local);
  assert.equal(edited.authorOverride, '自分用の名前');

  await updateAnnotations(post.id, { avatarOverride: local });
  assert.equal((await saved(post.id)).updatedAt, edited.updatedAt);
  await assert.rejects(updateAnnotations(post.id, { avatarOverride: 'invalid', memo: '失敗する変更' }));
  assert.deepEqual(await saved(post.id), edited);

  await updateAnnotations(post.id, { avatarOverride: '' });
  const cleared = await saved(post.id);
  assert.equal(cleared.kind, 'post');
  assert.ok(!('avatarOverride' in cleared));
  assert.equal(cleared.author.avatarUrl, previous);
  assert.equal(cleared.authorOverride, '自分用の名前');
  assert.ok(cleared.updatedAt > edited.updatedAt);
});

test('ブックマークで画像だけの変更と解除を同期し、完全削除後はアイコンを残さない', async (t) => {
  const first = await saveBookmark({ ...page, avatarOverride: previous }, 'new');
  t.after(() => removePosts([first.id]));
  assert.equal((await saveBookmark(page)).avatarOverride, previous);
  assert.equal((await saveBookmark(page, 'edit')).avatarOverride, previous);

  const edited = await saveBookmark({ ...page, avatarOverride: local }, 'edit');
  assert.ok(edited.updatedAt > first.updatedAt);
  assert.equal(edited.avatarOverride, local);
  assert.equal((await listPending()).find((p) => p.id === edited.id)?.avatarOverride, local);
  const cleared = await saveBookmark({ ...page, avatarOverride: '' }, 'edit');
  assert.ok(!('avatarOverride' in cleared));
  assert.ok(cleared.updatedAt > edited.updatedAt);

  const updatedAt = new Date(Date.parse(cleared.updatedAt) + 1).toISOString();
  await assert.rejects(mergeRemote({ ...edited, updatedAt, avatarOverride: 'file:///image.png' }));
  assert.deepEqual(await saved(edited.id), cleared);
  assert.equal(await mergeRemote({ ...edited, updatedAt }), true);
  const remote = await saved(edited.id);
  assert.equal(remote.avatarOverride, local);

  await updateTrash([remote], 'move');
  const trashed = await saved(remote.id);
  assert.equal(trashed.avatarOverride, local);
  await updateTrash([trashed], 'purge');
  assert.equal((await saved(remote.id)).avatarOverride, undefined);
  assert.equal(normalizePost({ ...remote, deletedAt: updatedAt }).avatarOverride, undefined);
  assert.equal((await saveBookmark(page)).avatarOverride, undefined);
});

test('JSON・CSV・JSONLには手動の画像を残し、MCPでは画像共有を許可してもアイコンを除く', async (t) => {
  const draft = await savePost(capture, true);
  await commitReview(draft, { avatarOverride: local, attachments: attached() });
  const post = await saved(draft.id);
  const bookmark = await saveBookmark({ ...page, avatarOverride: previous }, 'new');
  const cards = [post, bookmark];
  const ids = cards.map((card) => card.id);
  t.after(() => removePosts(ids));

  assert.deepEqual(parseImport(exportJSON(cards), 'json').posts, cards);
  assert.deepEqual(parseImport(exportCSV(cards), 'csv').posts, cards);

  async function snapshot(share: boolean) {
    const chunks: Blob[] = [];
    function project(item: Favorite) {
      if (!ids.includes(item.id)) return;
      return share ? sharedCard(item, { images: true, memos: true }) : item;
    }
    await writeBackup(
      async (part) => {
        chunks.push(part);
      },
      undefined,
      undefined,
      { articles: false, project },
    );
    return new Blob(chunks);
  }

  const backup = await snapshot(false);
  const entries = await readBackupSnapshot(backup, () => true, false);
  assert.deepEqual(
    entries.map((entry) => entry.post),
    cards,
  );
  const shared = await (await snapshot(true)).text();
  assert.doesNotMatch(shared, /avatarOverride|avatarUrl|images\.example/);
  assert.ok(!shared.includes(alpha));
  assert.ok(shared.includes(blue));
  assert.deepEqual(await saved(post.id), post);
});
