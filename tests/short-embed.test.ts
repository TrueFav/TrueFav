import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveShortEmbed,
  shortEmbedDestination,
  shortEmbedSource,
  shortPlugin,
} from '../src/integrations/embeds/short-embed';
import { createShortQueue } from '../src/integrations/embeds/short-embed-queue';
import type { Bookmark } from '../src/lib/types';

const url = 'https://t.co/abc123?s=secret#fragment';
const link: Bookmark = {
  kind: 'bookmark',
  id: 'test',
  url,
  title: 't.co',
  text: '',
  tags: [],
  savedAt: '',
  updatedAt: '',
};
const active = () => true;
const x = 'https://x.com/demo/status/123456';
const tiktok = 'https://www.tiktok.com/@demo/video/7180556415546731777';

test('短縮元は未補完の対応リンクだけ。追跡用の値は送らず保存したURLはそのまま', async () => {
  const source = shortEmbedSource(link)!;
  assert.deepEqual(source, { service: 'x', url: 'https://t.co/abc123' });
  assert.deepEqual(shortEmbedSource({ ...link, title: '保存した投稿', postedAt: '2026-01-01' }), source);
  assert.equal(
    shortEmbedSource({ ...link, title: '保存した投稿', pageImage: 'https://example.org/image.jpg' }),
    undefined,
  );
  assert.equal(shortEmbedSource({ ...link, title: '保存した投稿', textEdited: true }), undefined);
  assert.equal(shortEmbedSource({ ...link, text: '本文' }), undefined);
  for (const path of [
    'https://t.co.evil.test/abc',
    'https://t.co/a/b',
    'https://t.co/',
    'http://t.co/link',
    'https://vt.tiketok.com/test',
  ]) {
    assert.equal(shortEmbedSource({ ...link, url: path, title: '' }), undefined);
  }
  assert.equal(
    await resolveShortEmbed(
      source,
      async (service, href, first) => {
        assert.equal(service, 'x');
        assert.equal(href, 'https://t.co/abc123');
        assert.equal(first, true);
        return x + '?q=not-needed';
      },
      active,
    ),
    x,
  );
  assert.equal(link.url, url);
  for (const other of [
    tiktok,
    'https://example.org',
    'https://x.com/demo',
    'https://t.co/another',
    'https://x.com/messages/123',
  ]) {
    assert.equal(await resolveShortEmbed(source, async () => other, active), undefined);
  }
});
test('通常URLの指定は対応する投稿だけ。途中でカードを閉じたら結果を使わない', async () => {
  assert.equal(shortEmbedDestination('x', 'https://twitter.com/demo/status/123456?s=9'), x);
  assert.equal(shortEmbedDestination('tiktok', tiktok + '?a=b'), tiktok);
  assert.equal(shortEmbedDestination('tiktok', x), undefined);
  assert.equal(shortEmbedDestination('tiktok', 'https://vm.tiktok.com/ABC'), undefined);
  const source = shortEmbedSource(link)!;
  assert.equal(
    await resolveShortEmbed(
      source,
      async () => assert.fail(),
      () => false,
    ),
    undefined,
  );
  let open = true;
  assert.equal(
    await resolveShortEmbed(
      source,
      async () => {
        open = false;
        return x;
      },
      () => open,
    ),
    undefined,
  );
});
test('TikTokはvt・vmのどちらも最大2回。権限要求は最初の操作時だけ', async () => {
  for (const host of ['vt.tiktok.com', 'vm.tiktok.com']) {
    const source = shortEmbedSource({ ...link, url: 'https://' + host + '/Ab1/?ignore=1', title: host })!;
    const steps: string[] = [];
    const result = await resolveShortEmbed(
      source,
      async (service, href, first) => {
        assert.equal(service, 'tiktok');
        steps.push(href);
        return first ? 'https://www.tiktok.com/t/ABC2/?ignore=1' : tiktok;
      },
      active,
    );
    assert.deepEqual(steps, ['https://' + host + '/Ab1/', 'https://www.tiktok.com/t/ABC2/']);
    assert.equal(result, tiktok);
  }
});

test('一覧と詳細は同じ転送結果を共有し、最後の表示を閉じたときだけ通信を止める', async () => {
  const enqueue = createShortQueue();
  const source = shortEmbedSource(link)!;
  const requests: { first: boolean; signal?: AbortSignal }[] = [];
  let reply!: (url: string) => void;
  const redirect = (_: 'x' | 'tiktok', __: string, first: boolean, signal?: AbortSignal) => {
    requests.push({ first, signal });
    return new Promise<string>((resolve) => {
      reply = resolve;
    });
  };
  const list = new AbortController();
  const detail = new AbortController();
  const a = enqueue(source, redirect, list.signal, active);
  const b = enqueue(source, redirect, detail.signal, active);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].first, false);
  list.abort();
  assert.equal(await a, undefined);
  assert.equal(requests[0].signal?.aborted, false);
  reply(x);
  assert.equal(await b, x);
  const c = enqueue(source, redirect, detail.signal, active);
  detail.abort();
  assert.equal(requests[1].signal?.aborted, true);
  reply(x);
  assert.equal(await c, undefined);
});

