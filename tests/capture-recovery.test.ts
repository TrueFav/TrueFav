import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { captureCandidate } from '../src/content/capture-candidate';
import { validateCaptureRecovery } from '../src/lib/capture-recovery';
import { recoveryUrl } from '../src/lib/capture-recovery-url';
import {
  getSettings,
  getCaptureActions,
  listPosts,
  setCaptureActions,
  updateSettings,
} from '../src/lib/repository';
import { captureOrigins as origins } from '../src/lib/social';
import { UserError } from '../src/lib/user-error';

test('同じ投稿のリンクは一つにまとめ、引用・投稿本文・曖昧な候補・外部リンクを手動保存へ渡さない', async (t) => {
  const win = new Window({ url: 'https://x.com/feed/status/998' });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  const post = (path: string) => '<a href="' + path + '"><time>昨日</time></a>';
  const fixture = (markup: string) => {
    doc.body.innerHTML = '<article>' + markup + '<button>Like</button></article>';
    return captureCandidate('x', doc.querySelector('button')!);
  };
  const valid = post('/fixture/status/124?src=abc');
  assert.equal(fixture(valid + valid), 'https://x.com/fixture/status/124');
  assert.equal(
    fixture(valid + '<blockquote>' + post('/quote/status/82') + '</blockquote>'),
    'https://x.com/fixture/status/124',
  );
  for (const markup of [
    '',
    valid + post('/fixture/status/125'),
    '<blockquote>' + valid + '</blockquote>',
    '<div data-testid="tweetText">' + valid + '</div>',
    '<article>' + valid + '</article>',
    '<div hidden>' + valid + '</div>',
    '<span role="link">' + valid + '</span>',
    '<a href="/fixture/status/124">本文</a>',
    post('https://example.org/fixture/status/124'),
    post('https://name@x.com/fixture/status/124'),
    post('/i/status/124'),
    post('/fixture/status/124/photo/1'),
  ])
    assert.equal(fixture(markup), undefined, markup);
  fixture(valid);
  doc.querySelector('article')!.setAttribute('data-href', '/someone/status/912');
  assert.equal(captureCandidate('x', doc.querySelector('button')!), undefined);
});

test('動画や作品はページと正規URLの一致を確認し、切り替え中や複数指定では推測しない', async (t) => {
  const win = new Window({ url: 'https://www.youtube.com/watch?v=abcdefghijk&t=10' });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  doc.body.innerHTML = '<ytd-watch-metadata><button>Like</button></ytd-watch-metadata>';
  const read = () => captureCandidate('youtube', doc.querySelector('button')!);
  assert.equal(read(), undefined);
  const link = doc.createElement('link');
  link.rel = 'canonical';
  link.href = '/watch?v=abcdefghijk';
  doc.head.append(link);
  assert.equal(read(), 'https://www.youtube.com/watch?v=abcdefghijk');
  link.href = '/watch?v=abcde123456';
  assert.equal(read(), undefined);
  assert.equal(
    recoveryUrl('youtube', origins.youtube, origins.youtube + '/watch?v=abcdefghijk&v=abcde123456'),
    undefined,
  );
  assert.equal(
    recoveryUrl('pixiv', origins.pixiv, origins.pixiv + '/artworks/98765?p=1'),
    origins.pixiv + '/artworks/98765',
  );
  assert.equal(
    recoveryUrl('bluesky', origins.bluesky, origins.bluesky + '/profile/example.com/post/abcde?ref=1'),
    origins.bluesky + '/profile/example.com/post/abcde',
  );
  assert.equal(recoveryUrl('bluesky', origins.youtube, origins.youtube + '/watch?v=abcdefghijk'), undefined);
});

test('復旧要求の送信元・タブ・権限と操作を照合し、検証自体ではカードを作成しない', async (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', { value: { runtime: { id: 'fixture' } }, configurable: true });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'chrome', before);
    else Reflect.deleteProperty(globalThis, 'chrome');
  });
  const context = { origin: origins.x, service: 'x' } as const;
  const page = origins.x + '/home';
  const url = origins.x + '/fixture/status/124';
  const sender = {
    id: 'fixture',
    frameId: 0,
    url: page,
    origin: origins.x,
    tab: { id: 1, active: true, incognito: false, url: page } as chrome.tabs.Tab,
  };
  const request = { type: 'RECOVER_CAPTURE', action: 'like', url } as const;
  const validate = (change: chrome.runtime.MessageSender) =>
    validateCaptureRecovery(request, { ...sender, ...change }, context);
  // 一括実行では別の検証のカードも残っている。前後で内容ごと照合する。
  const original = await listPosts();
  const settings = await getSettings();
  const actions = await getCaptureActions('x', origins.x);
  t.after(async () => {
    await setCaptureActions('x', origins.x, actions);
    await updateSettings(settings);
  });
  await updateSettings({ captureEnabled: true });
  await setCaptureActions('x', origins.x, ['like']);
  assert.equal(await validate({}), url);
  assert.equal(await validateCaptureRecovery({ ...request, url: undefined }, sender, context), undefined);
  for (const change of [
    { id: 'other' },
    { origin: 'https://example.com' },
    { frameId: 1 },
    { tab: { ...sender.tab, incognito: true } },
    { tab: { ...sender.tab, active: false } },
    { tab: { ...sender.tab, url: 'https://example.com/' } },
  ])
    await assert.rejects(validate(change), UserError);
  for (const other of [
    url + '?ref=secret',
    origins.x + '/',
    'https://example.com/fixture/status/124',
    'javascript:void(0)',
  ])
    await assert.rejects(validateCaptureRecovery({ ...request, url: other }, sender, context), UserError);
  await assert.rejects(
    validateCaptureRecovery({ ...request, action: 'bookmark' }, sender, context),
    UserError,
  );
  await updateSettings({ captureEnabled: false });
  await assert.rejects(validate({}), UserError);
  assert.deepEqual(await listPosts(), original);
});
