import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { readPageMetadata } from '../src/lib/bookmark';
import { readPixivWork } from '../src/lib/pixiv';
import {
  getCaptureActions,
  getSettings,
  listPosts,
  setCaptureActions,
  updateSettings,
} from '../src/lib/repository';
import { socialOrigins, type SocialNetwork } from '../src/lib/social';
import { handleSocialRequest } from '../src/lib/social-capture';
import { postInfoInTab } from '../src/lib/tab-metadata';
import { UserError } from '../src/lib/user-error';
import { readVideoThumbnail } from '../src/lib/video-thumbnail';

// background.ts が送信元を確認した後を再現する。実際のタブと公開APIには接続しない。
async function session(
  t: TestContext,
  service: SocialNetwork,
  path: string,
  action: 'like' | 'bookmark' = 'like',
) {
  const origin = socialOrigins[service];
  const url = origin + path;
  const before = await getSettings();
  const actions = await getCaptureActions(service, origin);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  type Call = { func: unknown; target: unknown; args: unknown[] };
  const calls: Call[] = [];
  const state = {
    allowed: true,
    result: async (_func: unknown): Promise<unknown> => undefined,
  };
  t.after(async () => {
    await setCaptureActions(service, origin, actions);
    await updateSettings(before);
    if (previous) Object.defineProperty(globalThis, 'chrome', previous);
    else Reflect.deleteProperty(globalThis, 'chrome');
  });

  const chrome = {
    permissions: { contains: async () => state.allowed },
    scripting: {
      getRegisteredContentScripts: async () => [
        { id: 'truefav-social-' + new URL(origin).hostname, matches: [origin + '/*'] },
      ],
      async executeScript(call: Call) {
        calls.push(call);
        return [{ result: await state.result(call.func) }];
      },
    },
  };
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: chrome });
  await updateSettings({ confirmBeforeSave: true });
  await setCaptureActions(service, origin, [action]);
  const context = { origin, service, pageUrl: url, documentId: 'original', tab: { id: 9, url, title: '' } };
  const save = (postedAt?: string) =>
    handleSocialRequest({ type: 'SOCIAL_SAVE', url, action, postedAt }, context);
  const preview = async (postedAt?: string) => {
    const card = await save(postedAt);
    assert.ok(card && 'kind' in card && card.kind === 'bookmark' && card.review);
    assert.equal(card.url, url);
    assert.equal(card.review.action, action);
    assert.ok(!(await listPosts()).some((p) => p.url === url));
    return card;
  };
  return { context, url, origin, calls, state, save, preview };
}

test('初回保存で操作した投稿と別の動画の日時・タイトル・画像を混ぜない', async (t) => {
  const { origin, context, calls, preview } = await session(t, 'youtube', '/watch?v=initial0123');
  context.pageUrl = origin + '/feed/subscriptions';
  context.tab.url = origin + '/watch?v=other000111';
  context.tab.title = '別の動画 - YouTube';
  const card = await preview();
  assert.notEqual(card.title, '別の動画');
  assert.equal(card.postedAt, undefined);
  assert.equal(card.pageImage, undefined);
  assert.deepEqual(calls, []);
});

test('ニコニコの短縮URLでも同じ動画ならタブ名を採用し、移動後の画像は読まない', async (t) => {
  const { context, calls, preview } = await session(t, 'niconico', '/watch/sm8942066');
  context.tab.url = 'https://nico.ms/sm8942066';
  context.tab.title = '湖のほとり - ニコニコ動画';
  assert.equal((await preview()).title, '湖のほとり');
  context.tab.url = 'https://nico.ms/sm8942067';
  assert.notEqual((await preview()).title, '湖のほとり');
  assert.deepEqual(
    calls.map((c) => c.func),
    [readPageMetadata, readPageMetadata],
  );
});

test('ニコニコ動画では日付が判明済みでも同じ文書から作品タグ・投稿者と画像を取得する', async (t) => {
  const { url, calls, state, preview } = await session(t, 'niconico', '/watch/sm8942065');
  const image = 'https://nicovideo.cdn.nimg.jp/thumbnails/8942065/8942065.1234.L';
  const nicoAuthor = { name: '山の風', id: '154' };
  state.result = async (func) =>
    func === readVideoThumbnail
      ? image
      : { url, nicoAuthor, nicoTags: ['山道'], publicationDates: ['2026-01-02'], memo: '取り込まない' };
  const card = await preview('2026-01-01');
  assert.deepEqual(
    calls.map((c) => c.func),
    [readPageMetadata, readVideoThumbnail],
  );
  for (const { target } of calls) assert.deepEqual(target, { tabId: 9, documentIds: ['original'] });
  assert.equal(card.postedAt, '2026-01-01');
  assert.deepEqual(card.nicoAuthor, nicoAuthor);
  assert.deepEqual(card.nicoTags, ['山道']);
  assert.equal(card.pageImage, image);
  assert.equal(card.memo, undefined);
});