test('TikTok の転送先は許可中の同じ URL だけで短時間共有し、参照しても延長しない', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000 });
  const reuse = shortPlugin('tiktok')!.reuseMs!;
  assert.equal(reuse, 30_000);
  assert.equal(shortPlugin('x')!.reuseMs, undefined);
  const enqueue = createShortQueue(undefined, reuse);
  const { signal } = new AbortController();
  let checks = 0;
  async function redirect() {
    checks++;
    return tiktok + '?tracking=discard';
  }
  const request = (visible = active, url = 'https://vt.tiktok.com/Ab1/') =>
    enqueue({ service: 'tiktok', url }, redirect, signal, visible);
  assert.equal(await request(), tiktok);
  t.mock.timers.tick(reuse - 1);
  assert.equal(await request(() => false), undefined);
  assert.equal(await request(), tiktok);
  assert.equal(checks, 1);
  assert.equal(await request(active, 'https://vm.tiktok.com/Ab1/'), tiktok);
  t.mock.timers.tick(1);
  assert.equal(await request(), tiktok);
  assert.equal(checks, 3);
  enqueue.clear();
  assert.equal(await request(), tiktok);
  assert.equal(checks, 4);
  enqueue.clear();
});

test('短縮URLの確認失敗や取り消した照会の結果は後で使わない', async () => {
  const enqueue = createShortQueue(undefined, 30_000);
  const source = { service: 'tiktok' as const, url: 'https://vt.tiktok.com/Ab1/' };
  const { signal } = new AbortController();
  assert.equal(await enqueue(source, async () => x, signal, active), undefined);
  let reply!: (url: string) => void;
  const pending = enqueue(
    source,
    () =>
      new Promise<string>((done) => {
        reply = done;
      }),
    signal,
    active,
  );
  enqueue.clear();
  assert.equal(await pending, undefined);
  reply(tiktok);
  const other = 'https://www.tiktok.com/@demo/video/7180556415546731778';
  assert.equal(await enqueue(source, async () => other, signal, active), other);
  enqueue.clear();
});

test('自動確認は同時に2件まで。画面外になった待機中のカードには接続しない', async () => {
  const enqueue = createShortQueue();
  const requests: string[] = [];
  const replies: ((url: string) => void)[] = [];
  const check = (i: number, visible = active) =>
    enqueue(
      { service: 'x', url: 'https://t.co/AbCd' + i },
      async (_, href) => {
        requests.push(href);
        return new Promise<string>((resolve) => replies.push(resolve));
      },
      new AbortController().signal,
      visible,
    );
  let onScreen = true;
  const results = [check(1), check(2), check(3, () => onScreen), check(4)];
  assert.deepEqual(requests, ['https://t.co/AbCd1', 'https://t.co/AbCd2']);
  onScreen = false;
  replies[0](x);
  replies[1]('https://example.org/');
  assert.equal(await results[2], undefined);
  assert.deepEqual(requests, ['https://t.co/AbCd1', 'https://t.co/AbCd2', 'https://t.co/AbCd4']);
  replies[2](x);
  assert.deepEqual(await Promise.all(results), [x, undefined, undefined, x]);
});

test('TikTokの自動確認は2段とも権限要求なし。許可を解除したら次へ進まない', async () => {
  const source = shortEmbedSource({ ...link, title: 'vt.tiktok.com', url: 'https://vt.tiktok.com/Ab1/' })!;
  for (const stop of [true, false]) {
    const steps: boolean[] = [];
    const controller = new AbortController();
    const result = await resolveShortEmbed(
      source,
      async (_, __, first) => {
        steps.push(first);
        if (stop) controller.abort();
        return steps.length === 1 ? 'https://vm.tiktok.com/ABC2/' : tiktok;
      },
      active,
      controller.signal,
    );
    assert.deepEqual(steps, stop ? [false] : [false, false]);
    assert.equal(result, stop ? undefined : tiktok);
  }
});

test('プレーヤーの順番待ちでも同じ短縮URLをまとめ、休止中は転送先を調べない', async () => {
  const source = { service: 'tiktok' as const, url: 'https://vt.tiktok.com/Ab1/' };
  const controller = new AbortController();
  let turns = 0;
  let released = 0;
  let checks = 0;
  const enqueue = createShortQueue(async () => {
    if (++turns > 1) return 'paused';
    return { release: () => released++ };
  });
  const request = () =>
    enqueue(
      source,
      async () => {
        checks++;
        return tiktok;
      },
      controller.signal,
      active,
    );
  assert.deepEqual(await Promise.all([request(), request()]), [tiktok, tiktok]);
  assert.equal(await request(), 'paused');
  assert.deepEqual({ checks, released, turns }, { checks: 1, released: 1, turns: 2 });
});
