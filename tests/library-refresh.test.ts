import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import type { Bookmark } from '../src/lib/types';

const page: Bookmark = {
  id: 'library-refresh-sample',
  kind: 'bookmark',
  title: '読書',
  text: '',
  tags: [],
  url: 'https://example.org/library-refresh',
  savedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

async function fixture(t: TestContext, readPins = async () => false) {
  const window = new Window();
  for (const name of ['document', 'location'] as const) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const { createLibraryRefresh } = await import('../src/ui/library-refresh');
  const { library } = await import('../src/ui/library-state');
  const original = { ...library };
  t.after(() => {
    Object.assign(library, original);
    return window.happyDOM.close();
  });

  library.posts = [page];
  library.trash = [];
  library.loadFailed = false;
  const calls: string[] = [];
  const refresh = createLibraryRefresh({
    async readPins() {
      calls.push('read');
      return readPins();
    },
    track: () => calls.push('track'),
    render: () => calls.push('render'),
    afterRefresh: () => calls.push('schedule'),
  });
  return { ...refresh, calls, library };
}

test('単独の保存は差分だけを描画し、複数の通知が重なると端末から読み直す', async (t) => {
  const { refresh, queueRefresh, calls, library } = await fixture(t);
  const item = { ...page, memo: '追記', updatedAt: '2026-01-02T00:00:00.000Z' };
  queueRefresh(new Map([[page.id, { previous: page.updatedAt, item }]]));
  await refresh();
  assert.deepEqual(library.posts, [item]);
  assert.deepEqual(calls, ['track', 'render', 'schedule']);

  calls.length = 0;
  queueRefresh();
  queueRefresh(new Map([[page.id, { previous: item.updatedAt, item: page }]]));
  await refresh();
  assert.deepEqual(calls, ['read', 'track', 'render', 'schedule']);
  assert.ok(!library.posts.some((p) => p.id === page.id));
});

test('遅れて完了した読み込みは一覧を上書きせず、自動処理を二重に開始しない', async (t) => {
  let finish!: (value: boolean) => void;
  const delayed = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  let first = true;
  const { refresh, calls, library } = await fixture(t, async () => {
    if (!first) return false;
    first = false;
    return delayed;
  });

  const previous = refresh();
  await refresh();
  const current = library.posts;
  finish(false);
  await previous;

  assert.equal(library.posts, current);
  assert.deepEqual(calls, ['read', 'read', 'track', 'render', 'schedule']);
});
