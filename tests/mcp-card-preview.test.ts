import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { cardSharing } from '../src/lib/mcp-card-preview';
import {
  getMeta,
  removePosts,
  saveBookmark,
  saveNote,
  setMeta,
  updateAnnotations,
} from '../src/lib/repository';
import { attached } from './image-fixture';

const remote = 'truefav-mcp-remote';
const local = 'truefav-mcp-export';
const tag = 'preview-scope';
const day = 86_400_000;
const fields = {
  tag,
  files: false,
  memos: true,
  problem: false,
  paused: false,
  unverified: false,
};

async function isolated(t: TestContext) {
  const original = await Promise.all([getMeta(remote), getMeta(local)]);
  const ids: string[] = [];
  t.after(async () => {
    await setMeta(remote, original[0]);
    await setMeta(local, original[1]);
    await removePosts(ids);
  });
  await setMeta(remote, undefined);
  await setMeta(local, undefined);
  t.mock.method(globalThis, 'fetch', () => assert.fail('Preview must not contact a server'));
  return ids;
}

function cloud(state: object, allowed: string[] = []) {
  return setMeta(remote, {
    token: 'no-token-in-preview',
    inbox: { key: 'private-key', allowed },
    state: { ...fields, ...state },
  });
}

test('このカードを読める範囲と変更できる範囲を分け、PCファイルにクラウドの権限を混ぜない', async (t) => {
  const ids = await isolated(t);
  const note = await saveNote({ memo: '- [ ] 作業', tags: [tag] });
  const book = await saveBookmark(
    {
      title: '資料',
      url: 'https://preview.example.org/sample',
      text: '',
      memo: '本文',
      tags: [tag],
    },
    'new',
  );
  const art = await saveBookmark(
    {
      title: '作品',
      url: 'https://www.pixiv.net/artworks/123450789',
      text: '',
      memo: '- [ ] 確認',
      tags: [tag],
    },
    'new',
  );
  ids.push(note.id, book.id, art.id);
  const updatedAt = Date.now() + 1000;
  await cloud({ updatedAt }, ['note', 'bookmark', 'check']);
  await setMeta(local, {
    digest: 'fake',
    inbox: { key: 'local-secret', allowed: ['replace', 'tags'] },
    state: { ...fields, updatedAt, articles: false, images: false },
  });
  const [remoteNote, localNote] = await cardSharing(note, true);
  assert.deepEqual(remoteNote.edits, ['check']);
  assert.deepEqual(localNote.edits, ['tags', 'replace']);
  assert(!JSON.stringify(localNote).includes('local-secret'));
  assert.deepEqual((await cardSharing(book, true))[0].edits, []);
  await cloud({ updatedAt }, ['replace']);
  assert.deepEqual((await cardSharing(note, true))[0].edits, ['check', 'replace']);
  assert.deepEqual((await cardSharing(art, true))[0].edits, []);
  await cloud({ updatedAt, memos: false }, ['append']);
  const [preview] = await cardSharing(book, true);
  assert.equal(preview.fields?.memo, undefined);
  assert.deepEqual(preview.edits, ['append']);
  assert.equal((await cardSharing(note, true))[0].edits, undefined);
});

test('長いチェックリストは検索索引・分割側の全文・接続の対応状況で操作を区別する', async (t) => {
  const ids = await isolated(t);
  const updatedAt = Date.now() + 1000;
  for (const size of [240, 2000]) {
    const note = await saveNote({ memo: '始'.repeat(size) + '\n- [x] 最後の確認', tags: [tag] });
    ids.push(note.id);
    const split = { fullMemos: false, articles: false };
    await cloud({ updatedAt, split }, ['replace']);
    const [legacy] = await cardSharing(note, true);
    assert.deepEqual(legacy.edits, []);
    assert(legacy.limitedChecks && legacy.limitedReplacement);
    await cloud({ updatedAt, split, longChecklist: true }, ['check']);
    const [partial] = await cardSharing(note, true);
    assert.equal(partial.memoExcerpt, size === 2000);
    assert.deepEqual(partial.edits, size === 2000 ? [] : ['check']);
    await cloud({ updatedAt, split: { ...split, fullMemos: true }, longChecklist: true }, ['replace']);
    const [full] = await cardSharing(note, true);
    assert.deepEqual(full.edits, ['check']);
    assert(!full.memoExcerpt && !full.limitedChecks && full.limitedReplacement);
  }
});

