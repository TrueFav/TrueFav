import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { forgetPhixivCovers, lookupOnDisplay, releasePhixivCovers } from '../src/integrations/phixiv/lookup';
import { phixivStatusImage, phixivStatusUrl } from '../src/integrations/phixiv/status';

const id = '124748386';
const image = 'https://www.phixiv.net/i/img-master/img/2024/11/30/00/00/47/124748386_p0_master1200.jpg';
const status = (url: unknown) => ({ id, media_attachments: [{ url }] });

test('phixivの問い合わせ先は正の32ビット作品番号だけから作る', () => {
  assert.equal(phixivStatusUrl('1'), 'https://www.phixiv.net/api/v1/statuses/65536');
  assert.equal(phixivStatusUrl(id), 'https://www.phixiv.net/api/v1/statuses/8175510224896');
  assert.equal(phixivStatusUrl('4294967295'), 'https://www.phixiv.net/api/v1/statuses/281474976645120');
  for (const bad of [
    '',
    '0',
    '01',
    '-1',
    '+1',
    '1.2',
    '1e4',
    '１２',
    ' 1',
    '1\n',
    '1/',
    '1?x',
    '4294967296',
    '99999999999',
  ]) {
    assert.equal(phixivStatusUrl(bad), undefined);
    assert.equal(
      phixivStatusImage(bad, { id: bad, media_attachments: [{ url: image.replace(id, bad) }] }),
      undefined,
    );
  }
});

test('phixivの返答は元の作品番号と先頭の画像URLを両方照合する', () => {
  assert.equal(phixivStatusImage(id, status(image)), image);
  assert.equal(phixivStatusImage(id, { ...status(image), id: Number(id) }), image);
  for (const wrong of [undefined, null, [], [id], '0' + id, id + ' ', Number(id) + 1, '8175510224896']) {
    assert.equal(phixivStatusImage(id, { ...status(image), id: wrong }), undefined);
  }
  for (const data of [
    undefined,
    null,
    false,
    [],
    {},
    Object.create(status(image)),
    { id, media_attachments: { 0: { url: image } } },
    { id, media_attachments: [] },
    { id, media_attachments: [null, { url: image }] },
    { id, media_attachments: [{ preview_url: image }, { url: image }] },
    { id, media_attachments: [{ url: image.replace('_p0', '_p1') }, { url: image }] },
    status([image]),
  ])
    assert.equal(phixivStatusImage(id, data), undefined);
});

test('別の配信元・署名・別作品・2枚目・不正な日時・原寸や切り抜きのURLは使わない', () => {
  for (const url of [
    image.replace('https:', 'http:'),
    image.replace('.net/', '.net.example/'),
    image.replace('.net/', '.net:443/'),
    image.replace('www.', 'example@www.'),
    image.replace('www.phixiv.net/i/', 'i.pximg.net/'),
    image.replace('/i/', '/i/other/../'),
    image.replace('/i/', '/i/c/600x1200_90_webp/'),
    image.replace('img-master', 'img-original'),
    image.replace(id, '123'),
    image.replace('_p0', '_p1'),
    image.replace('_master1200', '_master600'),
    image.replace('.jpg', '.png'),
    image.replace('11/30', '11/31'),
    image.replace('00/00/47', '24/00/47'),
    image + '?signature=secret',
    image + '#private',
  ])
    assert.equal(phixivStatusImage(id, status(url)), undefined, url);
});

