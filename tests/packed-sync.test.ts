import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { CardVersions } from '../src/lib/card-versions';
import type { CloudCredentials } from '../src/lib/cloud-auth';
import { request } from '../src/lib/indexed-db';
import { createNote } from '../src/lib/note';
import { decodePack, encodePack, groupOf, packName } from '../src/lib/packed-format';
import {
  CARD_VERSIONS_KEY,
  getMeta,
  insertMissingRemote,
  listRecords,
  markAllPending,
  pendingIds,
  removePosts,
  saveNote,
  updateMemo,
} from '../src/lib/repository';
import { SyncCards } from '../src/lib/sync-cards';
import type { SyncReporter } from '../src/lib/sync-progress';
import type { SyncTransport } from '../src/lib/sync-transport';

const account: CloudCredentials = {
  provider: 'dropbox',
  clientId: 'test',
  accountId: 'isolated',
  address: 'test@example.invalid',
  token: 'dummy',
};
const prefix = '/truefav/posts/';
const empty = async () => {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
};

function fixture() {
  const files = new Map<string, { revision: string; body: string }>();
  let seq = 0;
  let writes: string[] = [];
  let reads: string[] = [];
  const save = (name: string, body: string) => {
    const revision = 'r' + ++seq;
    files.set(name, { revision, body });
    return revision;
  };
  const events: { before?: (name: string) => Promise<void>; after?: (name: string) => Promise<void> } = {};
  const get: Remote['get'] = async (path) => {
    assert(path.startsWith(prefix));
    if (path === prefix)
      return {
        statusCode: 200,
        body: Object.fromEntries([...files].map(([name, f]) => [name, { ETag: f.revision }])),
      };
    const name = path.slice(prefix.length);
    reads.push(name);
    const item = files.get(name);
    return item ? { statusCode: 200, ...item } : { statusCode: 404 };
  };
  const put: Remote['put'] = async (path, data, type, opts) => {
    assert.equal(type, 'application/json');
    assert(path.startsWith(prefix));
    assert(typeof data === 'string');
    const name = path.slice(prefix.length);
    await events.before?.(name);
    if (
      opts.ifMatch ? opts.ifMatch !== files.get(name)?.revision : opts.ifNoneMatch !== '*' || files.has(name)
    )
      return { statusCode: 412 };
    const revision = save(name, data);
    writes.push(name);
    await events.after?.(name);
    return { statusCode: 200, revision };
  };
  const remote = { get, put } as Remote;
  const transport = {
    remote,
    checkTransfer() {},
    async listRemoteFiles() {
      return (await remote.get(prefix)).body;
    },
  } as unknown as SyncTransport;
  const engine = new SyncCards(transport, { report() {} } as unknown as SyncReporter);
  async function sync() {
    reads = [];
    writes = [];
    await engine.loadVersions(account);
    const records = await engine.reconcilePosts();
    return { records, reads, writes, conflicts: engine.memoConflicts };
  }
  async function edit(id: string, memo: string) {
    const name = groupOf(id);
    const pack = await decodePack(name, files.get(name)!.body);
    const original = pack.records.get(id)!;
    pack.records.set(id, {
      ...original,
      memo,
      updatedAt: new Date(Date.parse(original.updatedAt) + 500).toISOString(),
    });
    save(name, (await encodePack(name, [...pack.records.values()], pack.originals)).text);
  }
  return { files, events, save, remote, sync, edit };
}

async function fill() {
  const notes = await Promise.all(Array.from({ length: 257 }, (_, i) => createNote({ memo: '変更前' + i })));
  await insertMissingRemote(notes);
  await markAllPending();
  return notes;
}

