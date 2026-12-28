import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { forceCloseDatabase, IDBFactory, indexedDB as memory } from 'fake-indexeddb';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { backupBlob, restoreBackup } from '../src/lib/backup';
import { CardVersions } from '../src/lib/card-versions';
import type { CloudCredentials } from '../src/lib/cloud-auth';
import { installDrivePagination } from '../src/lib/drive-pagination';
import { mainDatabase } from '../src/lib/profile-context';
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
  resolveMemoConflict,
  saveNote,
  updateMemo,
} from '../src/lib/repository';
import { SyncCards } from '../src/lib/sync-cards';
import { SyncChanges } from '../src/lib/sync-changes';
import type { MigrationApproval } from '../src/lib/migration-review';
import { deletionMarker } from '../src/lib/validation';
import { SyncRecovery } from '../src/lib/sync-recovery';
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

function fixture(provider: CloudCredentials['provider'] = 'dropbox') {
  const files = new Map<string, { revision: string; body: string }>();
  let seq = 0;
  let writes: string[] = [];
  let reads: string[] = [];
  const save = (name: string, body: string) => {
    const revision = 'r' + ++seq;
    files.set(name, { revision, body });
    return revision;
  };
  type Hook = (name: string) => Promise<void>;
  const events: { before?: Hook; after?: Hook; beforeRetire?: Hook; afterRetire?: Hook } = {};
  const retired: string[] = [];
  // Driveでは実装と同じ一覧処理を通し、同名ファイルのIDも照合する。
  const drive = {
    _getFolder: async (_path: string): Promise<unknown> => undefined,
    _getFileId: async () => 'posts',
    _fileIdCache: new Map<string, string>(),
    stripQuotes: (etag: string) => etag,
    _request: async () => ({
      status: 200,
      responseText: JSON.stringify({
        items: [...files].map(([title, item]) => ({
          title,
          id: 'drive-' + title,
          etag: item.revision,
          mimeType: 'application/json',
        })),
      }),
    }),
  };
  if (provider === 'googledrive') installDrivePagination(drive);
  const get: Remote['get'] = async (path) => {
    assert(path.startsWith(prefix));
    if (provider === 'googledrive' && path === prefix)
      return (await drive._getFolder('/remotestorage' + path)) as Awaited<ReturnType<Remote['get']>>;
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
    if (provider === 'googledrive') drive._fileIdCache.set('/remotestorage' + path, 'drive-' + name);
    writes.push(name);
    await events.after?.(name);
    return { statusCode: 200, revision };
  };
  async function retire(
    method: string,
    url: string,
    options: { body: { path: string; parent_rev: string } },
  ) {
    assert.equal(method, 'POST');
    assert.equal(url, 'https://api.dropboxapi.com/2/files/delete_v2');
    const { path, parent_rev: revision } = options.body;
    const root = '/remotestorage' + prefix;
    assert(path.startsWith(root));
    const name = path.slice(root.length);
    assert(!packName.test(name));
    await events.beforeRetire?.(name);
    if (files.get(name)?.revision !== revision) {
      const error = { '.tag': 'path_write', path_write: { '.tag': 'conflict' } };
      return { status: 409, responseText: JSON.stringify({ error }) };
    }
    const metadata = { '.tag': 'file', path_lower: path, rev: revision };
    files.delete(name);
    retired.push(name);
    await events.afterRetire?.(name);
    return { status: 200, responseText: JSON.stringify({ metadata }) };
  }
  const remote = {
    get,
    put,
    ...(provider === 'googledrive' ? drive : { _request: retire }),
  } as unknown as Remote;
  const transport = {
    remote,
    checkTransfer() {},
    async listRemoteFiles() {
      return (await remote.get(prefix)).body;
    },
  } as unknown as SyncTransport;
  const createEngine = () => new SyncCards(transport, { report() {} } as unknown as SyncReporter);
  const engine = createEngine();
  async function sync(approval?: MigrationApproval, device = engine) {
    reads = [];
    writes = [];
    await device.loadVersions({ ...account, provider });
    const changes = new SyncChanges();
    const records = await device.reconcilePosts(changes, approval);
    return { records, reads, writes, conflicts: device.memoConflicts, summary: changes.summary(records, '') };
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
  return {
    files,
    events,
    save,
    remote,
    sync,
    createEngine,
    edit,
    retired,
    review: () => engine.pendingMigration!,
  };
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
    assert.equal(sent.summary.sent, notes.length);
    assert.equal(sent.summary.received, 0);
    assert(sent.writes.length <= 64 && sent.writes.every((n) => packName.test(n)));
    assert.equal(sent.reads.length, sent.writes.length);
    assert.equal((await pendingIds()).size, 0);
    assert.doesNotMatch(JSON.stringify(await getMeta(CARD_VERSIONS_KEY)), /変更前|dummy|example.invalid/);
    await empty();
    const restored = await f.sync();
    assert.equal(restored.summary.received, notes.length);
    assert.equal(restored.summary.unchanged, 0);
    assert.equal(restored.reads.length, sent.writes.length);
    assert.equal(restored.writes.length, 0);
    assert.equal((await listRecords()).length, notes.length);
    await markAllPending();
    const same = await f.sync();
    assert.equal(same.summary.unchanged, notes.length);
    assert.equal(same.summary.received + same.summary.sent, 0);
    assert.deepEqual([same.reads, same.writes], [[], []]);
    await updateMemo(notes[0].id, '別端末');
    const changed = await f.sync();
    assert.equal(changed.summary.sent, 1);
    assert.equal(changed.summary.unchanged, notes.length - 1);
    assert.deepEqual(changed.writes, [groupOf(notes[0].id)]);
    const extra = await saveNote({ memo: '追加分も自動でまとめる' });
    const next = await f.sync();
    assert.deepEqual(next.writes, [groupOf(extra.id)]);
    assert(!f.files.has(extra.id + '.json'));
    assert.equal((await pendingIds()).size, 0);
  });

  test('照合済みの個別カードを移行し、以後の編集では個別ファイルを作らない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '従来' });
    const name = note.id + '.json';
    const revision = f.save(name, JSON.stringify(note));
    const versions = await CardVersions.load(account);
    await versions!.remember(f.remote, note.id, { revision, body: note, statusCode: 200 });
    await versions!.save([note]);
    const first = await f.sync();
    assert(!first.reads.includes(name));
    assert.deepEqual(first.writes, [groupOf(note.id), groupOf(note.id)]);
    assert.deepEqual(f.retired, [name]);
    assert(!f.files.has(name));
    const pack = await decodePack(groupOf(note.id), f.files.get(groupOf(note.id))!.body);
    assert(!pack.retiring && !pack.originals.size);
    await empty();
    const restore = await f.sync();
    assert(!restore.reads.includes(name));
    assert.equal((await listRecords())[0].memo, note.memo);
    await updateMemo(note.id, '端末で編集');
    const edits = await f.sync();
    assert.deepEqual(edits.writes, [groupOf(note.id)]);
    assert(!f.files.has(name));
  });

  test('移行途中で1組でも読み直せなければ、個別ファイルを1件も片付けない', async () => {
    const f = fixture();
    const notes = await fill();
    for (const note of notes) f.save(note.id + '.json', JSON.stringify(note));
    let writes = 0;
    f.events.after = async (name) => {
      if (++writes === 6) f.files.get(name)!.body = '{}';
    };
    await assert.rejects(f.sync());
    assert.equal(f.retired.length, 0);
    assert(notes.every((note) => f.files.has(note.id + '.json')));
    assert.equal((await pendingIds()).size, notes.length);
  });

  test('0.21.1の控えと違う版は元ファイルを読み、整理直前の再編集も取り込む', async () => {
    const f = fixture();
    const note = await createNote({ memo: '控え' });
    const name = note.id + '.json';
    const key = groupOf(note.id);
    const revision = f.save(name, JSON.stringify(note));
    f.save(key, (await encodePack(key, [note], new Map([[note.id, { revision }]]))).text);
    f.save(name, JSON.stringify({ ...note, memo: '変更済み' }));
    f.events.beforeRetire = async () => {
      f.events.beforeRetire = undefined;
      f.save(name, JSON.stringify({ ...note, memo: '別端末で再編集' }));
    };
    await f.sync();
    assert.deepEqual(f.retired, [name]);
    assert.equal((await listRecords())[0].memo, '別端末で再編集');
    assert.equal(
      (await decodePack(key, f.files.get(key)!.body)).records.get(note.id)?.memo,
      '別端末で再編集',
    );
  });

  test('整理の途中で応答が消えても別の端末で残りから再開できる', async () => {
    const f = fixture();
    const notes = await fill();
    for (const note of notes) f.save(note.id + '.json', JSON.stringify(note));
    f.events.afterRetire = async () => {
      f.events.afterRetire = undefined;
      throw new Error('offline');
    };
    await assert.rejects(f.sync(), /offline/);
    assert(f.retired.length > 0 && f.retired.length < notes.length);
    assert.equal((await pendingIds()).size, notes.length);
    await empty();
    await f.sync();
    assert.equal(f.retired.length, notes.length);
    assert.equal(new Set(f.retired).size, notes.length);
    for (const [name, value] of f.files) {
      const pack = await decodePack(name, value.body);
      assert(!pack.retiring && !pack.originals.size);
    }
    assert.deepEqual(new Set((await listRecords()).map((p) => p.id)), new Set(notes.map((p) => p.id)));
  });

  test('全件整理後に最終形式の書き込みが中断しても未送信の編集は消えない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '保存先' });
    f.save(note.id + '.json', JSON.stringify(note));
    await updateMemo(note.id, '未送信の編集');
    f.events.before = async () => {
      if (f.retired.length) throw new Error('stop');
    };
    await assert.rejects(f.sync(), /stop/);
    assert.equal(f.retired.length, 1);
    assert.equal((await listRecords())[0].memo, '未送信の編集');
    assert.deepEqual(await pendingIds(), new Set([note.id]));
    f.events.before = undefined;
    await f.sync();
    await empty();
    await f.sync();
    assert.equal((await listRecords())[0].memo, '未送信の編集');
  });

  test('同じ版を名乗る控えと個別ファイルの内容が違えば、どちらも上書きしない', async () => {
    const f = fixture();
    const note = await createNote({ memo: '元の内容' });
    const key = groupOf(note.id);
    const revision = f.save(note.id + '.json', JSON.stringify(note));
    const copy = await encodePack(key, [{ ...note, memo: '別の内容' }], new Map([[note.id, { revision }]]));
    f.save(key, copy.text);
    await assert.rejects(f.sync());
    assert.equal(f.retired.length, 0);
    assert.equal(f.files.get(key)!.body, copy.text);
  });

  test('移行後に旧版が同じカードを再送したら、個別の実体も読み直して重複だけを整理する', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '初版' });
    await f.sync();
    const name = note.id + '.json';
    f.save(name, JSON.stringify(note));
    await updateMemo(note.id, '未送信の変更');
    const result = await f.sync();
    assert(result.reads.includes(name));
    assert.deepEqual(f.retired, [name]);
    assert.equal(f.files.size, 1);
    assert.equal((await pendingIds()).size, 0);
    await empty();
    assert.equal((await f.sync()).records[0].memo, '未送信の変更');
  });

  test('旧版と新版に異なる内容があれば、ほかの個別ファイルも含めて変更せず、案内に内容を出さない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '新形式の秘密' });
    await f.sync();
    f.save(note.id + '.json', JSON.stringify({ ...note, memo: '旧形式の秘密' }));
    const other = await createNote({ memo: '別のカード' });
    f.save(other.id + '.json', JSON.stringify(other));
    await updateMemo(note.id, 'この端末の編集');
    const before = structuredClone(f.files);
    await assert.rejects(f.sync(), (error) => {
      assert(error instanceof SyncRecovery);
      assert.match(error.message, /旧形式と新形式/);
      assert.match(error.advice, /各端末でバックアップ/);
      assert.doesNotMatch(error.message + error.advice, /秘密|この端末の編集/);
      return true;
    });
    assert.deepEqual(f.files, before);
    assert.deepEqual(f.retired, []);
    assert.deepEqual(await pendingIds(), new Set([note.id]));
    assert.deepEqual(
      (await listRecords()).map((post) => post.memo),
      ['この端末の編集'],
    );
  });

  test('旧・新形式からカード単位で選んだ内容だけを移行し、別の端末にも同じ結果を復元する', async () => {
    const f = fixture();
    const one = await saveNote({ memo: '新1' });
    const two = await saveNote({ memo: '新2' });
    await f.sync();
    f.save(one.id + '.json', JSON.stringify({ ...one, memo: '旧1' }));
    f.save(two.id + '.json', JSON.stringify({ ...two, memo: '旧2' }));
    await assert.rejects(f.sync(), /旧形式と新形式/);
    assert.equal(f.review().size, 2);
    const before = structuredClone(f.files);
    await assert.rejects(
      f.sync({ review: f.review(), choices: new Map([[one.id, 'old']]) }),
      /旧形式と新形式/,
    );
    assert.deepEqual(f.files, before);
    const resolved = await f.sync({
      review: f.review(),
      choices: new Map([
        [one.id, 'old'],
        [two.id, 'packed'],
      ]),
    });
    assert.equal(resolved.summary.sent, 2);
    assert.equal(f.review(), undefined);
    assert.deepEqual(resolved.records.map((r) => r.memo).sort(), ['新2', '旧1']);
    assert.equal(f.retired.length, 2);
    await empty();
    assert.deepEqual((await f.sync()).records.map((r) => r.memo).sort(), ['新2', '旧1']);
  });

  test('選択後に未送信メモの統合で再照合しても、完了した移行の選択を使い回さない', async () => {
    const f = fixture();
    const note = await saveNote({ memo: '新形式の本文' });
    await f.sync();
    await updateMemo(note.id, 'この端末の未送信メモ');
    const name = note.id + '.json';
    f.save(name, JSON.stringify({ ...note, memo: '旧端末からの再送' }));
    await assert.rejects(f.sync(), /旧形式と新形式/);
    const result = await f.sync({ review: f.review(), choices: new Map([[note.id, 'packed']]) });
    assert.equal(result.records[0].memo, 'この端末の未送信メモ');
    assert.equal(result.summary.sent, 1);
    assert.deepEqual(f.retired, [name]);
    assert.equal((await pendingIds()).size, 0);
    await empty();
    assert.equal((await f.sync()).records[0].memo, 'この端末の未送信メモ');
  });

  test('表示後の端末編集、同一内容の別版、再表示前の古い選択ではファイルを変更しない', async () => {
    const f = fixture();
    const record = await saveNote({ memo: '新' });
    await f.sync();
    const name = record.id + '.json';
    const older = JSON.stringify({ ...record, memo: '旧' });
    f.save(name, older);
    await assert.rejects(f.sync(), /旧形式と新形式/);
    const stale = f.review();
    const choices = new Map([[record.id, 'packed' as const]]);
    f.save(name, older);
    const before = structuredClone(f.files);
    await assert.rejects(f.sync({ review: stale, choices }), /旧形式と新形式/);
    await assert.rejects(f.sync({ review: stale, choices }), /比較した内容/);
    await updateMemo(record.id, '未送信');
    await assert.rejects(f.sync({ review: f.review(), choices }), /旧形式と新形式/);
    assert.deepEqual(f.files, before);
    assert.equal(f.review().get(record.id)?.local?.memo, '未送信');
    assert.deepEqual(f.retired, []);
    assert.deepEqual(await pendingIds(), new Set([record.id]));
  });

  test('削除記録を選択したとき、古い本文が復活せず、読み戻した削除記録の形式を維持する', async () => {
    const f = fixture();
    const record = await saveNote({ memo: '古い内容' });
    await f.sync();
    const deleted = deletionMarker(record.kind, record.id, record.updatedAt);
    f.save(record.id + '.json', JSON.stringify(deleted));
    await assert.rejects(f.sync(), /旧形式と新形式/);
    const {
      records: [result],
    } = await f.sync({ review: f.review(), choices: new Map([[record.id, 'old']]) });
    assert.equal(result.purged, true);
    assert.equal(result.updatedAt, result.deletedAt);
    await empty();
    assert.deepEqual((await f.sync()).records, [result]);
    assert.doesNotMatch(JSON.stringify([...f.files.values()]), /古い内容/);
  });

  test('選択後にほかの端末で旧ファイルが変わったら、指定した旧版に限る削除を中止する', async () => {
    const f = fixture();
    const record = await saveNote({ memo: '新しい内容' });
    await f.sync();
    const name = record.id + '.json';
    f.save(name, JSON.stringify({ ...record, memo: '旧' }));
    await assert.rejects(f.sync(), /旧形式と新形式/);
    f.events.beforeRetire = async (file) => {
      f.events.beforeRetire = undefined;
      f.save(file, JSON.stringify({ ...record, memo: '別端末の編集' }));
    };
    await assert.rejects(
      f.sync({ review: f.review(), choices: new Map([[record.id, 'packed']]) }),
      /旧形式と新形式|比較した内容/,
    );
    assert.deepEqual(f.retired, []);
    assert.equal(JSON.parse(f.files.get(name)!.body).memo, '別端末の編集');
    assert.equal((await listRecords())[0].memo, '新しい内容');
  });

  test('整理の応答を失った後、旧端末が古い個別ファイルを再作成しても移行中の新しいメモを失わない', async () => {
    const f = fixture();
    const note = await createNote({ memo: '新しいメモ' });
    const name = note.id + '.json';
    const key = groupOf(note.id);
    f.save(name, JSON.stringify(note));
    f.events.afterRetire = async () => {
      f.events.afterRetire = undefined;
      throw new Error('offline');
    };
    await assert.rejects(f.sync(), /offline/);
    const saved = f.files.get(key)!;
    assert((await decodePack(key, saved.body)).retiring);
    await empty();
    const updatedAt = new Date(Date.parse(note.updatedAt) - 1000).toISOString();
    f.save(name, JSON.stringify({ ...note, updatedAt, memo: '古いメモ' }));
    await assert.rejects(f.sync(), /旧形式と新形式/);
    assert.deepEqual(f.files.get(key), saved);
    assert(f.files.has(name));
    assert.deepEqual(await listRecords(), []);
  });

  test('照合記録を保存する空きがない端末では、旧ファイルに触れず、復旧後に整理する', async (t) => {
    const f = fixture();
    const note = await createNote({ memo: '移行中' });
    const name = note.id + '.json';
    f.save(name, JSON.stringify(note));
    const put = IDBObjectStore.prototype.put;
    const fail = t.mock.method(
      IDBObjectStore.prototype,
      'put',
      function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
        if (this.name === 'meta' && args[1] === CARD_VERSIONS_KEY)
          throw new DOMException('容量不足', 'QuotaExceededError');
        return put.apply(this, args);
      },
    );
    await assert.rejects(f.sync(), { name: 'QuotaExceededError' });
    assert(f.files.has(name));
    assert.deepEqual(f.retired, []);
    fail.mock.restore();
    await f.sync();
    assert.deepEqual(f.retired, [name]);
    assert.equal((await listRecords())[0].memo, note.memo);
  });

  test('整理中に他端末が先に移行を完了して編集した場合、再照合してその編集を引き継ぐ', async () => {
    const f = fixture();
    const note = await createNote({ memo: '元の版' });
    const key = groupOf(note.id);
    const name = note.id + '.json';
    f.save(name, JSON.stringify(note));
    f.events.beforeRetire = async () => {
      f.events.beforeRetire = undefined;
      f.files.delete(name);
      const updatedAt = new Date(Date.parse(note.updatedAt) + 1000).toISOString();
      const pack = await encodePack(key, [{ ...note, updatedAt, memo: '他端末で編集' }]);
      f.save(key, pack.text);
    };
    const result = await f.sync();
    assert.equal(result.records[0].memo, '他端末で編集');
    assert.equal((await listRecords())[0].memo, '他端末で編集');
    assert.deepEqual(f.retired, []);
    assert.equal(f.files.size, 1);
  });

  test('0.21.1で同じ組に混在した個別の控えと新規カードを両方残す', async () => {
    const f = fixture();
    const cards = await fill();
    const note = cards.find((p) => cards.some((q) => q !== p && groupOf(p.id) === groupOf(q.id)))!;
    const key = groupOf(note.id);
    const mixed = cards.filter((p) => groupOf(p.id) === key);
    await empty();
    const revision = f.save(note.id + '.json', JSON.stringify(note));
    f.save(key, (await encodePack(key, mixed, new Map([[note.id, { revision }]]))).text);
    await f.sync();
    assert.deepEqual(f.retired, [note.id + '.json']);
    const pack = await decodePack(key, f.files.get(key)!.body);
    assert(!pack.retiring && !pack.originals.size);
    assert.deepEqual(new Set(pack.records.keys()), new Set(mixed.map((p) => p.id)));
    assert.equal((await listRecords()).length, mixed.length);
  });

  test('整理直後に応答を失い、組も消えた場合は不完全な一覧で同期を完了しない', async () => {
    const f = fixture();
    const note = await createNote({ memo: '移行中' });
    f.save(note.id + '.json', JSON.stringify(note));
    f.events.afterRetire = async () => {
      f.files.delete(groupOf(note.id));
      throw new Error('offline');
    };
    await assert.rejects(f.sync(), /offline/);
    await assert.rejects(f.sync());
    assert.equal(f.files.size, 0);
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

  test('別の組の412で再照合しても、読み戻し済みの組の変更だけを送信件数に含める', async () => {
    const f = fixture();
    const notes = await fill();
    await f.sync();
    // 保存先の一覧で隣り合う組にして、必ず同じバッチで並行して送る。
    const [one, two] = f.files.keys();
    const first = notes.find((post) => groupOf(post.id) === one)!;
    const second = notes.find((post) => groupOf(post.id) === two)!;
    await updateMemo(first.id, '先に送信');
    await updateMemo(second.id, '再照合して送信');
    let collided = false;
    f.events.before = async (name) => {
      if (name !== groupOf(second.id) || collided) return;
      collided = true;
      f.save(name, f.files.get(name)!.body);
    };
    const result = await f.sync();
    assert(collided);
    assert.deepEqual(result.writes, [groupOf(first.id), groupOf(second.id)]);
    assert.equal(result.summary.sent, 2);
    assert.equal(result.summary.received, 0);
    assert.equal(result.summary.unchanged, notes.length - 2);
  });

  for (const provider of ['googledrive', 'dropbox'] as const) {
    test(provider + ' 古いバックアップの復元後もクラウドの新しい本文と完全削除の記録を守る', async () => {
      const cloud = fixture(provider);
      const edited = await saveNote({ memo: '- [ ] 出発時刻を確認' });
      const removed = await saveNote({ memo: '旧版にだけ残るメモ' });
      await cloud.sync();
      const { file } = await backupBlob();

      await updateMemo(edited.id, '- [x] 出発時刻を確認\n集合は午後3時');
      await removePosts([removed.id]);
      const added = await saveNote({ memo: '別端末で追加したメモ' });
      await cloud.sync();
      const current = await listRecords();
      assert.equal(current.find((post) => post.id === added.id)?.memo, added.memo);
      assert.ok(current.find((post) => post.id === removed.id)?.deletedAt);
      assert.equal(
        current.find((post) => post.id === edited.id)?.memo,
        '- [x] 出発時刻を確認\n集合は午後3時',
      );

      // 空の端末で古い2件を復元。照合記録のない最初の同期で古い2件を送らない。
      await empty();
      assert.equal((await restoreBackup(file))?.imported, 2);
      assert.deepEqual(await pendingIds(), new Set([edited.id, removed.id]));
      const device = cloud.createEngine();
      const first = await cloud.sync(undefined, device);
      assert.equal(first.conflicts.size, 0);
      assert.deepEqual(first.writes, []);
      assert.deepEqual(await listRecords(), current);
      assert.equal((await pendingIds()).size, 0);

      // 同じ控えを再度読んでも、削除済みカードを送信待ちに戻さない。
      assert.equal((await restoreBackup(file))?.skipped, 2);
      const again = await cloud.sync(undefined, device);
      assert.deepEqual([again.reads, again.writes], [[], []]);
      assert.deepEqual(await listRecords(), current);
      assert.equal((await pendingIds()).size, 0);
    });

    test(provider + ' 2端末の同一メモを、応答消失・再接続・競合解決後の再送まで保護する', async () => {
      const cloud = fixture(provider);
      const second = new IDBFactory();
      const otherEngine = cloud.createEngine();
      const syncSecond = () => cloud.sync(undefined, otherEngine);
      // 片方の端末を閉じてから、もう一方の独立したIndexedDBを開く。
      async function switchTo(storage: IDBFactory) {
        const db = await mainDatabase();
        const closed = new Promise<void>((ok) => db.addEventListener('close', () => ok(), { once: true }));
        (forceCloseDatabase as unknown as (db: IDBDatabase) => void)(db);
        await closed;
        globalThis.indexedDB = storage;
      }
      try {
        const note = await saveNote({ memo: '共通のメモ' });
        await cloud.sync();
        await switchTo(second);
        assert.equal((await syncSecond()).records[0].memo, '共通のメモ');
        await updateMemo(note.id, '端末Bの編集');
        await switchTo(memory);
        await updateMemo(note.id, '端末Aの編集');
        cloud.events.after = async () => {
          throw new Error('response lost');
        };
        await assert.rejects(cloud.sync(), /response lost/);
        assert.deepEqual(await pendingIds(), new Set([note.id]));
        cloud.events.after = undefined;
        const stored = cloud.files.get(groupOf(note.id));
        await switchTo(second);
        const conflict = (await syncSecond()).conflicts.get(note.id);
        assert(conflict);
        assert.equal(conflict.localMemo, '端末Bの編集');
        assert.equal(conflict.remoteMemo, '端末Aの編集');
        assert.deepEqual(await pendingIds(), new Set([note.id]));
        await switchTo(memory);
        // Aの送信済み変更は読み戻しだけで確認し、Bの未解決の版を勝手に変更しない。
        assert.deepEqual((await cloud.sync()).writes, []);
        assert.equal((await pendingIds()).size, 0);
        await switchTo(second);
        const again = (await syncSecond()).conflicts.get(note.id);
        assert(again);
        assert.equal((await listRecords())[0].memo, '端末Bの編集');
        await resolveMemoConflict(again, 'local');
        cloud.events.before = async () => {
          throw new Error('offline');
        };
        await assert.rejects(syncSecond(), /offline/);
        assert.equal(cloud.files.get(groupOf(note.id)), stored);
        assert.deepEqual(await pendingIds(), new Set([note.id]));
        cloud.events.before = undefined;
        assert.deepEqual((await syncSecond()).writes, [groupOf(note.id)]);
        assert.equal((await pendingIds()).size, 0);
        await switchTo(memory);
        assert.deepEqual((await cloud.sync()).writes, []);
        assert.equal((await listRecords())[0].memo, '端末Bの編集');
      } finally {
        if (indexedDB !== memory) await switchTo(memory);
      }
    });
  }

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
    const revision = f.save(name, JSON.stringify(note));
    const key = groupOf(note.id);
    f.save(key, (await encodePack(key, [note], new Map([[note.id, { revision }]]))).text);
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
