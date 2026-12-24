import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { request } from '../src/lib/indexed-db';
import { saveNote, setMeta } from '../src/lib/repository';
import { fingerprint } from '../src/lib/packed-format';
import {
  importPins,
  listCardPins,
  listTagPins,
  readPinState,
  setCardPin,
  type PinState,
} from '../src/lib/pins';
import { PinSync } from '../src/lib/pin-sync';

const folder = '/truefav/posts/pins-v1/';
const file = folder + 'state.json';
const reset = async () => {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
};
async function example(t: TestContext) {
  await reset();
  t.after(reset);
  let version = 0;
  let content: string | undefined;
  const log: string[] = [];
  const events: {
    beforeWrite?: () => Promise<void>;
    afterWrite?: () => Promise<void>;
  } = {};
  const replace = (text: string) => {
    content = text;
    return 'r' + ++version;
  };
  const remote: Pick<Remote, 'get' | 'put'> = {
    async get(path) {
      if (path === folder) {
        log.push('list');
        return {
          statusCode: 200,
          body: version ? { 'state.json': { ETag: 'r' + version } } : {},
        };
      }
      assert.equal(path, file);
      log.push('read');
      return { statusCode: 200, revision: 'r' + version, body: content };
    },
    async put(path, text, type, options) {
      assert.equal(path, file);
      assert.equal(type, 'application/json');
      assert(typeof text === 'string');
      assert.deepEqual(options, version ? { ifMatch: 'r' + version } : { ifNoneMatch: '*' });
      log.push('write');
      const expected = version;
      await events.beforeWrite?.();
      if (expected !== version) return { statusCode: 412 };
      const revision = replace(text);
      await events.afterWrite?.();
      return { statusCode: 200, revision };
    },
  };
  const sync = new PinSync();
  return {
    log,
    events,
    replace,
    content: () => content!,
    run: () => sync.sync(remote, !!version, () => {}),
    async otherDevice(state: PinState) {
      replace(
        JSON.stringify({
          state,
          digest: await fingerprint(JSON.stringify(state)),
        }),
      );
    },
  };
}

test('ピン未使用なら追加通信しない。版が変わらない間は一覧だけで確認し、検索条件も本文も含めない', async (t) => {
  const cloud = await example(t);
  await cloud.run();
  assert.deepEqual(cloud.log, []);
  const note = await saveNote({ memo: '端末専用のメモ' });
  await setMeta('truefav-library-shortcuts-v1', {
    pinned: [],
    searches: [{ name: '検索履歴' }],
  });
  await importPins([note.id], ['読書']);
  await cloud.run();
  assert.doesNotMatch(cloud.content(), /検索履歴|端末専用のメモ/);
  assert.deepEqual(cloud.log, ['list', 'write', 'read']);
  cloud.log.length = 0;
  await cloud.run();
  assert.deepEqual(cloud.log, ['list']);
});

test('ピンの解除中に別端末が先に書いたとき、別々のピンと解除の変更を統合する', async (t) => {
  const cloud = await example(t);
  const note = await saveNote({ memo: '次回の計画' });
  await importPins([note.id], ['旅行']);
  await cloud.run();
  const original = await readPinState();
  await setCardPin(note.id, false);
  let once = true;
  cloud.events.beforeWrite = async () => {
    if (!once) return;
    once = false;
    await cloud.otherDevice({
      ...original,
      tags: [...original.tags, { id: '本', at: 1, order: 10 }],
    });
  };
  await cloud.run();
  assert.deepEqual(await listCardPins(), []);
  assert.deepEqual(await listTagPins(), ['旅行', '本']);
  assert.deepEqual(JSON.parse(cloud.content()).state, await readPinState());
  assert.equal(JSON.parse(cloud.content()).state.cards[0].order, 0);
  assert.equal(cloud.log.filter((entry) => entry === 'write').length, 3);
});

test('送信中に同じ端末で操作しても、その時点の変更まで反映する', async (t) => {
  const cloud = await example(t);
  await importPins([], ['最初のタグ']);
  cloud.events.afterWrite = async () => {
    cloud.events.afterWrite = undefined;
    await importPins([], ['追加分']);
  };
  await cloud.run();
  assert.deepEqual(await listTagPins(), ['最初のタグ', '追加分']);
  assert.deepEqual(JSON.parse(cloud.content()).state, await readPinState());
  assert.equal(cloud.log.filter((entry) => entry === 'write').length, 2);
});

test('保存直後に応答が途切れても、再試行で検証した同じ内容をもう一度送信しない', async (t) => {
  const cloud = await example(t);
  await importPins([], ['再試行']);
  cloud.events.afterWrite = async () => {
    throw Error('offline');
  };
  await assert.rejects(cloud.run(), /offline/);
  assert.deepEqual(await listTagPins(), ['再試行']);
  cloud.log.length = 0;
  await cloud.run();
  assert.deepEqual(cloud.log, ['list', 'read']);
});

test('壊れたクラウド設定や未知のピン形式で端末もクラウドも上書きしない', async (t) => {
  const cloud = await example(t);
  await importPins([], ['手元のタグ']);
  cloud.replace('{"version":2}');
  await assert.rejects(cloud.run());
  await cloud.otherDevice({
    version: 1,
    cards: [],
    tags: [{ id: '復旧用', order: 4, at: 0 }],
  });
  await assert.rejects(cloud.run());
  const state = await readPinState();
  cloud.replace(JSON.stringify({ state, digest: '0'.repeat(64) }));
  await assert.rejects(cloud.run());
  assert.deepEqual(await listTagPins(), ['手元のタグ']);
  assert(!cloud.log.includes('write'));
});
