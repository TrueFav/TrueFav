import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { commitWrites } from '../src/lib/indexed-db';
import { createNote } from '../src/lib/note';
import { mainDatabase } from '../src/lib/profile-context';
import {
  createProfile,
  discoverProfiles,
  profiles,
  selectProfiles,
  setIdle,
  setProfileSync,
  unlockProfile,
  type Profile,
  type ProfileStore,
} from '../src/lib/profiles';
import { decodeProfileData, encodeProfileData, profileCopies } from '../src/lib/profile-sync';
import { deletionMarker } from '../src/lib/validation';
import type { PinState } from '../src/lib/pins';

const account = 'a'.repeat(64);
const another = 'b'.repeat(64);
const catalogKey = 'truefav:profiles:1';
const manifest = (p: Profile) => p.descriptor.id + '.profile';
const data = (p: Profile) => p.descriptor.id + '.' + p.writer + '.data';
const active = () => {};

async function catalog(t: TestContext) {
  const db = await mainDatabase();
  // 同じテストプロセスの他のカードや設定には触れない。
  const reset = async () => {
    const tx = db.transaction('meta', 'readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('meta').delete(catalogKey);
    });
  };
  assert.deepEqual(await profiles(), []);
  t.after(reset);
  return reset;
}

function cloud() {
  const files = new Map<string, string>();
  const calls: string[] = [];
  const store: ProfileStore = {
    async list() {
      calls.push('list');
      return [...files.keys()];
    },
    async read(name) {
      calls.push('read ' + name);
      return files.get(name);
    },
    async write(name, value) {
      calls.push('write ' + name);
      files.set(name, value);
    },
  };
  return { files, calls, store };
}

test('端末のみの保存と、同一アカウントの2件と別アカウントの1件を独立して管理する', async (t) => {
  await catalog(t);
  const local = await createProfile('端末のみ');
  const first = await createProfile('読書', undefined, account);
  const second = await createProfile('旅行', undefined, account);
  const third = await createProfile('仕事', undefined, another);
  assert.equal(local.enabled, false);
  assert.equal(local.account, undefined);
  assert.notEqual(first.descriptor.id, second.descriptor.id);
  assert.notEqual(first.writer, second.writer);
  assert.deepEqual(
    (await profiles()).map((row) => row.account),
    [undefined, account, account, another],
  );
  await assert.rejects(createProfile('  旅行  '));
  await assert.rejects(setProfileSync(first.descriptor.id, another, true));
  await assert.rejects(selectProfiles(another, [first.descriptor], new Set([first.descriptor.id])));
  const a = cloud();
  const b = cloud();
  await assert.rejects(profileCopies(local, undefined, a.store, active));
  assert.deepEqual(a.calls, []);
  for (const item of [first, second]) await profileCopies(item, undefined, a.store, active);
  await profileCopies(third, undefined, b.store, active);
  assert.deepEqual([...a.files.keys()], [manifest(first), manifest(second)]);
  assert.deepEqual([...b.files.keys()], [manifest(third)]);
  await setProfileSync(local.descriptor.id, account, true);
  await setProfileSync(first.descriptor.id, account, false);
  assert.deepEqual(
    (await profiles()).map((row) => row.enabled),
    [true, false, true, true],
  );
});

test('別端末では目録だけを取得し、選択中のプロファイルだけ本文を読む。解除で通信を止める', async (t) => {
  const newDevice = await catalog(t);
  const { files, calls, store } = cloud();
  const one = await createProfile('読書', undefined, account);
  const two = await createProfile('旅行', undefined, account);
  for (const item of [one, two]) {
    files.set(manifest(item), JSON.stringify(item.descriptor));
    const note = await createNote({ memo: item.descriptor.name + 'のメモ' });
    files.set(data(item), await encodeProfileData(item, undefined, [note], []));
  }

  await newDevice();
  const options = await discoverProfiles(store);
  assert.deepEqual(options, [one.descriptor, two.descriptor]);
  assert.deepEqual(calls, ['list', 'read ' + manifest(one), 'read ' + manifest(two)]);
  assert.deepEqual(await profiles(), []);
  await selectProfiles(account, options, new Set([one.descriptor.id]));
  const selected = await profiles();
  assert.equal(selected.length, 1);
  assert.notEqual(selected[0].writer, one.writer);
  assert.equal(selected[0].account, account);
  calls.length = 0;
  const copy = await profileCopies(selected[0], undefined, store, active);
  assert.equal(copy.own, undefined);
  assert.deepEqual(
    [...copy.remote.values()].map((card) => card.memo),
    ['読書のメモ'],
  );
  assert.deepEqual(calls, ['read ' + manifest(one), 'list', 'read ' + data(one)]);

  await selectProfiles(account, options, new Set([two.descriptor.id]));
  const [disabled, added] = await profiles();
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.writer, selected[0].writer);
  assert.equal(added.enabled, true);
  calls.length = 0;
  await assert.rejects(profileCopies(disabled, undefined, store, active));
  assert.deepEqual(calls, []);
  await selectProfiles(account, options, new Set([one.descriptor.id, two.descriptor.id]));
  assert.equal((await profiles())[0].writer, disabled.writer);
});