describe('メインのまとめて同期', () => {
  beforeEach(empty);
  after(empty);
  test('新端末は自動検出し、変更なしならカードを再取得せず、編集したグループだけを更新する', async () => {
    const f = fixture();
    const notes = await fill();
    const sent = await f.sync();
    assert(sent.writes.length <= 64 && sent.writes.every((n) => packName.test(n)));
    assert.equal(sent.reads.length, sent.writes.length);
    assert.equal((await pendingIds()).size, 0);
    assert.doesNotMatch(JSON.stringify(await getMeta(CARD_VERSIONS_KEY)), /変更前|dummy|example.invalid/);
    await empty();
    const restored = await f.sync();
    assert.equal(restored.reads.length, sent.writes.length);
    assert.equal(restored.writes.length, 0);
    assert.equal((await listRecords()).length, notes.length);
    await markAllPending();
    const same = await f.sync();
    assert.deepEqual([same.reads, same.writes], [[], []]);
    await updateMemo(notes[0].id, '別端末');
    const changed = await f.sync();
    assert.deepEqual(changed.writes, [groupOf(notes[0].id)]);
    const extra = await saveNote({ memo: '追加分も自動でまとめる' });
    const next = await f.sync();
    assert.deepEqual(next.writes, [groupOf(extra.id)]);
    assert(!f.files.has(extra.id + '.json'));
    assert.equal((await pendingIds()).size, 0);
  });

  test('従来のファイルは保存先の版と端末の内容を確認後に再利用し、古い控えで上書きしない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '従来' });
    const name = note.id + '.json';
    const revision = f.save(name, JSON.stringify(note));
    const versions = await CardVersions.load(account);
    await versions!.remember(f.remote, note.id, { revision, body: note, statusCode: 200 });
    await versions!.save([note]);
    const first = await f.sync();
    assert(!first.reads.includes(name));
    assert.deepEqual(first.writes, [groupOf(note.id)]);
    assert.equal(f.files.get(name)!.revision, revision);
    await empty();
    const restore = await f.sync();
    assert(!restore.reads.includes(name));
    const latest = { ...note, memo: '保存先で変更', updatedAt: new Date(Date.now() + 10000).toISOString() };
    f.save(name, JSON.stringify(latest));
    const changed = await f.sync();
    assert(changed.reads.includes(name));
    assert.equal((await listRecords())[0].memo, latest.memo);
    assert.deepEqual(changed.writes, [groupOf(note.id)]);
    await updateMemo(note.id, '端末で編集');
    const edits = await f.sync();
    assert(edits.writes.includes(name));
    assert.equal(JSON.parse(f.files.get(name)!.body).memo, '端末で編集');
  });

  test('同じグループの別のカードが書き込み直前に変われば、再照合で両方を残す', async () => {
    const f = fixture();
    const notes = await fill();
    const first = notes.find((p) => notes.some((n) => n !== p && groupOf(n.id) === groupOf(p.id)))!;
    const second = notes.find((n) => n !== first && groupOf(n.id) === groupOf(first.id))!;
    await f.sync();
    await updateMemo(first.id, '一台目');
    f.events.before = async () => {
      f.events.before = undefined;
      await f.edit(second.id, '二台目');
    };
    const result = await f.sync();
    assert.equal(result.conflicts.size, 0);
    assert.equal(result.records.find((p) => p.id === first.id)!.memo, '一台目');
    assert.equal(result.records.find((p) => p.id === second.id)!.memo, '二台目');
    assert.equal((await pendingIds()).size, 0);
  });

  test('同じメモの同時変更は確認を待ち、別のカードだけを進める', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '最初' });
    await f.sync();
    await updateMemo(note.id, '未送信');
    await f.edit(note.id, '別端末');
    const other = await saveNote({ memo: '新規' });
    const result = await f.sync();
    assert.equal(result.conflicts.get(note.id)?.remoteMemo, '別端末');
    assert.deepEqual(await pendingIds(), new Set([note.id]));
    assert.deepEqual(
      result.records.map((p) => p.id),
      [other.id],
    );
  });

  test('途中で通信が切れたら未確認の変更を保持して、保存できたグループは再送しない', async () => {
    const f = fixture();
    const notes = await fill();
    f.events.after = async () => {
      if (f.files.size === 5) throw new Error('offline');
    };
    await assert.rejects(f.sync(), /offline/);
    const delivered = new Set(f.files.keys());
    assert(delivered.size >= 5 && delivered.size < 64);
    assert.equal((await pendingIds()).size, notes.length);
    f.events.after = undefined;
    const retry = await f.sync();
    assert(retry.writes.every((name) => !delivered.has(name)));
    assert.equal((await pendingIds()).size, 0);
    assert.equal(retry.records.length, notes.length);
  });

  test('送信中の編集を未送信に残し、ゴミ箱もほかの端末へ反映する', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '送信前' });
    f.events.after = async () => {
      f.events.after = undefined;
      await updateMemo(note.id, '送信中の変更');
    };
    await f.sync();
    assert.deepEqual(await pendingIds(), new Set([note.id]));
    assert.equal((await f.sync()).records[0].memo, '送信中の変更');
    await removePosts([note.id]);
    await f.sync();
    await empty();
    await f.sync();
    const [removed] = await listRecords();
    assert(removed.deletedAt || removed.trashedAt);
  });

  test('壊れたグループや消えたグループを古い端末の内容で作り直さない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '元の版' });
    await f.sync();
    const key = groupOf(note.id);
    const corrupted = f.files.get(key)!.body.replace('元の版', '異なる内容');
    f.save(key, corrupted);
    await updateMemo(note.id, 'こちらで変更');
    await assert.rejects(f.sync());
    assert.equal(f.files.get(key)!.body, corrupted);
    f.files.delete(key);
    await assert.rejects(f.sync());
    assert(!f.files.has(key));
    assert.deepEqual(await pendingIds(), new Set([note.id]));
  });

  test('個別ファイルが消えていたら、控えや端末の内容から復活させない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '以前のカード' });
    const name = note.id + '.json';
    f.save(name, JSON.stringify(note));
    await f.sync();
    f.files.delete(name);
    const pack = f.files.get(groupOf(note.id));
    await assert.rejects(f.sync());
    assert(!f.files.has(name));
    assert.equal(f.files.get(groupOf(note.id)), pack);
    await empty();
    await assert.rejects(f.sync());
    assert.deepEqual(await listRecords(), []);
  });

  test('保存後の読み直しで内容が一致するまでは同期待ちを消さない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: 'データ' });
    f.events.after = async (name) => {
      f.files.get(name)!.body = '{}';
    };
    await assert.rejects(f.sync());
    assert.deepEqual(await pendingIds(), new Set([note.id]));
    assert.equal(await getMeta(CARD_VERSIONS_KEY), undefined);
  });
});
