import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { imageSrc, type Attachments } from '../src/lib/attachments';
import { attachmentPreview, releaseCardImages } from '../src/ui/attachment-preview';
import { releaseAttachmentCover, watchAttachmentImage } from '../src/ui/attachment-cover';
import { attached } from './image-fixture';

// 実際のスクロール位置を使わず、読み込みの途中にも画面内外を切り替える。
const observed = new Set<Element>();
let move: (button: Element, near: boolean) => void;
class Observer {
  constructor(callback: IntersectionObserverCallback) {
    move = (target, isIntersecting) =>
      callback(
        [{ target, isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
  }
  observe(element: Element) {
    observed.add(element);
  }
  unobserve(element: Element) {
    observed.delete(element);
  }
}

function setup(t: TestContext) {
  const window = new Window();
  for (const [name, value] of Object.entries({ document: window.document, IntersectionObserver: Observer })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => {
    releaseCardImages(window.document.body as unknown as HTMLElement);
    assert.equal(observed.size, 0);
    return window.happyDOM.close();
  });
  return { show: t.mock.fn((_files: Attachments) => {}), report: t.mock.fn(() => {}) };
}

test('画面に近い表紙だけを読み、遠ざかると解放する。表紙なしは押すまで読み込まない', async (t) => {
  const { show, report } = setup(t);
  const files = attached();
  const read = t.mock.fn(async () => files);
  const cover = attachmentPreview({ count: 2, cover: 1 }, read, show, report);
  const badge = attachmentPreview({ count: 2 }, read, show, report);
  document.body.append(cover, badge);
  assert.deepEqual([...observed], [cover]);
  move(cover, false);
  assert.equal(read.mock.callCount(), 0);

  move(cover, true);
  await settle();
  assert.equal(cover.querySelector('img')?.getAttribute('src'), imageSrc(files.images[1]));
  move(cover, false);
  assert.equal(cover.querySelector('img'), null);
  move(cover, true);
  await settle();
  assert.equal(read.mock.callCount(), 2);

  badge.click();
  await settle();
  assert.equal(read.mock.callCount(), 3);
  assert.equal(badge.querySelector('img'), null);
  assert.equal(show.mock.callCount(), 1);
  assert.equal(report.mock.callCount(), 0);
});

test('読み込み中に並べ替えたカードでは表紙も拡大画面も表示しない', async (t) => {
  const { show, report } = setup(t);
  let finish: (files: Attachments) => void;
  const read = t.mock.fn(() => new Promise<Attachments>((resolve) => (finish = resolve)));
  const button = attachmentPreview({ count: 2, cover: 1 }, read, show, report);
  document.body.append(button);

  move(button, true);
  button.click();
  button.click();
  assert.equal(read.mock.callCount(), 1);
  releaseCardImages(document.body);
  move(button, true);
  finish!(attached());
  await settle();

  assert.equal(read.mock.callCount(), 1);
  assert.equal(observed.size, 0);
  assert.equal(button.querySelector('img'), null);
  assert.equal(show.mock.callCount(), 0);
  assert.equal(report.mock.callCount(), 0);
});

test('データを待つ間に画面外へ移った画像で閲覧を中断しない', async (t) => {
  const { show, report } = setup(t);
  const button = attachmentPreview({ count: 2, cover: 1 }, async () => attached(), show, report);
  document.body.append(button);
  move(button, true);
  button.click();
  move(button, false);
  await settle();
  assert.equal(button.querySelector('img'), null);
  assert.equal(show.mock.callCount(), 0);

  move(button, true);
  button.click();
  await settle();
  assert.ok(button.querySelector('img'));
  assert.equal(show.mock.callCount(), 1);
  assert.equal(report.mock.callCount(), 0);
});

test('モバイルの表紙も読み込み中に画面外へ移動したら画像を戻さない', async (t) => {
  setup(t);
  const image = document.createElement('img');
  document.body.append(image);
  const files = attached();
  const load = t.mock.fn(async () => files);
  watchAttachmentImage(image, load);
  move(image, true);
  move(image, false);
  await settle();
  assert.equal(image.hasAttribute('src'), false);
  move(image, true);
  move(image, false);
  move(image, true);
  await settle();
  assert.equal(load.mock.callCount(), 2);
  assert.equal(image.getAttribute('src'), imageSrc(files.images[files.cover ?? 0]));
  move(image, false);
  assert.equal(image.hasAttribute('src'), false);
  move(image, true);
  releaseAttachmentCover(image);
  await settle();
  assert.equal(image.hasAttribute('src'), false);
  assert.equal(observed.has(image), false);
});

test('表紙の読み込みが失敗しても再試行でき、利用者が開こうとしたときだけ失敗を通知する', async (t) => {
  const { show, report } = setup(t);
  let fail = true;
  const button = attachmentPreview(
    { count: 2, cover: 1 },
    async () => {
      if (fail) throw Error('stale');
      return attached();
    },
    show,
    report,
  );
  document.body.append(button);
  move(button, true);
  await settle();
  assert.equal(report.mock.callCount(), 0);
  button.click();
  await settle();
  assert.equal(report.mock.callCount(), 1);
  assert.equal(show.mock.callCount(), 0);

  fail = false;
  button.click();
  await settle();
  assert.equal(show.mock.callCount(), 1);
  assert.deepEqual(show.mock.calls[0].arguments[0], attached());
  assert.ok(button.querySelector('img'));
  assert.equal(button.hasAttribute('aria-busy'), false);
});
