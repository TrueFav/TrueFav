import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { playerPolicy } from '../src/integrations/embeds/registry';
import { shortPreference, shortPreferenceEvent } from '../src/lib/embed-preference';

test('短縮URLは休止で見送った照会だけを再開し、画面外・手動操作・解除を優先する', async (t) => {
  const win = new Window();
  let visible!: (state: boolean) => void;
  class Observer {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      visible = (state) => callback([{ isIntersecting: state }]);
    }
    observe() {}
    disconnect() {}
  }
  for (const [key, value] of Object.entries({
    window: win,
    document: win.document,
    localStorage: win.localStorage,
    HTMLElement: win.HTMLElement,
    customElements: win.customElements,
    IntersectionObserver: Observer,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => win.happyDOM.close());
  const { appendShortEmbed } = await import('../src/ui/short-embed');
  const { queue } = playerPolicy('tiktok')!;
  const preference = shortPreference('tiktok')!;
  preference.set(true);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const flush = async () => {
    t.mock.timers.tick(0);
    await new Promise<void>((resolve) => setImmediate(resolve));
    t.mock.timers.tick(500);
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const source = { service: 'tiktok' as const, url: 'https://vt.tiktok.com/Ab1/' };
  const card = {
    kind: 'bookmark' as const,
    id: 'demo',
    url: source.url,
    title: '',
    text: '',
    tags: [],
    savedAt: '',
    updatedAt: '',
  };
  const requests: boolean[] = [];
  let fail = false;
  const mount = async () => {
    document.body.replaceChildren();
    appendShortEmbed(
      document.body,
      { ...card },
      source,
      (parent) => parent.append(document.createElement('video')),
      async (_, __, manual) => {
        requests.push(manual);
        return fail ? '' : 'https://www.tiktok.com/@demo/video/7180556415546731777';
      },
      async () => true,
    );
    visible(true);
    await flush();
  };
  const pause = () => {
    queue.failure();
    queue.failure();
  };
  const resume = async () => {
    queue.success();
    await Promise.resolve();
    await flush();
  };
  pause();
  await mount();
  assert.ok(document.querySelector('.embed-resolve'));
  visible(false);
  await resume();
  assert.equal(requests.length, 0);
  visible(true);
  await flush();
  assert.deepEqual(requests.splice(0), [false]);
  assert.ok(document.querySelector('video'));
  await mount();
  assert.equal(requests.length, 0);
  assert.ok(document.querySelector('video'));

  // カードが表示されていない間に解除・再許可しても、直前の結果は使わない。
  document.body.replaceChildren();
  preference.set(false);
  win.dispatchEvent(new win.Event(shortPreferenceEvent('tiktok')));
  preference.set(true);
  pause();
  await mount();
  document.querySelector<HTMLButtonElement>('.embed-resolve')!.click();
  await resume();
  assert.deepEqual(requests.splice(0), [true]);

  pause();
  await mount();
  preference.set(false);
  await resume();
  assert.equal(requests.length, 0);
  preference.set(true);
  fail = true;
  await mount();
  pause();
  await resume();
  visible(false);
  visible(true);
  await flush();
  assert.deepEqual(requests.splice(0), [false]);
  document.body.replaceChildren();
});
