import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  createDriveItemOnce,
  driveFolderType,
  type DriveCreation,
  type DriveMetadata,
} from '../src/lib/drive-creation';

const folder = { id: 'parent', name: 'TrueFav Originals', role: 'originals' };
const initial = { truefavRole: folder.role, note: '残す' };
const target = 'sample';
const otherKey =
  'tfq1-' + createHash('sha256').update(target).digest('hex').slice(0, 32) + '-' + 'a'.repeat(32);

// 読み取りごとに独立したスナップショットを返し、PATCHしたキーだけを共有状態に反映する。
function drive() {
  const properties: Record<string, string> = { ...initial };
  const parent = {
    id: folder.id,
    name: folder.name,
    mimeType: driveFolderType,
    ownedByMe: true,
    shared: false,
    trashed: false,
    appProperties: properties,
  };
  const created: string[] = [];
  const items = new Map<string, string>();
  const request: DriveMetadata = async (path, options = {}) => {
    assert.equal(path.split('?')[0], '/drive/v3/files/parent');
    if (options.method === 'PATCH') {
      const patch = JSON.parse(String(options.body));
      assert.deepEqual(Object.keys(patch), ['appProperties']);
      for (const [key, value] of Object.entries(patch.appProperties)) {
        if (value === null) delete properties[key];
        else {
          assert.ok(typeof value === 'string');
          assert.ok(Buffer.byteLength(key + value) <= 124);
          properties[key] = value;
        }
      }
      assert.ok(Object.keys(properties).length <= 30);
    } else assert.equal(options.method ?? 'GET', 'GET');
    return Response.json(parent, { headers: { Date: new Date().toUTCString() } });
  };
  function job(name = target): DriveCreation {
    return {
      folder,
      target: name,
      request,
      find: async () => items.get(name),
      create: async () => {
        created.push(name);
        const id = 'file-' + created.length;
        items.set(name, id);
        return id;
      },
    };
  }
  return { job, request, parent, properties, created };
}

function rendezvous() {
  let resume!: () => void;
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let count = 0;
  return () => {
    if (++count === 2) resume();
    return waiting;
  };
}

test('同じ対象で採番が重なっても、作成は1回だけで後続は同じIDを使う', { timeout: 3000 }, async () => {
  const d = drive();
  const meet = rendezvous();
  const save = () => {
    const job = d.job();
    let reads = 0;
    job.request = async (path, options) => {
      const result = await d.request(path, options);
      // 両方が相手の確定番号を知らない状態で採番する。
      if (options?.method !== 'PATCH' && ++reads === 2) await meet();
      return result;
    };
    return createDriveItemOnce(job);
  };
  const results = await Promise.all([save(), save()]);
  assert.deepEqual(d.created, [target]);
  assert.deepEqual(
    results.map((value) => value.id),
    ['file-1', 'file-1'],
  );
  assert.equal(results.filter((value) => value.created).length, 1);
  assert.deepEqual(d.properties, initial);
});

test('同じ親でも異なる対象は相手の作成完了を待たない', { timeout: 3000 }, async () => {
  const d = drive();
  const meet = rendezvous();
  const results = await Promise.all(
    ['one', 'two'].map((name) => {
      const job = d.job(name);
      return createDriveItemOnce({
        ...job,
        create: async (markSending) => {
          await meet();
          return job.create(markSending);
        },
      });
    }),
  );
  assert.deepEqual(d.created.sort(), ['one', 'two']);
  assert.notEqual(results[0].id, results[1].id);
  assert.deepEqual(d.properties, initial);
});

test('期限切れの予約を回収し、用途と無関係な属性を残す', async () => {
  const d = drive();
  d.properties[otherKey] = '0:1';
  assert.equal((await createDriveItemOnce(d.job())).created, true);
  assert.deepEqual(d.properties, initial);
});

test('端末の時計が進んでいても、Drive上で有効な予約を取り除かない', async (t) => {
  const d = drive();
  const expires = Date.now() + 120000;
  // 別の対象の予約も掃除の対象になるので、ここでは異なる内容を保存する。
  d.properties[otherKey] = '1:' + expires;
  t.mock.method(Date, 'now', () => expires + 3600000);
  await createDriveItemOnce(d.job('different'));
  assert.equal(d.properties[otherKey], '1:' + expires);
});

test('再検索の途中で予約が失われた場合も、原本を送信しない', async () => {
  const d = drive();
  const job = d.job();
  job.find = async () => {
    for (const key of Object.keys(d.properties)) if (key.startsWith('tfq1-')) delete d.properties[key];
    return undefined;
  };
  await assert.rejects(createDriveItemOnce(job), /reservation lost/);
  assert.deepEqual(d.created, []);
  assert.deepEqual(d.properties, initial);
});

test('送信前のエラーは即時に解放し、送信後に成否が不明なら期限付き予約を残す', async () => {
  for (const sending of [false, true]) {
    const d = drive();
    const job = d.job();
    job.create = async (markSending) => {
      if (sending) markSending();
      throw new Error('offline');
    };
    await assert.rejects(createDriveItemOnce(job), /offline/);
    const remaining = Object.entries(d.properties).filter(([key]) => key.startsWith('tfq1-'));
    assert.equal(remaining.length, sending ? 1 : 0);
    if (sending) assert.ok(Number(remaining[0][1].split(':')[1]) > Date.now());
  }
});

test('採番後に自分の予約が消えたら新規作成を中止する', async () => {
  const d = drive();
  const job = d.job();
  job.request = async (path, options) => {
    const result = await d.request(path, options);
    if (options?.method === 'PATCH') {
      for (const [key, value] of Object.entries(d.properties)) {
        if (key.startsWith('tfq1-') && value.startsWith('1:')) delete d.properties[key];
      }
    }
    return result;
  };
  await assert.rejects(createDriveItemOnce(job), /reservation lost/);
  assert.deepEqual(d.created, []);
  assert.deepEqual(d.properties, initial);
});

test('順番待ちを中止したら自分の予約だけを外す', { timeout: 3000 }, async () => {
  const d = drive();
  const before = '1:' + (Date.now() + 60000);
  d.properties[otherKey] = before;
  const controller = new AbortController();
  const job = d.job();
  job.signal = controller.signal;
  job.request = async (path, options) => {
    const result = await d.request(path, options);
    if (options?.method !== 'PATCH' && Object.values(d.properties).some((value) => value.startsWith('2:')))
      setImmediate(() => controller.abort());
    return result;
  };
  await assert.rejects(createDriveItemOnce(job), { name: 'AbortError' });
  assert.deepEqual(d.created, []);
  assert.deepEqual(d.properties, { ...initial, [otherKey]: before });
});

test('親のID・名前・用途・所有者・共有状態が不適切なら予約を書かない', async () => {
  for (const change of [
    { id: 'wrong' },
    { name: 'other' },
    { appProperties: {} },
    { ownedByMe: false },
    { shared: true },
    { trashed: true },
    { mimeType: 'text/plain' },
  ]) {
    const d = drive();
    Object.assign(d.parent, change);
    const job = d.job();
    job.request = async (path, options) => {
      assert.notEqual(options?.method, 'PATCH');
      return d.request(path, options);
    };
    await assert.rejects(createDriveItemOnce(job), /Unsafe Drive parent/);
    assert.deepEqual(d.created, []);
  }
});