function mockDisplay(t: TestContext) {
  let notify: (frame: HTMLElement, visible: boolean) => void;
  const observed = new Set<Element>();
  class Observer {
    constructor(callback: IntersectionObserverCallback) {
      notify = (target, isIntersecting) =>
        callback(
          [{ target, isIntersecting } as unknown as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
    }
    observe(frame: Element) {
      observed.add(frame);
    }
    unobserve(frame: Element) {
      observed.delete(frame);
    }
  }
  const contains = t.mock.fn(async () => true);
  const browser = { runtime: { id: 'test' }, permissions: { contains } };
  for (const [name, value] of Object.entries({ browser, IntersectionObserver: Observer })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(forgetPhixivCovers);
  const enter = (frame: HTMLElement, visible = true) => notify(frame, visible);
  return { enter, observed, contains };
}

test('別タブで表紙をオフにしたら表示待ち・許可確認中の照会を始めず、通信中なら中止する', async (t) => {
  const { enter, observed, contains } = mockDisplay(t);
  const requests: AbortSignal[] = [];
  t.mock.method(globalThis, 'fetch', (_url: string, { signal }: { signal: AbortSignal }) => {
    requests.push(signal);
    return new Promise<Response>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason)),
    );
  });
  let enabled = true;
  const shown: (string | undefined)[] = [];
  function register(knownImage?: string) {
    const frame = { isConnected: true } as HTMLElement;
    lookupOnDisplay(
      frame,
      id,
      () => enabled,
      (src) => shown.push(src),
      knownImage,
    );
    return frame;
  }

  // storageイベントより先にスクロールや許可確認の完了が届く場合。
  const waiting = register();
  const known = register(image);
  enter(register());
  enabled = false;
  enter(waiting);
  enter(known);
  await settle();
  assert.equal(contains.mock.callCount(), 1);
  assert.equal(requests.length, 0);
  assert.deepEqual(shown, [undefined, undefined, undefined]);

  // 一覧外のカードも中止し、遅れて届く表示通知や通信結果で再開しない。
  enabled = true;
  const later = register();
  enter(register());
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].aborted, false);
  enabled = false;
  forgetPhixivCovers();
  assert.equal(requests[0].aborted, true);
  assert.equal(observed.size, 0);
  enabled = true;
  enter(later);
  await settle();
  assert.equal(requests.length, 1);
  assert.deepEqual(shown, [undefined, undefined, undefined, undefined, undefined]);
});

test('作品照会と画像の読み込みは合計2件までにし、画面外の待機中の表紙を飛ばす', async (t) => {
  const { enter, observed } = mockDisplay(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(status(image)));
  function register(number: string, known?: string) {
    const img = Object.assign(new EventTarget(), {
      src: '',
      complete: false,
      removeAttribute() {
        this.src = '';
      },
    });
    const frame = { isConnected: true, querySelector: () => img } as unknown as HTMLElement;
    lookupOnDisplay(
      frame,
      number,
      () => true,
      (src) => {
        img.src = src ?? '';
      },
      known,
    );
    enter(frame);
    return { img, frame };
  }
  const first = register(id);
  const second = register('2', image.replace(id, '2'));
  const third = register('3', image.replace(id, '3'));
  const fourth = register('4', image.replace(id, '4'));
  await settle();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(first.img.src, image);
  assert.equal(second.img.src, image.replace(id, '2'));
  assert.deepEqual(observed, new Set([third.frame, fourth.frame]));
  enter(third.frame, false);
  first.img.dispatchEvent(new Event('load'));
  await settle();
  assert.equal(third.img.src, '');
  assert.equal(fourth.img.src, image.replace(id, '4'));
  second.img.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(third.img.src, '');
  enter(third.frame);
  await settle();
  assert.equal(third.img.src, image.replace(id, '3'));
  const queued = register('5');
  releasePhixivCovers({ querySelectorAll: () => [fourth.frame, queued.frame] } as unknown as HTMLElement);
  await settle();
  assert.equal(fourth.img.src, '');
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(observed.size, 0);
});

test('429・503の後は別作品や既知URLも待機し、期限後も表示操作なしに再送しない', async (t) => {
  const { enter } = mockDisplay(t);
  let now = Date.UTC(2000, 0, 1);
  t.mock.method(Date, 'now', () => now);
  const responses = [
    new Response(null, { status: 429, headers: { 'Retry-After': '30' } }),
    new Response(null, { status: 503 }),
    new Response(null, { status: 503, headers: { 'Retry-After': new Date(now + 100_000).toUTCString() } }),
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  const shown: (string | undefined)[] = [];
  function show(number: string, known?: string) {
    const frame = { isConnected: true, querySelector: () => null } as unknown as HTMLElement;
    lookupOnDisplay(
      frame,
      number,
      () => true,
      (src) => shown.push(src),
      known,
    );
    enter(frame);
  }
  for (const [index, delay] of [30_000, 60_000, 10_000].entries()) {
    show(id);
    await settle();
    assert.equal(fetch.mock.callCount(), index + 1);
    now += delay - 1;
    show('2');
    show(id, image);
    await settle();
    assert.deepEqual(shown.splice(0), [undefined, undefined, undefined]);
    now++;
    await settle();
    assert.equal(fetch.mock.callCount(), index + 1);
    show(id, image);
    await settle();
    assert.deepEqual(shown.splice(0), [image]);
  }
});
