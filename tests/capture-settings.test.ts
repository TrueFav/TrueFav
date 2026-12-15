import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import {
  actionSettingsKey,
  captureActions,
  captureOrigins,
  socialLabel,
  socialSource,
  supportedActions,
  type CaptureService,
} from '../src/lib/social';
import { getCaptureActions, getMeta, savePost, setCaptureActions, setMeta } from '../src/lib/repository';
import { createBookmark } from '../src/lib/bookmark';
import { startSocialCapture } from '../src/content/social';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';

test('connected services offer independent actions, Meta and Reddit stay manual, X comes first and preserves its existing default', () => {
  const services = Object.keys(captureOrigins) as CaptureService[];
  assert.equal(services[0], 'x');
  assert.equal(services.length, 12);
  for (const site of services) {
    const all = supportedActions(site);
    assert.deepEqual(
      all,
      site === 'youtube' || site === 'niconico' ? ['like', 'bookmark', 'later'] : ['like', 'bookmark'],
    );
    if (site === 'instagram' || site === 'threads' || site === 'reddit') {
      assert.deepEqual(captureActions(site), []);
      assert.deepEqual(captureActions(site, all), []);
      continue;
    }
    assert.deepEqual(captureActions(site), site === 'x' ? ['like'] : all);
    for (const key of all) assert.deepEqual(captureActions(site, [key, key, 'wrong']), [key]);
    assert.deepEqual(captureActions(site, []), []);
  }
  assert.deepEqual(captureActions('instagram', ['later']), []);
});

test('each instance remembers its own choices including an empty selection and X shares both hostnames', async () => {
  const a = 'https://a.example',
    b = 'https://b.example';
  const backup = await getMeta(actionSettingsKey(captureOrigins.x));
  try {
    await setCaptureActions('x', captureOrigins.x, ['bookmark']);
    assert.deepEqual(await getCaptureActions('x', 'https://twitter.com'), ['bookmark']);
    await setCaptureActions('misskey', a, ['like']);
    await setCaptureActions('misskey', b, []);
    assert.deepEqual(await getCaptureActions('misskey', a), ['like']);
    assert.deepEqual(await getCaptureActions('misskey', b), []);
    assert.deepEqual(await getCaptureActions('misskey', captureOrigins.misskey), ['like', 'bookmark']);
  } finally {
    await setMeta(actionSettingsKey(captureOrigins.x), backup);
  }
});

test('X bookmarks keep the original save time and edits across repeated captures and backups', async () => {
  const post = {
    kind: 'post' as const,
    source: 'bookmark' as const,
    id: '5151151322',
    url: 'https://x.com/test/status/5151151322',
    author: { name: 'テスト', handle: 'test' },
    postedAt: null,
    text: '本文',
    media: [],
    links: [],
  };
  const first = await savePost({ ...post, source: 'like', tags: ['資料'] });
  const next = await savePost(post);
  assert.equal(next.savedAt, first.savedAt);
  assert.deepEqual(next.tags, first.tags);
  for (const [fmt, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    assert.deepEqual(parseImport(encode([next]), fmt).posts, [next]);
  }
});

test('YouTube can record only Watch Later even if playlist capture is disabled', async () => {
  const url = captureOrigins.youtube + '/watch?v=demo1234567';
  const win = new Window({ url });
  const doc = win.document as unknown as Document;
  let click!: (event: unknown) => void;
  const stub = {
    defaultView: win,
    addEventListener(name: string, fn: typeof click) {
      if (name === 'click') click = fn;
    },
    removeEventListener() {},
  } as unknown as Document;
  const actions: string[] = [];
  const stop = startSocialCapture(stub, {
    enabled: (key) => key === 'later',
    async save(link, key) {
      actions.push(key);
      return createBookmark({ url: link, title: '', text: '' });
    },
    saved() {},
    failed(error) {
      throw error;
    },
  });
  try {
    doc.body.innerHTML =
      '<ytd-watch-metadata><button aria-label="高評価" aria-pressed="false"></button><button aria-label="保存"></button></ytd-watch-metadata>' +
      '<ytd-add-to-playlist-renderer><button role="checkbox" aria-checked="false">音楽</button><button role="checkbox" aria-checked="false">後で見る</button></ytd-add-to-playlist-renderer>';
    for (const target of doc.querySelectorAll('button')) {
      click({ isTrusted: true, button: 0, target });
      if (target.hasAttribute('aria-checked')) target.setAttribute('aria-checked', 'true');
      if (target.hasAttribute('aria-pressed')) target.setAttribute('aria-pressed', 'true');
    }
    await new Promise((resolve) => setTimeout(resolve, 830));
    assert.deepEqual(actions, ['later']);
    assert.equal(socialLabel(socialSource(url, actions)!), 'YouTube · 後で見る');
    assert.equal(
      socialLabel(socialSource(captureOrigins.niconico + '/watch/sm991', ['later', 'bookmark'])!),
      'ニコニコ動画 · マイリスト・あとで見る',
    );
  } finally {
    stop();
    await win.happyDOM.close();
  }
});
