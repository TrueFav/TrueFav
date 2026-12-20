import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Script } from 'node:vm';
import { buildSync } from 'esbuild';

// 配布時と同じ入口をタブごとに隔離して実行する。ほかのテストの globalThis は変更しない。
const content = new Script(
  buildSync({
    entryPoints: ['src/content/index.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['chrome116', 'firefox140', 'safari17'],
  }).outputFiles[0].text,
);

async function openTab(updateDuringSettings = false, failures = 0) {
  const location = new URL('https://x.com/home');
  const page = new EventEmitter();
  const window = {
    location,
    addEventListener(name: string, fn: () => void, options?: AddEventListenerOptions) {
      if (options?.once) page.once(name, fn);
      else page.on(name, fn);
    },
    removeEventListener: page.off.bind(page),
  };
  const document = { ...window, defaultView: window, getElementById: () => null };
  const event = (name: string) => ({
    addListener: (fn: () => void) => page.on(name, fn),
    removeListener: (fn: () => void) => page.off(name, fn),
  });

  let requests = 0;
  const chrome = {
    storage: { local: { get: async () => ({}) }, onChanged: event('onChanged') },
    runtime: {
      id: 'truefav',
      onMessage: event('onMessage'),
      async sendMessage() {
        requests++;
        if (requests <= failures) throw new Error('設定の読み取りが一時的に失敗');
        if (updateDuringSettings) invalidate();
        return { ok: true, data: { captureEnabled: true, actions: ['like'] } };
      },
    },
  };
  function invalidate() {
    // 拡張を更新すると、以前から開いていたページだけが古いスクリプトを持ち続ける。
    Object.assign(chrome, { storage: undefined, runtime: undefined });
  }

  const timers: (() => void)[] = [];
  const tab = { chrome, window, document, location, URL, setTimeout: (run: () => void) => timers.push(run) };
  content.runInNewContext(tab);
  await setImmediate();
  assert.equal(requests, 1);
  return {
    invalidate,
    async retry() {
      assert.equal(timers.length, 1);
      timers.shift()!();
      await setImmediate();
      return requests;
    },
    noRetry: () => assert.equal(timers.length, 0),
    diagnose(id: string) {
      let result: unknown;
      page.emit('onMessage', { type: 'CHECK_SOCIAL_CONNECTION' }, { id }, (reply: unknown) => {
        result = structuredClone(reply);
      });
      return result;
    },
    hide: () => page.emit('pagehide'),
    async restore() {
      page.emit('pageshow', { persisted: true });
      await setImmediate();
    },
    check(count: number) {
      for (const name of ['click', 'onChanged', 'onMessage', 'pagehide'])
        assert.equal(page.listenerCount(name), count, name);
    },
    checkStopped() {
      assert.equal(page.listenerCount('click'), 0);
      assert.equal('truefavStop' in tab, false);
    },
  };
}

test('Xの初期設定が一度途切れても、再読み込みなしで一度だけ監視を開始する', async () => {
  const tab = await openTab(false, 1);
  tab.checkStopped();
  assert.equal(await tab.retry(), 2);
  tab.check(1);
  tab.noRetry();
  assert.deepEqual(tab.diagnose('truefav'), { network: 'x', actions: ['like'] });
});

test('Xの設定の再試行は2回までとし、タブを離れた場合・拡張更新後は中止する', async () => {
  const tab = await openTab(false, 4);
  assert.equal(await tab.retry(), 2);
  assert.equal(await tab.retry(), 3);
  tab.noRetry();
  tab.check(0);
  for (const action of ['hide', 'invalidate'] as const) {
    const other = await openTab(false, 1);
    other[action]();
    assert.equal(await other.retry(), 1);
    other.noRetry();
    other.checkStopped();
  }
});

test('連携の診断には同じ拡張にだけ操作の設定を返し、監視停止後は応答しない', async () => {
  const tab = await openTab();
  assert.equal(tab.diagnose('other'), undefined);
  assert.deepEqual(tab.diagnose('truefav'), { network: 'x', actions: ['like'] });
  tab.hide();
  assert.equal(tab.diagnose('truefav'), undefined);
  await tab.restore();
  assert.deepEqual(tab.diagnose('truefav'), { network: 'x', actions: ['like'] });
  tab.invalidate();
  assert.equal(tab.diagnose('truefav'), undefined);
});

test('X のタブを離れると監視を解除し、戻ると一度だけ再開する', async () => {
  const tab = await openTab();
  tab.check(1);
  tab.hide();
  tab.check(0);
  await tab.restore();
  tab.check(1);
  tab.hide();
  tab.check(0);
});

test('拡張の更新後に古い X のタブを離れても、消えた API に触れず監視を終了する', async () => {
  const tab = await openTab();
  tab.check(1);
  tab.invalidate();
  tab.hide();
  tab.checkStopped();
  await tab.restore();
  tab.checkStopped();
});

test('設定の返信を待つ間に拡張が更新されたら、古いタブで監視を始めない', async () => {
  const tab = await openTab(true);
  tab.check(0);
  tab.checkStopped();
});