test('AI共有の確認は保存済みの1件のみ。単独メモ、ファイル、サイト名、指定タグ、全件の範囲を守る', async (t) => {
  const ids = await isolated(t);
  const note = await saveNote({ memo: '公開しない内容', tags: [tag] });
  const file = await saveBookmark(
    { title: 'File', url: 'https://drive.google.com/file/d/preview-only/view', text: '', tags: [tag] },
    'new',
  );
  const web = await saveBookmark({ title: 'Title', url: 'https://preview.example.org/scope', text: 'Text' });
  ids.push(note.id, file.id, web.id);
  const updatedAt = Date.now() + 1000;
  assert.deepEqual(await cardSharing(note, true), []);
  await cloud({ updatedAt, memos: 'false' });
  await assert.rejects(cardSharing(note, true), /Invalid TrueFav sharing index/);
  await cloud({ updatedAt, memos: false });
  for (const [item, reason] of [
    [note, 'note'],
    [file, 'file'],
    [web, 'tag'],
  ] as const) {
    const [preview] = await cardSharing(item, true);
    assert.equal(preview.reason, reason);
    assert.equal(preview.status, 'excluded');
    assert.equal(preview.fields, undefined);
    assert.doesNotMatch(JSON.stringify(preview), /公開しない内容|no-token|private-key/);
  }
  await cloud({ updatedAt, tag: 'preview.example.org' });
  assert.equal((await cardSharing(web, true))[0].reason, 'site');
  await cloud({ updatedAt, tag: '', all: true });
  assert.equal((await cardSharing(file, true))[0].reason, 'file');
  const [shared] = await cardSharing(note, true);
  assert.equal(shared.fields?.memo, note.memo);
  assert.equal(shared.fields?.url, undefined);
  assert.doesNotMatch(JSON.stringify(shared), /truefav-note|no-token|private-key/);
  await updateAnnotations(web.id, { text: '別タブの変更' });
  await assert.rejects(cardSharing(web, true), /Card changed/);
});

test('クラウドの通常・分割とPC共有を区別し、下書き・非公開メモ・未許可の画像をプレビューから外す', async (t) => {
  const ids = await isolated(t);
  const post = await saveBookmark(
    {
      title: 'Title',
      url: 'https://preview.example.org/details',
      text: '文'.repeat(1999) + '🌞',
      memo: '内'.repeat(2100),
      tags: [tag],
      attachments: attached(),
    },
    'new',
    { text: '記事本文の内容', truncated: false },
  );
  ids.push(post.id);
  const updatedAt = Date.now() + 1000;
  await cloud({ updatedAt });
  await setMeta(local, {
    digest: 'fake',
    state: { ...fields, updatedAt, memos: false, articles: true, images: true },
  });
  const [normal, pc] = await cardSharing({ ...post, memo: '下書き' }, true);
  assert.equal(normal.fields?.memo, '内'.repeat(2000));
  assert.equal(normal.fields?.text, '文'.repeat(1999));
  assert.equal(normal.truncated, true);
  assert.equal(normal.fields?.article, undefined);
  assert.equal(normal.fields?.images, undefined);
  assert.equal(normal.imagesExcluded, true);
  assert.equal(pc.fields?.memo, undefined);
  assert.equal(pc.fields?.images, 1);
  // モバイルでは端末のPC共有設定が混在してもクラウド接続だけを案内する。
  assert.deepEqual(await cardSharing(post, true, Date.now(), true), [normal]);
  assert.equal(pc.fields?.article, '記事本文の内容');
  assert.doesNotMatch(JSON.stringify([normal, pc]), /下書き|UklGR/);
  await cloud({ updatedAt, split: { articles: true, fullMemos: true } });
  const [expanded] = await cardSharing(post, true);
  assert.equal(expanded.fields?.memo, post.memo);
  assert.equal(expanded.fields?.article, '記事本文の内容');
  assert.equal(expanded.split, true);
  assert.equal((await cardSharing(post))[0].fields, undefined);
});

