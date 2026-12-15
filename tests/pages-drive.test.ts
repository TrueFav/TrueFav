import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';

// 配布する JS を変換せず、そのまま読み込む。
const { readTestCard } = await import(new URL('../web/pages/drive.js', import.meta.url).href);
const options = { code: 'abc12', token: 'mock-token', signal: new AbortController().signal };
const endpoint = 'https://www.googleapis.com/drive/v3/files';
const folderType = 'application/vnd.google-apps.folder';
const link = 'https://drive.google.com/file/d/mock-original/view';
const id = 'web-' + createHash('sha256').update(link).digest('hex');
const card = {
  kind: 'bookmark',
  id,
  url: link,
  title: '試験資料.txt',
  memo: '試験メモ',
  tags: ['drive.google.com'],
  text: '',
  '@context': 'http://remotestorage.io/spec/modules/truefavqaabc12/post',
};

function directory() {
  const common = { ownedByMe: true, shared: false, trashed: false };
  const folder = { ...common, mimeType: folderType };
  const qa = { ...folder, appProperties: { truefavQA: options.code } };
  return [
    { ...folder, id: 'base', name: 'remotestorage', parents: ['my-root'] },
    { ...qa, id: 'trial', name: 'truefavqaabc12', parents: ['base'] },
    { ...qa, id: 'posts', name: 'posts', parents: ['trial'] },
    {
      ...common,
      id: 'mock-card',
      name: id + '.json',
      parents: ['posts'],
      mimeType: 'application/json',
      size: String(Buffer.byteLength(JSON.stringify(card))),
    },
  ].map((file) => ({ files: [file] }));
}

// 応答を使い切った後も、本物の fetch にはフォールバックしない。
function mockDrive(t: TestContext) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const queue: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    calls.push({ url: new URL(input), init });
    assert.ok(queue.length, '想定外の通信');
    const value = queue.shift();
    if (value instanceof Error) throw value;
    return value instanceof Response ? value : Response.json(value);
  });
  return { calls, queue };
}

test('Pages は試験フォルダー直下のカード JSON だけを GET し、表示用の項目を返す', async (t) => {
  const { calls, queue } = mockDrive(t);
  queue.push(...directory(), card);
  assert.deepEqual(await readTestCard(options), { title: card.title, memo: card.memo, url: link });
  assert.equal(calls.length, 5);
  for (const { init } of calls) {
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.signal, options.signal);
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer ' + options.token);
  }

  const parents = ['root', 'base', 'trial', 'posts'];
  for (const [i, { url }] of calls.slice(0, 4).entries()) {
    assert.equal(url.origin + url.pathname, endpoint);
    assert.equal(url.searchParams.get('pageSize'), '2');
    assert.equal(url.searchParams.get('spaces'), 'drive');
    const name = directory()[i].files[0].name;
    const filter = i < 3 ? ` and name = '${name}' and mimeType = '${folderType}'` : '';
    assert.equal(url.searchParams.get('q'), `trashed = false and '${parents[i]}' in parents` + filter);
  }
  assert.equal(calls[4].url.href, endpoint + '/mock-card?alt=media');
});

test('Pages は確認した posts が空のときだけ待機し、その後の新しいカードを再取得できる', async (t) => {
  const { calls, queue } = mockDrive(t);
  queue.push(...directory().slice(0, 3), { files: [] });
  assert.equal(await readTestCard(options), null);
  assert.equal(calls.length, 4);
  queue.push(...directory(), { ...card, tags: [], memo: undefined });
  assert.deepEqual(await readTestCard(options), { title: card.title, memo: '', url: link });
});