test('保護した本文・記事はクラウド上でも平文にせず、鍵・プロファイル・端末の異なるデータを拒む', async (t) => {
  await catalog(t);
  const pass = '白い椅子のある本屋で待ち合わせ';
  await assert.rejects(createProfile('短い', '短いパスワード', account));
  const p = await createProfile('保護あり', pass, account);
  await setIdle(p.descriptor.id, 15);
  assert.equal((await profiles())[0].idle, 15);
  assert.ok(!JSON.stringify(await profiles()).includes(pass));
  await assert.rejects(unlockProfile(p.descriptor, '別のパスワードを入力しました'));
  const key = await unlockProfile(p.descriptor, pass);
  const wrong = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const posts = [
    await createNote({
      title: 'テスト用の駅名',
      memo: 'テスト用の待ち合わせ時刻',
    }),
  ];
  const articles = [{ text: 'テスト用の記事内容' }];
  const pins: PinState = {
    version: 1,
    cards: [{ id: posts[0].id, at: 2, order: 4 }],
    tags: [{ id: '内緒のタグ', at: 1, order: 3 }],
  };
  const raw = await encodeProfileData(p, key, posts, articles, pins);
  const { files, calls, store } = cloud();
  await assert.rejects(encodeProfileData(p, undefined, posts, articles));
  await assert.rejects(profileCopies(p, undefined, store, active));
  assert.deepEqual(calls, []);
  await profileCopies(p, key, store, active);
  files.set(data(p), raw);
  const stored = [...files.values()].join('\n');
  for (const word of [pass, posts[0].id, posts[0].title, posts[0].memo!, articles[0].text, pins.tags[0].id])
    assert.equal(stored.includes(word), false);
  const copy = await profileCopies(p, key, store, active);
  assert.equal(copy.remote.get(posts[0].id)?.memo, posts[0].memo);
  assert.deepEqual(copy.articles, articles);
  assert.deepEqual(copy.pins, pins);
  await assert.rejects(decodeProfileData(p, wrong, data(p), raw));
  await assert.rejects(decodeProfileData(p, key, data({ ...p, writer: crypto.randomUUID() }), raw));
  const moved = {
    ...p,
    descriptor: { ...p.descriptor, id: crypto.randomUUID() },
  };
  await assert.rejects(decodeProfileData(moved, key, data(p), raw));
  await assert.rejects(decodeProfileData(p, key, data(p), JSON.stringify(copy.own)));
});

test('複数端末の最新内容を統合し、同時刻の削除記録を一覧の取得順によらず優先する', async (t) => {
  await catalog(t);
  const local = await createProfile('読書', undefined, account);
  const remote = { ...local, writer: crypto.randomUUID() };
  const first = await createNote({ memo: '初版' });
  const second = await createNote({ memo: '削除前の本文' });
  const updated = {
    ...first,
    memo: '再版',
    updatedAt: new Date(Date.parse(first.updatedAt) + 1000).toISOString(),
  };
  const removed = deletionMarker(second.kind, second.id, second.updatedAt);
  const mine = await encodeProfileData(local, undefined, [first, second], [], {
    version: 1,
    cards: [{ id: first.id, at: 1, order: 1 }],
    tags: [{ id: '以前のタグ', at: 1, order: 2 }],
  });
  const theirs = await encodeProfileData(remote, undefined, [updated, removed], [], {
    version: 1,
    cards: [{ id: first.id, at: 2, order: 0 }],
    tags: [{ id: '別のタグ', at: 2, order: 1 }],
  });
  for (const reverse of [false, true]) {
    const { files, store } = cloud();
    files.set(manifest(local), JSON.stringify(local.descriptor));
    const devices = new Map([
      [data(local), mine],
      [data(remote), theirs],
    ]);
    for (const [name, value] of reverse ? [...devices].reverse() : devices) files.set(name, value);
    const copy = await profileCopies(local, undefined, store, active);
    assert.equal(copy.own?.posts[0].memo, '初版');
    assert.equal(copy.remote.size, 2);
    assert.equal(copy.remote.get(first.id)?.memo, '再版');
    assert.deepEqual(copy.remote.get(second.id), removed);
    assert.deepEqual(copy.pins.cards, [{ id: first.id, at: 2, order: 0 }]);
    assert.deepEqual(
      copy.pins.tags.map((m) => m.id),
      ['以前のタグ', '別のタグ'],
    );
  }
});