test('pixiv閲覧リンクは共有範囲と各接続の許可に従い、通信せずに元のURLと並べる', async (t) => {
  const ids = await isolated(t);
  const url = 'https://www.pixiv.net/artworks/123456789';
  const link = 'https://www.phixiv.net/artworks/123456789';
  const post = await saveBookmark({ title: '作品', url, text: '', tags: [tag] }, 'new');
  ids.push(post.id);
  const updatedAt = Date.now() + 1000;
  await cloud({ updatedAt });
  await setMeta(local, {
    digest: 'fake',
    state: {
      ...fields,
      updatedAt,
      articles: false,
      images: false,
      phixiv: true,
      revision: crypto.randomUUID(),
      artworkGrants: ['123456789'],
    },
  });
  const [normal, pc] = await cardSharing(post, true);
  assert.equal(normal.fields?.url, url);
  assert.equal(normal.fields?.phixivUrl, undefined);
  assert.equal(pc.fields?.url, url);
  assert.equal(pc.fields?.phixivUrl, link);
  await setMeta(local, { digest: 'fake', state: { ...fields, updatedAt, articles: false, images: false } });
  for (const split of [undefined, { articles: false, fullMemos: false }]) {
    await cloud({ updatedAt, phixiv: true, split });
    const [old] = await cardSharing(post, true);
    assert.equal(old.fields?.phixivUrl, undefined);
    assert.equal(old.artwork?.permitted, false);
    await cloud({ updatedAt, phixiv: true, split, artworkGrants: ['123456789'] });
    const [enabled, disabled] = await cardSharing(post, true);
    assert.equal(enabled.fields?.url, url);
    assert.equal(enabled.fields?.phixivUrl, link);
    assert.equal(disabled.fields?.phixivUrl, undefined);
    assert.equal((await cardSharing(post))[0].fields, undefined);
  }
  await cloud({ updatedAt, tag: 'other', phixiv: true });
  assert.equal((await cardSharing(post, true))[0].fields, undefined);
  await cloud({ updatedAt, phixiv: 'true' });
  await assert.rejects(cardSharing(post, true), /Invalid TrueFav sharing index/);
  await cloud({ updatedAt, phixiv: true, phixivImages: true, artworkGrants: ['123456789'] });
  const [withoutPath] = await cardSharing(post, true);
  assert.equal(withoutPath.phixivImageUnavailable, true);
  assert.equal(withoutPath.fields?.phixivImageUrl, undefined);
});

test('保存済みの作品情報を使い、クラウドとPCで許可した場合だけ画像URLを表示する', async (t) => {
  const ids = await isolated(t);
  const path = 'img-master/img/2026/03/04/12/56/00/123456780_p0_master1200.jpg';
  const post = await saveBookmark(
    {
      url: 'https://www.pixiv.net/artworks/123456780',
      title: '模擬作品',
      text: '',
      tags: [tag],
      pixiv: { previewUrl: 'https://i.pximg.net/' + path },
    },
    'new',
  );
  ids.push(post.id);
  const updatedAt = Date.now() + 1000;
  const image = 'https://www.phixiv.net/i/' + path;
  for (const enabled of [false, true]) {
    await setMeta(local, {
      digest: 'fake',
      state: {
        ...fields,
        updatedAt,
        articles: false,
        images: false,
        phixiv: true,
        revision: crypto.randomUUID(),
        artworkGrants: ['123456780'],
        ...(!enabled && { phixivImages: true }),
      },
    });
    for (const split of [undefined, { articles: false, fullMemos: false }]) {
      await cloud({
        updatedAt,
        phixiv: true,
        artworkGrants: ['123456780'],
        ...(enabled && { phixivImages: true }),
        split,
      });
      const [remote, pc] = await cardSharing(post, true);
      assert.equal(remote.fields?.phixivImageUrl, enabled ? image : undefined);
      assert.equal(pc.fields?.phixivImageUrl, enabled ? undefined : image);
      assert.equal(remote.phixivImageUnavailable, undefined);
      assert.equal(pc.phixivImageUnavailable, undefined);
    }
  }
});

test('共有対象と更新の遅れ、期限切れ、停止中、更新失敗を区別する', async (t) => {
  const ids = await isolated(t);
  const post = await saveNote({ memo: '状態のテスト', tags: [tag] });
  ids.push(post.id);
  const updatedAt = Date.parse(post.updatedAt);
  const status = async (now: number) => (await cardSharing(post, true, now))[0].status;
  await cloud({ updatedAt: updatedAt - 1 });
  assert.equal(await status(updatedAt), 'pending');
  await cloud({ updatedAt: updatedAt - 1, tag: 'other' });
  assert.equal(await status(updatedAt), 'excluded');
  await cloud({ updatedAt, shareDays: 30 });
  assert.equal(await status(updatedAt + 29 * day), 'eligible');
  assert.equal(await status(updatedAt + 30 * day), 'expired');
  await cloud({ updatedAt, paused: true });
  assert.equal(await status(updatedAt), 'paused');
  await cloud({ updatedAt, problem: true });
  assert.equal(await status(updatedAt), 'error');
  await cloud({ updatedAt: 0, unverified: true });
  assert.equal(await status(updatedAt), 'error');
});