test('Pages は試験コードの誤りと切断を通信前に拒否し、認証切れを識別できる', async (t) => {
  const { calls, queue } = mockDrive(t);
  for (const code of ['', 'abc1', 'ABC12', 'abcdef', 'abc1g', "ab'12", ['abc12']]) {
    await assert.rejects(readTestCard({ ...options, code }));
  }
  await assert.rejects(readTestCard({ ...options, signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(calls.length, 0);
  queue.push(new Response(null, { status: 401 }));
  await assert.rejects(readTestCard(options), { status: 401 });
  assert.equal(calls.length, 1);
});

test('Pages はどの階層でも重複・一覧不備・所有者や試験範囲の不一致で直ちに停止する', async (t) => {
  const { calls, queue } = mockDrive(t);
  for (const [i, { files }] of directory().entries()) {
    const invalid: Record<string, unknown>[] = [
      { shared: true },
      { trashed: true },
      { ownedByMe: false },
      { id: "bad'input" },
      { id: 'root' },
      { name: 'other' },
      { mimeType: 'text/plain' },
      { parents: [] },
      { parents: ['base', 'other'] },
    ];
    if (i > 0) invalid.push({ parents: ['other'] });
    if (i === 1 || i === 2) invalid.push({ appProperties: { truefavQA: '00000' } });
    if (i === 3) invalid.push({ size: '4097' }, { size: '0' });
    const badLists = [
      { files: [...files, ...files] },
      { files, nextPageToken: 'another-page' },
      { files, incompleteSearch: true },
      ...invalid.map((fields) => ({ files: [{ ...files[0], ...fields }] })),
    ];
    if (i < 3) badLists.push({ files: [] });
    for (const list of badLists) {
      const before = calls.length;
      queue.push(...directory().slice(0, i), list);
      await assert.rejects(readTestCard(options));
      assert.equal(calls.length - before, i + 1);
    }
  }
});

test('Pages は別のリンク・本文付きカード・サイズ超過・壊れた JSON を拒否する', async (t) => {
  const { queue } = mockDrive(t);
  const wrongId = 'web-' + '1'.repeat(64);
  const changed = directory();
  changed[3].files[0].name = wrongId + '.json';
  queue.push(...changed, card);
  await assert.rejects(readTestCard(options));

  // ID とファイル名が一致していても、Google Drive 以外のリンクは表示しない。
  const url = 'https://drive.google.com.example.com/file/d/mock-original/view';
  const other = 'web-' + createHash('sha256').update(url).digest('hex');
  changed[3].files[0].name = other + '.json';
  queue.push(...changed, { ...card, id: other, url });
  await assert.rejects(readTestCard(options));

  for (const patch of [
    { kind: 'post' },
    { id: wrongId },
    { url: 'https://drive.google.com/file/d/different/view' },
    { url: link + '?other' },
    { title: ' ' },
    { title: 'a'.repeat(257) },
    { memo: 'b'.repeat(1025) },
    { text: '本文' },
    { tags: ['tag'] },
    { file: {} },
    { attachments: [] },
    { trashedAt: '2026-01-01' },
  ]) {
    queue.push(...directory(), { ...card, ...patch });
    await assert.rejects(readTestCard(options));
  }
  for (const raw of ['{', ' '.repeat(4097) + JSON.stringify(card)]) {
    queue.push(...directory(), new Response(raw));
    await assert.rejects(readTestCard(options));
  }
});

// 編集版でも読み取りと同じ階層、同じ架空のカードを使う。
// 端末の時計が遅れている場合も再現できるよう、更新日時を将来に設定する。
const { matchesUpload, readEditableCard, saveMemo } = await import(
  new URL('../web/pages/memo.js', import.meta.url).href
);
const original = { ...card, savedAt: '2025-01-01T00:00:00.000Z', updatedAt: '2099-01-01T00:00:00.000Z' };
const revised = { ...original, memo: '一行目\n二行目', updatedAt: '2099-01-01T00:00:00.001Z' };

function editable(data: Record<string, unknown> = original, version = '1', fields = {}) {
  const folders = directory();
  const json = JSON.stringify(data);
  Object.assign(folders[3].files[0], {
    version,
    sha256Checksum: createHash('sha256').update(json).digest('hex'),
    size: String(Buffer.byteLength(json)),
    ...fields,
  });
  return [...folders, data];
}

function metadata(data = original, version = '1') {
  return {
    id: 'mock-card',
    title: id + '.json',
    mimeType: 'application/json',
    fileSize: String(Buffer.byteLength(JSON.stringify(data))),
    parents: [{ id: 'posts' }],
    labels: { trashed: false },
    etag: '"revision-' + version + '"',
    version,
  };
}

test('編集版はメモと更新時刻だけを変更し、同じカードを照合してから戻せる', async (t) => {
  const { calls, queue } = mockDrive(t);
  const restored = { ...original, updatedAt: '2099-01-01T00:00:00.002Z' };
  queue.push(...editable(), ...editable(), metadata(), { id: 'mock-card' }, ...editable(revised, '2'));
  const first = await readEditableCard(options);
  const saved = await saveMemo(options, first, ' ' + revised.memo + ' ');
  assert.equal(saved.memo, revised.memo);

  queue.push(
    ...editable(revised, '2'),
    metadata(revised, '2'),
    { id: 'mock-card' },
    ...editable(restored, '3'),
  );
  const last = await saveMemo(options, saved, first.memo);
  assert.equal(last.memo, first.memo);
  assert.equal(last.version, '3');

  const writes = calls.filter(({ init }) => init.method !== 'GET');
  assert.equal(writes.length, 2);
  for (const [i, { url, init }] of writes.entries()) {
    assert.equal(
      url.href,
      'https://www.googleapis.com/upload/drive/v2/files/mock-card?uploadType=media&fields=id',
    );
    assert.equal(init.method, 'PUT');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.signal, options.signal);
    assert.equal(new Headers(init.headers).get('If-Match'), '"revision-' + (i + 1) + '"');
    assert.equal(new Headers(init.headers).get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(String(init.body)), [revised, restored][i]);
  }
  assert.equal(queue.length, 0);
});

test('空欄の保存では本体と同様に memo を取り除く。変更なしと不正な入力は通信しない', async (t) => {
  const { calls, queue } = mockDrive(t);
  queue.push(...editable());
  const first = await readEditableCard(options);
  const count = calls.length;
  for (const input of [original.memo, '   ' + original.memo, 'x'.repeat(1025), '\0', '\u202e', []]) {
    await assert.rejects(saveMemo(options, first, input), { status: 422 });
  }
  assert.equal(calls.length, count);
  const empty = { ...revised, memo: undefined };
  queue.push(...editable(), metadata(), { id: 'mock-card' }, ...editable(empty, '2'));
  assert.equal((await saveMemo(options, first, '   ')).memo, '');
  const put = calls.find(({ init }) => init.method === 'PUT');
  assert.ok(put && !Object.hasOwn(JSON.parse(String(put.init.body)), 'memo'));
});

test('競合、差し替え、共有、予約中、版やハッシュの不一致は送信前に止まる', async (t) => {
  const { calls, queue } = mockDrive(t);
  queue.push(...editable());
  const first = await readEditableCard(options);
  const busy = directory();
  Object.assign(busy[2].files[0], { appProperties: { truefavQA: options.code, 'tfq1-active': 'pending' } });
  for (const response of [
    editable(original, '2'),
    editable(revised),
    editable(original, '1', { id: 'replacement' }),
    editable(original, '1', { sha256Checksum: '0'.repeat(64) }),
    editable(original, '1', { shared: true }),
    busy.slice(0, 3),
    [...directory().slice(0, 3), { files: [] }],
  ]) {
    queue.push(...response);
    await assert.rejects(saveMemo(options, first, '変更'));
    queue.length = 0;
  }
  for (const patch of [
    { etag: '*' },
    { etag: 'W/"weak"' },
    { version: '2' },
    { id: 'other' },
    { title: 'other.json' },
    { fileSize: '1' },
    { labels: { trashed: true } },
    { parents: [{ id: 'other' }] },
  ]) {
    queue.push(...editable(), { ...metadata(), ...patch });
    await assert.rejects(saveMemo(options, first, '変更'), { status: 409 });
  }
  assert.ok(calls.every(({ init }) => init.method === 'GET'));
});

test('条件付き更新が拒否された場合と送信後の検証に失敗した場合に再送しない', async (t) => {
  const { calls, queue } = mockDrive(t);
  queue.push(...editable());
  const first = await readEditableCard(options);
  for (const status of [401, 409, 412, 503]) {
    queue.push(...editable(), metadata(), new Response(null, { status }));
    await assert.rejects(saveMemo(options, first, '変更'), { status });
  }
  queue.push(...editable(), metadata(), { id: 'mock-card' }, ...editable(revised, '2'));
  await assert.rejects(saveMemo(options, first, '異なるメモ'));
  assert.equal(calls.filter(({ init }) => init.method === 'PUT').length, 5);
  assert.equal(queue.length, 0);
});

test('送信前の通信断では更新せず、復旧後の操作で再確認して一度だけ保存する', async (t) => {
  const { calls, queue } = mockDrive(t);
  const sent: string[] = [];
  const remember = (checksum: string) => sent.push(checksum);
  queue.push(...editable(), ...editable(), new TypeError('ETag 取得中に切断'));
  const first = await readEditableCard(options);
  await assert.rejects(saveMemo(options, first, revised.memo, remember), /ETag/);
  assert.equal(sent.length, 0);
  assert.ok(calls.every(({ init }) => init.method === 'GET'));

  queue.push(...editable(), ...editable(), metadata(), { id: 'mock-card' }, ...editable(revised, '2'));
  const latest = await readEditableCard(options);
  assert.deepEqual(latest, first);
  const saved = await saveMemo(options, latest, revised.memo, remember);
  assert.deepEqual(sent, [saved.checksum]);
  assert.equal(calls.filter(({ init }) => init.method === 'PUT').length, 1);
  assert.equal(queue.length, 0);
});

test('保存・復元後に応答が失われても、照合は読み取りだけで行う', async (t) => {
  const { calls, queue } = mockDrive(t);
  const restored = { ...original, updatedAt: '2099-01-01T00:00:00.002Z' };
  queue.push(...editable());
  let latest = await readEditableCard(options);
  const cases = [
    // PUT が成功した直後に通信が切れた場合。
    { before: original, after: revised, result: [new TypeError('応答を受信できません')] },
    // 取り消しの応答が届き、その後の読み戻しだけ失敗した場合。
    { before: revised, after: restored, result: [{ id: 'mock-card' }, new TypeError('確認できません')] },
  ];
  for (const [i, { before, after, result }] of cases.entries()) {
    const sent: string[] = [];
    const version = String(i + 1);
    queue.push(...editable(before, version), metadata(before, version), ...result);
    await assert.rejects(
      saveMemo(options, latest, after.memo, (checksum: string) => sent.push(checksum)),
      TypeError,
    );
    assert.equal(sent.length, 1);
    const writes = calls.filter(({ init }) => init.method === 'PUT');
    assert.equal(writes.length, i + 1);
    assert.deepEqual(JSON.parse(String(writes[i].init.body)), after);

    queue.push(...editable(after, String(i + 2)));
    const current = await readEditableCard(options);
    assert.ok(matchesUpload(latest, current, sent[0]));
    assert.equal(calls.filter(({ init }) => init.method === 'PUT').length, writes.length);
    latest = current;
  }
  assert.equal(queue.length, 0);
});

test('送信内容と同文でも、別のカード、別の更新時刻、古い版は自分の保存とみなさない', async (t) => {
  const { queue } = mockDrive(t);
  queue.push(...editable(original, '9007199254740992'), ...editable(revised, '9007199254740993'));
  const before = await readEditableCard(options);
  const after = await readEditableCard(options);
  const expected = after.checksum;
  assert.ok(matchesUpload(before, after, expected));
  assert.equal(matchesUpload(before, null, expected), false);
  for (const change of [
    { fileId: 'other' },
    { postsId: 'other' },
    { url: 'https://drive.google.com/file/d/other/view' },
    { version: before.version },
    { version: '1' },
  ]) {
    assert.equal(matchesUpload(before, { ...after, ...change }, expected), false);
  }
  queue.push(...editable({ ...revised, updatedAt: '2099-02-01T00:00:00.000Z' }, after.version));
  const other = await readEditableCard(options);
  assert.equal(other.memo, after.memo);
  assert.equal(matchesUpload(before, other, expected), false);
});