test('静画のクリップでは同じ文書を一度だけ読み、作品IDの一致する画像だけを使う', async (t) => {
  const { url, calls, state, preview, context } = await session(t, 'seiga', '/seiga/im8942068', 'bookmark');
  const image = 'https://lohas.nicoseiga.jp/thumb/8942068i';
  const nicoAuthor = { name: '木陰', id: '48' };
  const extra = { nicoAuthor, nicoTags: ['自然'], publicationDates: ['2026-01-01'] };
  const seigaThumbnails = [image.replace('8942068', '8942067'), image + '?sig=private', image];
  state.result = async () => ({ url: url + '?from=home', seigaThumbnails, ...extra });
  const card = await preview();
  assert.deepEqual(calls, [
    {
      func: readPageMetadata,
      target: { tabId: 9, documentIds: ['original'] },
      args: [null, true, true, true, true],
    },
  ]);
  assert.equal(card.pageImage, image);
  assert.deepEqual(card.nicoAuthor, nicoAuthor);
  assert.deepEqual(card.nicoTags, extra.nicoTags);
  assert.equal(card.postedAt, '2026-01-01');
  assert.ok(!('seigaThumbnails' in card));

  state.result = async () => ({ url: url + '1', seigaThumbnails, ...extra });
  assert.equal((await preview()).pageImage, undefined);
  context.pageUrl = context.tab.url = context.origin + '/ranking';
  state.result = async () => ({ url, seigaThumbnails });
  assert.equal((await preview()).pageImage, undefined);
  assert.equal(calls.length, 2);
});

test('手動保存でも静画の候補を照合し、読み取り不可や不正な画像URLならリンクだけ残す', async (t) => {
  const { url, calls, state } = await session(t, 'seiga', '/seiga/im8942069');
  const image = 'https://lohas.nicoseiga.jp/thumb/8942069q';
  state.result = async () => ({ url, seigaThumbnails: [image] });
  assert.equal((await postInfoInTab(9, url))?.pageImage, image);
  assert.equal(calls[0].args[4], true);
  state.result = async () => ({ url, seigaThumbnails: [image + '?s=key'], pageImage: image });
  assert.equal((await postInfoInTab(9, url))?.pageImage, undefined);
  state.result = async () => {
    throw new Error('Not permitted');
  };
  assert.equal(await postInfoInTab(9, url), undefined);
});

test('pixiv一覧からは作品専用の読み取りだけを呼び、一覧全体の日時を使わない', async (t) => {
  const { origin, context, calls, state, preview } = await session(t, 'pixiv', '/artworks/241352');
  context.pageUrl = context.tab.url = origin + '/ranking.php';
  state.result = async () => ({ title: '星を探す', author: '冬' });
  const card = await preview();
  assert.deepEqual(
    calls.map((c) => c.func),
    [readPixivWork],
  );
  assert.equal(card.title, '星を探す');
  assert.equal(card.postedAt, undefined);
});

test('公開APIの日時を優先し、取得できなければカードの日付とリンクだけで確認できる', async (t) => {
  const { calls, preview } = await session(t, 'misskey', '/notes/initialCard');
  const api = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      id: 'initialCard',
      visibility: 'public',
      text: '散歩',
      user: { username: 'sample' },
      createdAt: '2026-03-01',
    }),
  );
  const post = await preview('2026-04-01');
  assert.equal(post.postedAt, '2026-03-01');
  assert.equal(post.text, '散歩');
  assert.equal(post.social?.author?.handle, 'sample@misskey.io');
  api.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  const link = await preview('2026-04-01');
  assert.equal(link.postedAt, '2026-04-01');
  assert.equal(link.text, '');
  assert.equal(link.social?.author, undefined);
  assert.deepEqual(calls, []);
});

test('初回保存の途中でサイト許可または操作がオフになった場合は即時保存しない', async (t) => {
  const { origin, url, state, save, calls } = await session(t, 'youtube', '/watch?v=cancel00021');
  await updateSettings({ confirmBeforeSave: false });
  state.result = async () => {
    state.allowed = false;
  };
  await assert.rejects(save('2026-02-02'), UserError);
  state.allowed = true;
  state.result = async () => {
    await setCaptureActions('youtube', origin, []);
  };
  await assert.rejects(save('2026-02-02'), UserError);
  await assert.rejects(save('2026-02-02'), UserError);
  assert.equal(calls.length, 2);
  assert.ok(!(await listPosts()).some((p) => p.url === url));
});
