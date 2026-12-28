import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import {
  approveRemoteBatch,
  changeRemoteSettings,
  setRemoteArtworkGrant,
  PendingRemoteRequests,
  StaleRemoteSettings,
  UnsupportedSettingsChange,
  UnsupportedCheckOnly,
  UnsupportedPhixivImages,
  connectRemoteLinks,
  decideRemote,
  disconnectRemote,
  forgetRemote,
  inspectRemote,
  inviteRemote,
  pairRemote,
  refreshRemote,
  receiveRemoteAuto,
  remoteAutoScope,
  matchesFailedAutoScope,
  AutoApplyUnavailable,
  startRemoteAutoApply,
  remoteOrigin,
  remoteState,
  UnsupportedPhixiv,
  UnsupportedSharingPeriod,
  type RemotePublisher,
} from '../src/lib/mcp-remote';
import { officialServer } from '../src/lib/mcp-publisher';
import { receiveSyncInput } from '../src/lib/sync-input';
import {
  maxBytes,
  previewRemoteBytes,
  verifyRemoteScope,
  type RemoteScope,
} from '../src/lib/mcp-remote-index';
import { memoBaseDigest } from '../src/lib/mcp-split';
import { allowsRemoteOperation } from '../src/lib/mcp-remote-permissions';
import { parseMcpRequest, parseRemoteRequest, type McpRequest } from '../src/lib/mcp-request';
import {
  commitMcpRequest,
  getMeta,
  listLibraryPosts,
  listPosts,
  mcpHistory,
  removePosts,
  saveBookmark,
  saveNote,
  setMeta,
  updateAnnotations,
  updateTags,
  undoMcpChanges,
} from '../src/lib/repository';

const server = 'https://mcp.remote.example';
const key = 'truefav-mcp-remote';
const code = 'a'.repeat(43);
const token = 'b'.repeat(43);
const invite = 'c'.repeat(43);
const scope = { tag: 'AI用-クラウド試験', files: false, memos: false, allowed: [] };

async function mockRemote(t: TestContext, origin = server) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const session = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (name: string) => session.get(name) ?? null,
      setItem: (name: string, value: string) => session.set(name, value),
      removeItem: (name: string) => session.delete(name),
    },
  });
  const mock = {
    fail: '',
    partErrors: [] as Error[],
    supported: [7, 30, 90],
    phixiv: undefined as unknown,
    phixivPerWork: true,
    settings: true,
    phixivImages: true,
    checkOnly: undefined as unknown,
    longChecklist: undefined as unknown,
    shareSource: undefined as unknown,
    rows: [] as McpRequest[],
    time: Date.now(),
    verified: [] as string[],
    versionVerified: {} as Record<string, string>,
    published: [] as string[],
    parts: [] as string[],
    calls: [] as string[],
    checks: [] as string[],
    challenge: '',
  };
  t.after(async () => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
    await setMeta(key, undefined);
  });
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, origin);
    assert.equal(url.search, '');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'POST');
    const headers = new Headers(init.headers);
    const action = url.pathname.replace(/^\/publisher\//, '');
    mock.calls.push(action);
    assert.equal(headers.get('Content-Type'), 'application/json');
    assert.equal(
      headers.get('Authorization'),
      ['pair', 'pair-extended', 'capabilities'].includes(action) ? null : 'Bearer ' + token,
    );
    const body = JSON.parse(String(init.body));
    if (action.startsWith('split-part/')) mock.parts.push(String(init.body));
    if (action.startsWith('split-part/') && mock.partErrors.length) throw mock.partErrors.shift();
    if (mock.fail === action) return new Response('DO NOT EXPOSE SERVER TEXT', { status: 502 });
    if (action === 'capabilities') {
      assert.deepEqual(body, {});
      return Response.json({
        shareDays: mock.supported,
        phixiv: mock.phixiv,
        phixivPerWork: mock.phixivPerWork,
        settings: mock.settings,
        checkOnly: mock.checkOnly,
        longChecklist: mock.longChecklist,
        shareSource: mock.shareSource,
        phixivImages: mock.phixivImages,
        split: 2,
      });
    }
    if (action === 'pair' || action === 'pair-extended') {
      assert.equal(body.code, code);
      assert.equal(createHash('sha256').update(body.verifier).digest('base64url'), mock.challenge);
      if (action === 'pair-extended') {
        assert.ok([30, 90].includes(body.shareDays));
        return Response.json({ token, shareDays: body.shareDays });
      }
      assert.equal(body.shareDays, undefined);
      return Response.json({ token });
    }
    if (action === 'settings') {
      assert.deepEqual(Object.keys(body), ['shareDays']);
      return Response.json({ ok: true, shareDays: body.shareDays });
    }
    if (action === 'split-start') {
      mock.published.push(String(init.body));
      return Response.json({ ok: true, upload: 'z'.repeat(43) });
    }
    if (action === 'publish') mock.published.push(String(init.body));
    if (action === 'invite') return Response.json({ code: invite });
    if (action === 'pending') {
      if (body.clock) return Response.json({ serverTime: mock.time });
      if (body.verify)
        return Response.json({
          rows: mock.rows,
          verified: mock.verified,
          versionVerified: mock.versionVerified,
          serverTime: mock.time,
        });
      if (body.id) mock.checks.push(body.id);
      return Response.json({ rows: mock.rows.filter((row) => !body.id || row.requestId === body.id) });
    }
    if (action === 'remove') mock.rows = mock.rows.filter((row) => row.requestId !== body.id);
    return Response.json({ ok: true, cleared: true });
  });

  const links = await connectRemoteLinks(origin + '/');
  assert.deepEqual(await connectRemoteLinks(origin), links);
  mock.challenge = new URL(links.google).searchParams.get('challenge')!;
  assert.match(mock.challenge, /^[\w-]{43}$/);
  assert.equal(links.dropbox, origin + '/connect/dropbox?challenge=' + mock.challenge);
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
    const localized = await connectRemoteLinks(origin, lang);
    assert.equal(localized.google, links.google + '&lang=' + lang);
    assert.equal(localized.dropbox, links.dropbox + '&lang=' + lang);
  }
  assert.notEqual((await connectRemoteLinks('https://other.example')).google.split('=')[1], mock.challenge);
  return mock;
}

const checkScope: RemoteScope = { ...scope, memos: true, allowed: ['check'] };

test('チェック限定の許可はクラウドでメモを共有するときだけ有効。置き換えは従来どおりチェックを含む', () => {
  verifyRemoteScope(checkScope);
  assert.equal(allowsRemoteOperation(['replace'], 'check'), true);
  assert.equal(allowsRemoteOperation(['check'], 'replace'), false);
  assert.throws(() => verifyRemoteScope({ ...checkScope, memos: false }));
  assert.throws(() => verifyRemoteScope({ ...checkScope, allowed: ['check', 'replace'] }));
  assert.throws(() => verifyRemoteScope({ ...checkScope, allowed: ['check', 'check'] }));
  for (const source of ['web', 'android', 'chrome', 'ios'] as const)
    verifyRemoteScope({ ...checkScope, source });
  for (const source of [null, '', 'extension', 'Android', 'web ', ['android'], {}])
    assert.throws(() => verifyRemoteScope({ ...checkScope, source } as RemoteScope));
});

test('未対応の接続先にチェック限定で接続・設定変更しない。独自サーバーには共有元を送らない', async (t) => {
  const mock = await mockRemote(t);
  await assert.rejects(pairRemote(server, code, { ...checkScope, memos: false }), /Invalid scope/);
  assert.equal(mock.calls.length, 0);
  await assert.rejects(pairRemote(server, code, checkScope), UnsupportedCheckOnly);
  assert.deepEqual(mock.calls, ['capabilities']);
  assert.equal(await remoteState(), undefined);
  mock.shareSource = true;
  await pairRemote(server, code, { ...scope, source: 'ios' });
  const old = (await remoteState())!;
  assert.equal(old.source, undefined);
  mock.checkOnly = 'true';
  await assert.rejects(changeRemoteSettings(old, checkScope, 7), UnsupportedCheckOnly);
  assert.deepEqual(await remoteState(), old);
  assert(!mock.calls.includes('settings'));
  mock.checkOnly = true;
  await changeRemoteSettings(old, { ...checkScope, source: 'android' }, 7);
  const state = (await remoteState())!;
  assert.equal(state.source, undefined);
  assert.deepEqual(state.automaticOps, ['check']);
  assert.deepEqual(JSON.parse(mock.published.at(-1)!).scope, checkScope);
});

test('公式の共有元は対応確認後に確定し、旧接続の更新では追加しない。設定確定と分割再送でも維持', async (t) => {
  const mock = await mockRemote(t, officialServer);
  await pairRemote(officialServer, code, { ...scope, source: 'ios' });
  assert.deepEqual(mock.calls, ['capabilities', 'pair', 'publish']);
  const old = (await remoteState())!;
  assert.equal(old.source, undefined);
  mock.shareSource = true;
  mock.checkOnly = true;
  mock.longChecklist = true;
  await refreshRemote(old.key);
  assert.equal(JSON.parse(mock.published.at(-1)!).scope.source, undefined);
  await changeRemoteSettings(old, checkScope, 7, { fullMemos: true, articles: false });
  const current = (await remoteState())!;
  assert.equal(current.source, 'web');
  assert.deepEqual(current.allowed, ['check']);
  assert.deepEqual(JSON.parse(mock.published.at(-1)!).scope, { ...checkScope, source: 'web' });
  const count = mock.published.length;
  await refreshRemote();
  assert.equal(mock.published.length, count);
  await refreshRemote(current.key);
  assert.equal(mock.published.length, count + 1);
  assert.equal(JSON.parse(mock.published.at(-1)!).scope.source, 'web');
  assert.equal(mock.calls.filter((call) => call === 'capabilities').length, 2);
});

test('分割のチェックには元の本文が必要。2,000文字ちょうどと抜粋を区別し、旧接続の通常更新には印を加えない', async (t) => {
  const mock = await mockRemote(t);
  mock.checkOnly = true;
  const plain = '- [ ] 判定\n'.padEnd(2000, '文');
  const values = [plain, plain + '続き', plain.slice(0, 1999) + '🐈'];
  const cards = await Promise.all(values.map((memo) => saveNote({ memo, tags: [scope.tag] })));
  t.after(() => removePosts(cards.map(({ id }) => id)));
  await pairRemote(server, code, checkScope, 7, { fullMemos: false, articles: false });
  const state = (await remoteState())!;
  assert.equal(state.longChecklist, undefined);
  assert(!mock.parts.join('').includes('completeMemo'));
  mock.longChecklist = true;
  const before = mock.calls.length;
  await refreshRemote();
  assert.equal(mock.calls.length, before);
  await refreshRemote(state.key);
  assert.equal((await remoteState())!.longChecklist, true);
  const details = JSON.parse(mock.parts.at(-1)!) as { id: string; memo: string; completeMemo?: true }[];
  const items = cards.map(({ id }) => details.find((d) => d.id === id)!);
  assert.deepEqual(
    items.map((d) => d.memo.length),
    [2000, 2000, 1999],
  );
  assert.deepEqual(
    items.map((d) => d.completeMemo),
    [true, undefined, undefined],
  );
  const after = mock.calls.length;
  await refreshRemote();
  assert.equal(mock.calls.length, after);
  for (const card of cards) {
    const requestId = crypto.randomUUID();
    mock.rows.push(
      parseRemoteRequest({
        op: 'replace',
        id: card.id,
        base: card.updatedAt,
        createdAt: new Date(++mock.time).toISOString(),
        requestId,
        lines: [1],
        checked: true,
      }),
    );
    mock.verified.push(requestId);
    mock.versionVerified[requestId] = await memoBaseDigest(requestId, card.memo!);
  }
  assert.equal(await receiveRemoteAuto(() => true), 1);
  const saved = await listPosts();
  const actual = cards.map(({ id }) => saved.find((post) => post.id === id)?.memo);
  assert.deepEqual(actual, [plain.replace('[ ]', '[x]'), values[1], values[2]]);
});

test('長文の行差分を保存時に版・権限・行番号と照合し、全体置換やPCの受信箱への混入は防ぐ', async (t) => {
  const mock = await mockRemote(t, officialServer);
  mock.longChecklist = true;
  const memo = '長'.repeat(92_000) + '\r\n- [ ] 📌 メモ  \r\n```\n- [ ] コード\n```\n';
  const card = await saveNote({ memo, tags: [scope.tag] });
  t.after(() => removePosts([card.id]));
  await pairRemote(officialServer, code, { ...checkScope, allowed: ['replace'] }, 7, {
    fullMemos: true,
    articles: false,
  });
  const state = (await remoteState())!;
  assert.equal(state.longChecklist, true);
  const original = card.memo!;
  const read = async () => (await listPosts()).find((p) => p.id === card.id)!.memo;
  const make = (lines: number[]) => ({
    requestId: crypto.randomUUID(),
    op: 'replace',
    id: card.id,
    base: card.updatedAt,
    createdAt: new Date(++mock.time).toISOString(),
    lines,
    checked: true,
  });
  const offer = async (data: object, version: string | null = original, verified = true) => {
    const row = parseRemoteRequest(data);
    mock.rows.push(row);
    if (verified) mock.verified.push(row.requestId);
    if (version !== null) mock.versionVerified[row.requestId] = await memoBaseDigest(row.requestId, version);
    return row;
  };
  assert.throws(() => parseMcpRequest(make([2])));
  for (const lines of [[], [2, 2], [0], [1.5], [100001], Array.from({ length: 101 }, (_, i) => i + 1)])
    assert.throws(() => parseRemoteRequest(make(lines)));
  assert.throws(() => parseRemoteRequest({ ...make([2]), memo: '置換' }));
  assert.throws(() => parseRemoteRequest({ ...make([2]), checked: 1 }));
  await offer(make([2, 4]));
  await offer(make([2]), '異なる版');
  await offer(make([2]), original, false);
  const legacy = await offer(make([2]), null);
  const { lines: _, checked: __, ...replacement } = make([2]);
  await offer({ ...replacement, memo: '置き換えてはいけない本文' });
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.equal(await decideRemote(state.key, legacy, true), 'conflict');
  assert.equal(await read(), original);
  const valid = await offer(make([2]));
  const consent = (await remoteAutoScope())!;
  assert.equal(
    await receiveRemoteAuto(() => true, {
      connection: consent.connection,
      authorized: async () => true,
      post: async (_token, id) => ({
        status: 200,
        body: JSON.stringify(
          id
            ? { ok: true }
            : {
                rows: [valid],
                verified: mock.verified,
                versionVerified: mock.versionVerified,
                serverTime: mock.time,
              },
        ),
      }),
    }),
    1,
  );
  assert.equal(await read(), original.replace('[ ]', '[x]'));
  assert.equal(await undoMcpChanges([valid.requestId]), 1);
  assert.equal(await read(), original);
});

test('チェック限定では本文や書式の変更、照合できない旧依頼を保存しない。反映後は取り消せる', async (t) => {
  const mock = await mockRemote(t, officialServer);
  mock.checkOnly = true;
  mock.shareSource = true;
  const memo = '- [ ] 荷造り\n- [x] 予約\n';
  const checked = '- [x] 荷造り\n- [ ] 予約\n';
  const card = await saveNote({ memo, tags: [scope.tag] });
  t.after(() => removePosts([card.id]));
  await pairRemote(officialServer, code, checkScope);
  const state = (await remoteState())!;
  assert.equal(state.source, 'web');
  assert.deepEqual(state.automaticOps, ['check']);
  await refreshRemote();
  assert.equal(mock.published.length, 1);
  const saved = async () => (await listPosts()).find((post) => post.id === card.id)!.memo;
  const start = mock.time;
  async function offer(
    text: string,
    options: { old?: boolean; noVersion?: boolean; unverified?: boolean; original?: string } = {},
  ) {
    const requestId = crypto.randomUUID();
    const row = parseMcpRequest({
      op: 'replace',
      id: card.id,
      base: card.updatedAt,
      requestId,
      createdAt: new Date(options.old ? start : ++mock.time).toISOString(),
      memo: text,
    });
    mock.rows.push(row);
    if (!options.unverified) mock.verified.push(requestId);
    if (!options.noVersion)
      mock.versionVerified[requestId] = await memoBaseDigest(requestId, options.original ?? memo);
    return row;
  }
  const text = await offer(checked.replace('予約', '変更'));
  await offer(checked.trimEnd());
  await offer(checked, { old: true });
  await offer(checked, { unverified: true });
  await offer(checked, { original: '別の本文' });
  const legacy = await offer(checked, { noVersion: true });
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.equal(await saved(), memo);
  assert.equal(await decideRemote(state.key, text, true), 'conflict');
  assert.equal(await decideRemote(state.key, legacy, true), 'conflict');
  assert.equal(await saved(), memo);
  const valid = await offer(checked);
  assert.equal(await receiveRemoteAuto(() => true), 1);
  assert.equal(await saved(), checked);
  assert.equal((await mcpHistory()).find((edit) => edit.requestId === valid.requestId)?.checklist, true);
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.equal(await undoMcpChanges([valid.requestId]), 1);
  assert.equal(await saved(), memo);
  assert.equal(await decideRemote(state.key, text, false), 'dismissed');
});

test('MCPクラウド共有は明示したHTTPS接続先とタブの検証値を使う。対象外の編集では再送しない', async (t) => {
  const mock = await mockRemote(t);
  for (const origin of [
    'http://mcp.example',
    'https://s@host',
    'https://mcp.example/path',
    'https://mcp.example?code=x',
    'https://mcp.example#hash',
    'javascript:foo',
    'https://one.example\\@mcp.example',
  ])
    assert.throws(() => remoteOrigin(origin));
  await assert.rejects(pairRemote('https://other-tab.example', code, scope));
  await assert.rejects(pairRemote(server, code, { ...scope, allowed: ['replace'] }));
  await refreshRemote();
  assert.deepEqual(mock.calls, []);
  const card = await saveBookmark({
    title: '旅行計画',
    url: 'https://trip.remote.example/',
    text: '共有する概要',
    memo: '個人的なメモ',
  });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  await pairRemote(server, code, scope);
  const state = await remoteState();
  assert.ok(state);
  assert.equal('token' in state, false);
  assert.deepEqual(mock.calls, ['pair', 'publish']);
  assert.equal(state.shareDays, 7);
  assert.equal(state.sharedCount, 1);
  assert.equal(state.sharedBytes, Buffer.byteLength(mock.published[0]));
  assert.equal(
    state.sharedBytes,
    await previewRemoteBytes(await listLibraryPosts(), scope, new AbortController().signal),
  );
  assert.equal(state.totalCount, (await listLibraryPosts()).length);
  assert.match(mock.published[0], /共有する概要/);
  assert.doesNotMatch(mock.published[0], /個人的なメモ|token|challenge|verifier/);
  await assert.rejects(pairRemote(server, code, scope));
  await assert.rejects(inviteRemote('wrong connection'));
  await Promise.all([refreshRemote(), refreshRemote()]);
  assert.equal(await inviteRemote(state.key), invite);
  assert.deepEqual(mock.calls, ['pair', 'publish', 'invite']);
  await updateTags([card.id], []);
  await Promise.all([refreshRemote(), refreshRemote()]);
  assert.equal(mock.published.length, 2);
  assert.deepEqual(JSON.parse(mock.published[1]).items, []);
  assert.equal((await remoteState())?.sharedCount, 0);
  await updateAnnotations(card.id, { text: '非共有になった後の編集' });
  await refreshRemote();
  assert.equal(mock.published.length, 2);
  await refreshRemote(state.key);
  assert.equal(mock.published.length, 3);
  assert.equal(await disconnectRemote(state.key), true);
  assert.equal(await remoteState(), undefined);
  await assert.rejects(pairRemote(server, code, scope));
});

test('自動反映は新しい検証済みの依頼だけ。旧設定の切り替え、取り消し、再送を確認', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['note', 'append', 'replace'] });
  // 自動反映をすべてオフにしていた旧接続を復元。
  const entry = (await getMeta<RemotePublisher>(key))!;
  delete entry.inbox.autoApply;
  delete entry.inbox.autoRevision;
  await setMeta(key, entry);
  const receive = () => receiveRemoteAuto(() => true);
  function add(data: object, verified = true) {
    const row = parseMcpRequest({
      requestId: crypto.randomUUID(),
      createdAt: new Date(++mock.time).toISOString(),
      ...data,
    });
    mock.rows.push(row);
    if (verified) mock.verified.push(row.requestId);
    return row.requestId;
  }
  const waiting = add({ op: 'note', memo: '設定前' });
  const calls = mock.calls.length;
  assert.equal(await receiveRemoteAuto(() => false), 0);
  assert.equal(mock.calls.length, calls);
  assert.equal(await receive(), 0);
  assert.deepEqual((await remoteState())?.automaticOps, ['note', 'append', 'check', 'replace']);
  const migrated = (await getMeta<RemotePublisher>(key))!.inbox;
  assert.deepEqual(migrated.autoApply, {
    note: mock.time,
    append: mock.time,
    check: mock.time,
    replace: mock.time,
  });
  const legacy = add({ op: 'note', memo: '検証なし' }, false);
  const initial = '- [ ] 未完了\n- [x] 完了';
  const first = add({ op: 'note', memo: initial, tags: [scope.tag] });
  assert.equal(await receiveRemoteAuto(() => false), 0);
  mock.fail = 'remove';
  assert.equal(await receive(), 1);
  mock.fail = '';
  assert.equal(await receive(), 0);
  assert.deepEqual(
    mock.rows.map((row) => row.requestId),
    [waiting, legacy],
  );
  const id = (await mcpHistory()).find((change) => change.requestId === first)!.id;
  const saved = async () => (await listPosts()).find((row) => row.id === id)!;
  const target = { id, base: (await saved()).updatedAt };
  const edit = add({ ...target, op: 'replace', memo: '- [x] 別の本文\n- [x] 完了' });
  const append = add({ ...target, op: 'append', memo: '未検証の追記' }, false);
  const changed = '- [x] 未完了\n- [ ] 完了';
  const check = add({ ...target, op: 'replace', memo: changed });
  mock.versionVerified[check] = await memoBaseDigest(check, initial);
  assert.equal(await receive(), 1);
  assert.equal((await saved()).memo, changed);
  const conflict = add({ ...target, op: 'append', memo: '古い版への追記' });
  assert.equal(await receive(), 0);
  assert.deepEqual(
    mock.rows.map((row) => row.requestId),
    [waiting, legacy, edit, append, conflict],
  );
  await undoMcpChanges([check]);
  assert.equal((await saved()).memo, initial);
  const last = add({ id, base: (await saved()).updatedAt, op: 'append', memo: '新しい追記' });
  assert.equal(await receive(), 1);
  assert.equal((await saved()).memo, initial + '\n\n新しい追記');
  await undoMcpChanges([last]);
  assert.equal((await saved()).memo, initial);
  assert.equal((await getMeta<RemotePublisher>(key))!.inbox.autoRevision, migrated.autoRevision);
});

test('全文置換は読取版と発行元の両方を確認する。旧接続の自動化前と保存後の変更を上書きしない', async (t) => {
  const mock = await mockRemote(t);
  const card = await saveNote({ memo: '元の本文', tags: [scope.tag] });
  const { id, updatedAt: base } = card;
  t.after(() => removePosts([id]));
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['replace'] });
  const entry = (await getMeta<RemotePublisher>(key))!;
  const start = mock.time;
  entry.inbox.autoApply = { check: start };
  await setMeta(key, entry);
  const send = (memo: string, source: boolean, version: boolean) => {
    const requestId = crypto.randomUUID();
    mock.rows.push({
      requestId,
      createdAt: new Date(++mock.time).toISOString(),
      op: 'replace',
      id,
      base,
      memo,
    });
    if (source) mock.verified.push(requestId);
    if (version)
      mock.versionVerified[requestId] = createHash('sha256')
        .update(JSON.stringify([requestId, card.memo]))
        .digest('hex');
    return requestId;
  };
  const read = async () => (await listPosts()).find((post) => post.id === id)!.memo;
  const old = send('移行前', true, true);
  const pull = () => receiveRemoteAuto(() => true);
  assert.equal(await pull(), 0);
  assert.deepEqual((await getMeta<RemotePublisher>(key))!.inbox.autoApply, {
    check: start,
    replace: mock.time,
  });
  const noVersion = send('旧クライアント', true, false);
  const noSource = send('発行元不明', false, true);
  const different = send('更新日時が一致する別の本文', true, true);
  mock.versionVerified[different] = createHash('sha256')
    .update(JSON.stringify([different, '別の原文']))
    .digest('hex');
  assert.equal(await pull(), 0);
  assert.equal(await read(), '元の本文');
  const applied = send('  新しい本文  \n', true, true);
  const stale = send('同じ版を元にした別の変更', true, true);
  assert.equal(await pull(), 1);
  assert.equal(await read(), '  新しい本文  \n');
  assert.equal(await pull(), 0);
  assert.deepEqual(
    mock.rows.map((row) => row.requestId),
    [old, noVersion, noSource, different, stale],
  );
  assert.equal(await undoMcpChanges([applied]), 1);
  assert.equal(await read(), '元の本文');
  assert.equal(await pull(), 0);
});

test('置き換えを許可していても、元の本文を照合できないチェックは手動確認まで保留する', async (t) => {
  const mock = await mockRemote(t);
  const memo = '- [ ] 予定';
  const card = await saveNote({ memo, tags: [scope.tag] });
  t.after(() => removePosts([card.id]));
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['replace'] });
  const request = parseMcpRequest({
    op: 'replace',
    id: card.id,
    requestId: crypto.randomUUID(),
    createdAt: new Date(++mock.time).toISOString(),
    base: card.updatedAt,
    memo: '- [x] 予定',
  });
  mock.rows.push(request);
  mock.verified.push(request.requestId);
  const read = async () => (await listPosts()).find((post) => post.id === card.id)?.memo;
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.equal(await read(), memo);
  const state = (await remoteState())!;
  assert.equal(await decideRemote(state.key, request, true), 'applied');
  assert.equal(await read(), '- [x] 予定');
});

test('クラウドのチェック反映は末尾改行を含む2件の原文を保ち、旧版で改行が消えた変更は保留する', async (t) => {
  const mock = await mockRemote(t);
  const before = ['- [ ] 地図\n- [ ] 宿\n- [ ] 切符\n- [ ] 交通  \n', '- [ ] 買い物'];
  const cards = await Promise.all(before.map((memo) => saveNote({ memo, tags: [scope.tag] })));
  t.after(() => removePosts(cards.map((card) => card.id)));
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['replace'] });

  function send(index: number, memo: string) {
    const { id, updatedAt } = cards[index];
    const requestId = crypto.randomUUID();
    mock.rows.push({
      op: 'replace',
      requestId,
      createdAt: new Date(++mock.time).toISOString(),
      id,
      base: updatedAt,
      memo,
    });
    mock.verified.push(requestId);
    return requestId;
  }
  const read = async () => {
    const posts = await listPosts();
    return cards.map(({ id }) => posts.find((post) => post.id === id)?.memo);
  };
  const checked = before.map((memo) => memo.replaceAll('[ ]', '[x]'));
  const old = send(0, checked[0].trimEnd());
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.deepEqual(await read(), before);
  const accepted = checked.map((memo, index) => send(index, memo));
  for (const [i, id] of accepted.entries()) mock.versionVerified[id] = await memoBaseDigest(id, before[i]);
  assert.equal(await receiveRemoteAuto(() => true), 2);
  assert.deepEqual(await read(), checked);
  assert.deepEqual(
    mock.rows.map((row) => row.requestId),
    [old],
  );
  assert.equal(await undoMcpChanges(accepted), 2);
  assert.deepEqual(await read(), before);
});

test('初回に選んだURL・タグだけを通常の同期で反映し、確認が必要なものだけ通知する', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['bookmark', 'tags', 'note'] });
  const state = (await remoteState())!;
  assert.deepEqual(state.automaticOps, ['note', 'bookmark', 'tags']);
  const page = new EventTarget();
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: Object.assign(page, { visibilityState: 'visible' }),
  });
  const alerts: number[] = [];
  const applied: number[] = [];
  const stop = startRemoteAutoApply(
    (n) => applied.push(n),
    () => false,
    (n) => alerts.push(n),
    () => true,
  );
  t.after(() => {
    stop();
    if (doc) Object.defineProperty(globalThis, 'document', doc);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  function add(fields: object, signed = true) {
    const row = parseMcpRequest({
      ...fields,
      createdAt: new Date(++mock.time).toISOString(),
      requestId: crypto.randomUUID(),
    });
    mock.rows.push(row);
    if (signed) mock.verified.push(row.requestId);
    return row.requestId;
  }
  const url = 'https://ai-changes.example.org/book';
  add({ op: 'note', memo: '手動確認のまま' }, false);
  add({ op: 'bookmark', url: url + '2' }, false);
  const bookmark = add({ op: 'bookmark', url, tags: [scope.tag] });
  await receiveSyncInput(() => true);
  assert.deepEqual(applied, [1]);
  assert.deepEqual(alerts, [2]);
  const id = (await mcpHistory()).find((change) => change.requestId === bookmark)!.id;
  t.after(() => removePosts([id]));
  const read = async () => (await listPosts()).find((post) => post.id === id)!;
  assert.equal((await read()).url, url);
  const base = (await read()).updatedAt;
  const tag = add({ op: 'tags', id, base, tags: ['旅行'] });
  await receiveSyncInput(() => true);
  assert.ok((await read()).tags.includes('旅行'));
  assert.deepEqual(alerts, [2]);
  add({ op: 'tags', id, base, tags: ['古い版'] });
  add({ op: 'bookmark', url });
  await receiveSyncInput(() => true);
  assert.deepEqual(alerts, [2, 4]);
  assert.deepEqual(applied, [1, 1]);
  assert.equal((await read()).tags.includes('古い版'), false);
  await undoMcpChanges([tag]);
  assert.equal((await read()).tags.includes('旅行'), false);
  stop();
  const calls = mock.calls.length;
  await receiveSyncInput(() => true);
  assert.equal(mock.calls.length, calls);
});

test('サーバーの時刻を確認できない場合は手動のまま。復旧時にも過去分は取り込まない', async (t) => {
  const mock = await mockRemote(t);
  mock.fail = 'pending';
  await assert.rejects(pairRemote(server, code, { ...scope, allowed: ['note'] }), AutoApplyUnavailable);
  const state = await remoteState();
  assert.ok(state && !state.automaticOps && !state.problem);
  mock.fail = '';
  const received = crypto.randomUUID();
  mock.verified.push(received);
  mock.rows.push({
    requestId: received,
    createdAt: new Date(++mock.time).toISOString(),
    op: 'note',
    memo: '開始前',
  });
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.deepEqual((await remoteState())?.automaticOps, ['note']);
  assert.equal(mock.rows.length, 1);
});

test('Androidの以前のチェック変更の許可は、移行後の全文置換には使わない', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['replace'] });
  const entry = (await getMeta<RemotePublisher>(key))!;
  entry.inbox.autoApply = { check: mock.time };
  await setMeta(key, { ...entry, origin: officialServer });
  const before = (await remoteAutoScope())!;
  const card = await saveNote({ memo: '元の本文', tags: [scope.tag] });
  t.after(() => removePosts([card.id]));
  const requestId = crypto.randomUUID();
  const row = {
    requestId,
    op: 'replace',
    id: card.id,
    base: card.updatedAt,
    memo: '変更後',
    createdAt: new Date(++mock.time).toISOString(),
  };
  const versionVerified = {
    [requestId]: createHash('sha256')
      .update(JSON.stringify([requestId, card.memo]))
      .digest('hex'),
  };
  const pull = (approval: string) =>
    receiveRemoteAuto(() => true, {
      connection: before.connection,
      authorized: async () => (await remoteAutoScope())?.scope === approval,
      post: async (_bearer, id) => ({
        status: 200,
        body: JSON.stringify(
          id ? { ok: true } : { rows: [row], verified: [requestId], versionVerified, serverTime: mock.time },
        ),
      }),
    });
  assert.equal(await pull(before.scope), 0);
  assert.deepEqual(await remoteAutoScope(), before);
  await setMeta(key, entry);
  await receiveRemoteAuto(() => true);
  await setMeta(key, { ...(await getMeta<RemotePublisher>(key))!, origin: officialServer });
  const after = (await remoteAutoScope())!;
  assert.equal(before.connection, after.connection);
  assert.notEqual(before.scope, after.scope);
  row.createdAt = new Date(++mock.time).toISOString();
  assert.equal(await pull(before.scope), 0);
  assert.equal(await pull(after.scope), 1);
  assert.equal((await listPosts()).find((post) => post.id === card.id)?.memo, '変更後');
});

test('Androidのバックグラウンドでもチェック限定の許可を守り、本文の変更は残す', async (t) => {
  const mock = await mockRemote(t, officialServer);
  mock.checkOnly = true;
  const memo = '- [ ] 入場券';
  const card = await saveNote({ memo, tags: [scope.tag] });
  t.after(() => removePosts([card.id]));
  await pairRemote(officialServer, code, checkScope);
  const consent = (await remoteAutoScope())!;
  const rows = ['- [x] 違う本文', '- [x] 入場券'].map((text) =>
    parseMcpRequest({
      op: 'replace',
      id: card.id,
      base: card.updatedAt,
      requestId: crypto.randomUUID(),
      createdAt: new Date(++mock.time).toISOString(),
      memo: text,
    }),
  );
  const verified = rows.map((row) => row.requestId);
  const versionVerified: Record<string, string> = {};
  for (const id of verified) versionVerified[id] = await memoBaseDigest(id, memo);
  const removed: string[] = [];
  let pending = 0;
  const count = await receiveRemoteAuto(() => true, {
    connection: consent.connection,
    authorized: async () => (await remoteAutoScope())?.scope === consent.scope,
    onReview: (ids) => {
      pending = ids.length;
    },
    post: async (_bearer, id) => {
      if (id) removed.push(id);
      return {
        status: 200,
        body: JSON.stringify(id ? { ok: true } : { rows, verified, versionVerified, serverTime: mock.time }),
      };
    },
  });
  assert.equal(count, 1);
  assert.equal((await listPosts()).find((post) => post.id === card.id)?.memo, '- [x] 入場券');
  assert.deepEqual(removed, [verified[1]]);
  assert.equal(pending, 1);
});

test('Androidのバックグラウンドでは公式接続、端末の同意、発行元を確認し、再配信でも一度だけ反映', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['note'] });
  assert.equal(await remoteAutoScope(), undefined);
  const entry = (await getMeta<RemotePublisher>(key))!;
  await setMeta(key, { ...entry, origin: officialServer });
  const { connection, scope: before } = (await remoteAutoScope())!;
  const row = parseMcpRequest({
    op: 'note',
    memo: '背景取り込み試験',
    requestId: crypto.randomUUID(),
    createdAt: new Date(++mock.time).toISOString(),
  });
  let allowed = false,
    revoke = false,
    removes = 0,
    reads = 0;
  let waiting: string[] | undefined;
  const background = {
    connection,
    authorized: async () => allowed && (await remoteAutoScope())?.scope === before,
    onReview: (ids: string[]) => {
      waiting = ids;
    },
    post: async (bearer: string, id?: string) => {
      assert.equal(bearer, token);
      if (id) {
        assert.equal(id, row.requestId);
        removes++;
        return { status: removes === 1 ? 503 : 200, body: JSON.stringify({ ok: true }) };
      }
      reads++;
      if (revoke) allowed = false;
      return {
        status: 200,
        body: JSON.stringify({ rows: [row], verified: [row.requestId], serverTime: mock.time }),
      };
    },
  };
  const pull = () => receiveRemoteAuto(() => true, background);
  assert.equal(await pull(), 0);
  allowed = true;
  assert.equal(await receiveRemoteAuto(() => true, { ...background, connection: 'different' }), 0);
  assert.equal(reads, 0);
  revoke = true;
  assert.equal(await pull(), 0);
  assert.equal(removes, 0);
  assert.equal(waiting, undefined);
  revoke = false;
  allowed = true;
  assert.equal(await pull(), 1);
  assert.equal(await pull(), 0);
  assert.deepEqual(waiting, []);
  assert.equal(removes, 2);
  const saved = (await mcpHistory()).filter((x) => x.requestId === row.requestId);
  assert.equal(saved.length, 1);
  t.after(() => removePosts([saved[0].id]));
  const savedEntry = (await getMeta<RemotePublisher>(key))!;
  await setMeta(key, { ...savedEntry, origin: server });
  await changeRemoteSettings((await remoteState())!, scope, 7);
  assert.equal(await remoteAutoScope(), undefined);
  await changeRemoteSettings((await remoteState())!, { ...scope, allowed: ['note'] }, 7);
  await setMeta(key, { ...(await getMeta<RemotePublisher>(key)), origin: officialServer });
  assert.notEqual((await remoteAutoScope())?.scope, before);
  assert.equal(await pull(), 0);
  assert.equal(reads, 3);
});

test('書き込みを許可した操作だけを自動化し、範囲の変更時に新しい開始時刻を使う', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['note'] });
  const current = (await remoteState())!;
  assert.deepEqual(current.automaticOps, ['note']);
  mock.time++;
  await changeRemoteSettings(current, { ...scope, memos: true, allowed: ['note', 'append'] }, 7);
  assert.deepEqual((await getMeta<RemotePublisher>(key))!.inbox.autoApply, {
    note: mock.time,
    append: mock.time,
  });
  await changeRemoteSettings((await remoteState())!, scope, 7);
  const calls = mock.calls.length;
  assert.equal((await remoteState())?.automaticOps, undefined);
  assert.equal(await receiveRemoteAuto(() => true), 0);
  assert.equal(mock.calls.length, calls);
});

test('クラウドで承認した依頼は再送されても適用は一度。内容の差し替え・自動反映・許可外を拒否', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['note'] });
  const { key: id } = (await remoteState())!;
  const offer = (data: object) =>
    parseMcpRequest({ requestId: crypto.randomUUID(), createdAt: new Date().toISOString(), ...data });
  const note = offer({ op: 'note', memo: 'リモート受信確認用メモ' });
  const url = offer({ op: 'bookmark', url: 'https://unapproved.remote.example/' });
  mock.rows = [note, url];
  const [shown] = await inspectRemote(id);
  assert.equal(await commitMcpRequest(id, note, 'auto', 'remote'), 'conflict');
  assert.equal(await commitMcpRequest(id, note, 'approve'), 'conflict');
  assert.equal(await decideRemote(id, url, true), 'conflict');
  assert.equal(await decideRemote(id, url, false), 'dismissed');
  mock.rows = [{ ...note, createdAt: '2026-07-01T00:00:00Z' }];
  assert.equal(await decideRemote(id, shown, true), 'conflict');
  assert.equal(
    (await listPosts()).some((row) => row.memo === 'リモート受信確認用メモ'),
    false,
  );
  mock.rows = [note];
  mock.fail = 'remove';
  await assert.rejects(decideRemote(id, shown, true));
  const cards = async () => (await listPosts()).filter((row) => row.memo === 'リモート受信確認用メモ');
  t.after(async () => {
    await removePosts((await cards()).map((row) => row.id));
  });
  assert.equal((await cards()).length, 1);
  mock.fail = '';
  assert.deepEqual(await inspectRemote(id), []);
  assert.deepEqual(mock.rows, []);
  mock.rows = [note];
  assert.equal(await decideRemote(id, shown, true), 'done');
  assert.equal((await cards()).length, 1);
  assert.equal((await mcpHistory()).filter((log) => log.requestId === shown.requestId).length, 1);
  assert.deepEqual(mock.checks, [
    url.requestId,
    url.requestId,
    note.requestId,
    note.requestId,
    note.requestId,
  ]);
});

test('クラウド一括承認は選択したIDを再照合し、置換・差し替え・重複・未選択を反映しない', async (t) => {
  const mock = await mockRemote(t);
  const card = await saveBookmark({
    title: '一括承認',
    url: 'https://batch.remote.example/',
    text: '',
    memo: '元',
  });
  const notes = async () => (await listPosts()).filter((post) => post.memo?.startsWith('一括共有試験用'));
  t.after(async () => removePosts([card.id, ...(await notes()).map((post) => post.id)]));
  await updateTags([card.id], [scope.tag]);
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['note', 'replace'] });
  const { key: id } = (await remoteState())!;
  const offer = (fields: object) =>
    parseMcpRequest({ requestId: crypto.randomUUID(), createdAt: new Date().toISOString(), ...fields });
  const current = async () => (await listPosts()).find((post) => post.id === card.id)!;
  const replace = offer({ op: 'replace', id: card.id, base: (await current()).updatedAt, memo: '置換' });
  const note = (memo: string) => offer({ op: 'note', memo: '一括共有試験用' + memo });
  const first = note('1'),
    second = note('2'),
    third = note('3'),
    other = note('4');
  mock.rows = [replace, first, second, third, other];
  const shown = (await inspectRemote(id)).slice(0, 4);
  const altered = { ...second, memo: '一括共有試験用差し替え' };
  mock.rows = [other, altered, first, third, replace];
  const result = await approveRemoteBatch(id, [...shown, first]);
  assert.deepEqual(result, { applied: 2, skipped: 3, interrupted: false });
  assert.deepEqual(mock.checks, [first.requestId, second.requestId, third.requestId]);
  assert.deepEqual(mock.rows, [other, altered, replace]);
  assert.equal((await current()).memo, '元');
  assert.deepEqual((await notes()).map((post) => post.memo).sort(), ['一括共有試験用1', '一括共有試験用3']);
  await disconnectRemote(id);
  assert.deepEqual(await approveRemoteBatch(id, [other]), { applied: 0, skipped: 0, interrupted: true });
});

test('クラウド一括承認の途中で削除に失敗しても、反映済みの件数を返し再試行で二重登録しない', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['note'] });
  const { key: id } = (await remoteState())!;
  const notes = async () => (await listPosts()).filter((post) => post.memo?.startsWith('一括中断試験用'));
  t.after(async () => removePosts((await notes()).map((post) => post.id)));
  const rows = ['一括中断試験用1', '一括中断試験用2'].map((memo) =>
    parseMcpRequest({
      op: 'note',
      requestId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      memo,
    }),
  );
  mock.rows = rows;
  const interrupted = { applied: 0, skipped: 0, interrupted: true };
  assert.deepEqual(await approveRemoteBatch(id, Array(21).fill(rows[0])), interrupted);
  mock.fail = 'pending';
  assert.deepEqual(await approveRemoteBatch(id, rows), interrupted);
  assert.equal((await notes()).length, 0);
  mock.fail = 'remove';
  assert.deepEqual(await approveRemoteBatch(id, rows), { ...interrupted, applied: 1 });
  assert.equal((await notes()).length, 1);
  assert.deepEqual(mock.checks, [rows[0].requestId]);
  mock.fail = '';
  assert.deepEqual(await inspectRemote(id), [rows[1]]);
  const results = await Promise.all([approveRemoteBatch(id, rows), approveRemoteBatch(id, rows)]);
  assert.deepEqual(results, [
    { applied: 1, skipped: 1, interrupted: false },
    { applied: 0, skipped: 2, interrupted: false },
  ]);
  assert.deepEqual(await inspectRemote(id), []);
  assert.equal((await notes()).length, 2);
});

test('プレビューはUTF-8の抜粋で4 MiB超を判定し、メモを除くと対象容量が減る', async (t) => {
  const card = await saveBookmark({
    title: '日本語の容量試験',
    url: 'https://preview.remote.example/',
    text: '短い紹介',
    memo: '日'.repeat(4000),
  });
  t.after(() => removePosts([card.id]));
  const posts = Array.from({ length: 720 }, () => ({ ...card, tags: [scope.tag] }));
  const signal = new AbortController().signal;
  const withMemo = await previewRemoteBytes(posts, { ...scope, memos: true }, signal);
  const withoutMemo = await previewRemoteBytes(posts, scope, signal);
  assert.ok(withMemo && withMemo > maxBytes);
  assert.ok(withoutMemo && withoutMemo < maxBytes);
});

test('延長非対応のサーバーにコード・検証値・カードを送らず、自動で7日間に切り替えない', async (t) => {
  const mock = await mockRemote(t);
  mock.supported = [7];
  await assert.rejects(pairRemote(server, code, scope, 90), UnsupportedSharingPeriod);
  mock.fail = 'capabilities';
  await assert.rejects(pairRemote(server, code, scope, 30), UnsupportedSharingPeriod);
  assert.deepEqual(mock.calls, ['capabilities', 'capabilities']);
  assert.equal(await remoteState(), undefined);
  await pairRemote(server, code, scope, 7);
  assert.deepEqual(mock.calls.slice(-2), ['pair', 'publish']);
  assert.ok(!Object.hasOwn(JSON.parse(mock.published[0]).scope, 'phixiv'));
});

test('phixivは対応確認後にのみ接続し、再送でも許可を保つ。リンク自体は保存しない', async (t) => {
  const mock = await mockRemote(t);
  const settings = { ...scope, phixiv: true as const };
  await assert.rejects(pairRemote(server, code, { ...scope, phixiv: 'true' as unknown as true }));
  assert.deepEqual(mock.calls, []);
  for (const response of [undefined, false, 'true']) {
    mock.phixiv = response;
    await assert.rejects(pairRemote(server, code, settings), UnsupportedPhixiv);
    assert.equal(await remoteState(), undefined);
  }
  assert.deepEqual(mock.calls, ['capabilities', 'capabilities', 'capabilities']);
  mock.phixiv = true;
  const url = 'https://www.pixiv.net/artworks/195007007';
  const card = await saveBookmark({ title: '共有対象', url, text: '', tags: [scope.tag] }, 'new');
  t.after(() => removePosts([card.id]));
  await pairRemote(server, code, settings);
  const state = (await remoteState())!;
  assert.equal(state.phixiv, true);
  await refreshRemote(state.key);
  assert.deepEqual(mock.calls.slice(-4), ['capabilities', 'pair', 'publish', 'publish']);
  assert.equal(mock.published[0], mock.published[1]);
  const index = JSON.parse(mock.published[0]);
  assert.deepEqual(index.scope, scope);
  assert.equal(index.items.find((row: { id: string }) => row.id === card.id).url, url);
  assert.doesNotMatch(mock.published[0], /phixivUrl|phixiv\.net/);
  mock.phixivPerWork = false;
  await assert.rejects(setRemoteArtworkGrant(state, card, true), UnsupportedPhixiv);
  mock.phixivPerWork = true;
  await setRemoteArtworkGrant(state, card, true);
  const approved = (await remoteState())!;
  assert.deepEqual(approved.artworkGrants, ['195007007']);
  assert.equal(JSON.parse(mock.published.at(-1)!).items[0].phixivAllowed, true);
  assert.doesNotMatch(mock.published.at(-1)!, /artworkGrants|phixivUrl/);
  await assert.rejects(setRemoteArtworkGrant(state, card, false), StaleRemoteSettings);
  await refreshRemote(state.key);
  assert.equal(JSON.parse(mock.published.at(-1)!).items[0].phixivAllowed, true);
  mock.fail = 'publish';
  await assert.rejects(setRemoteArtworkGrant(approved, card, false));
  assert.ok((await remoteState())!.problem);
  assert.deepEqual((await remoteState())!.artworkGrants, []);
  assert.equal(mock.calls.at(-1), 'suspend');
  mock.fail = '';
  await refreshRemote(state.key);
  assert.equal(mock.published.at(-1), mock.published[0]);
});

test('同じ共有範囲の作品を分割保存しても許可が混ざらず、画像設定変更時には再許可が必要', async (t) => {
  const mock = await mockRemote(t);
  mock.phixiv = true;
  const settings = { ...scope, phixiv: true as const, phixivImages: true as const, memos: true };
  const path = (id: string) => 'img-master/img/2026/03/04/12/56/00/' + id + '_p0_master1200.jpg';
  const cards = await Promise.all(
    ['33001', '33002'].map((id) =>
      saveBookmark(
        {
          title: '作品' + id,
          url: 'https://www.pixiv.net/artworks/' + id,
          tags: [scope.tag],
          text: '説明' + id,
          memo: '非公開' + id + 'あ'.repeat(270),
          pixiv: { previewUrl: 'https://i.pximg.net/' + path(id) },
        },
        'new',
      ),
    ),
  );
  t.after(() => removePosts(cards.map((c) => c.id)));
  const split = { articles: false, fullMemos: true };
  await pairRemote(server, code, settings, 7, split);
  const initial = (await remoteState())!;
  assert.doesNotMatch(mock.published.at(-1)!, /非公開|説明|phixiv|img-master/);
  await setRemoteArtworkGrant(initial, cards[0], true);
  const published = mock.published.at(-1)!;
  assert.doesNotMatch(published, /artworkGrants|非公開33002|説明33002|33002_p0/);
  const index = JSON.parse(published);
  const selected = index.items.find((i: { id: string }) => i.id === cards[0].id);
  assert.equal(selected.phixivAllowed, true);
  assert.equal(selected.phixivImagePath, path('33001'));
  assert.equal(index.parts.length, 1);
  await changeRemoteSettings((await remoteState())!, settings, 30, split);
  assert.deepEqual((await remoteState())!.artworkGrants, ['33001']);
  await changeRemoteSettings((await remoteState())!, { ...settings, phixivImages: undefined }, 30, split);
  assert.equal((await remoteState())!.artworkGrants, undefined);
  assert.doesNotMatch(mock.published.at(-1)!, /非公開|説明|phixiv|img-master/);
});

for (const days of [30, 90] as const)
  test('検索期限を明示した接続のみ延長する ' + days, async (t) => {
    const mock = await mockRemote(t);
    await pairRemote(server, code, scope, days);
    assert.deepEqual(mock.calls, ['capabilities', 'pair-extended', 'publish']);
    assert.equal(JSON.parse(mock.published[0]).scope.shareDays, undefined);
    const entry = (await getMeta<RemotePublisher>(key))!;
    assert.equal(entry.state.shareDays, days);
    entry.state.updatedAt -= (days - 2) * 86400000;
    await setMeta(key, entry);
    await refreshRemote();
    assert.equal(mock.published.length, 1);
    await inspectRemote(entry.inbox.key);
    entry.state.updatedAt -= 2 * 86400000;
    await setMeta(key, entry);
    await assert.rejects(inspectRemote(entry.inbox.key));
    await refreshRemote();
    assert.equal(mock.published.length, 2);
  });

test('旧版の共有データは送信せずに統計を補い、失敗時に前回の実績を保持する', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, scope);
  const entry = (await getMeta<RemotePublisher>(key))!;
  delete entry.state.shareDays;
  delete entry.state.sharedCount;
  delete entry.state.totalCount;
  delete entry.state.sharedBytes;
  await setMeta(key, entry);
  await refreshRemote();
  const before = (await remoteState())!;
  assert.equal(before.sharedBytes, Buffer.byteLength(mock.published[0]));
  assert.equal(mock.published.length, 1);
  mock.fail = 'publish';
  await assert.rejects(refreshRemote(before.key));
  const after = (await remoteState())!;
  assert.equal(after.sharedBytes, before.sharedBytes);
  assert.ok(after.problem);
  assert.equal(after.problemReason, 502);
  assert.equal(after.suspensionConfirmed, true);
  assert.doesNotMatch(JSON.stringify(await getMeta(key)), /DO NOT EXPOSE/);
  mock.fail = '';
  await refreshRemote(before.key);
  const restored = (await remoteState())!;
  assert.equal(restored.problem, false);
  assert.equal(restored.problemReason, undefined);
  assert.equal(restored.suspensionConfirmed, undefined);
});

test('分割共有は通信が途切れた部分だけを一度再送し、時間切れや応答エラーは再送しない', async (t) => {
  const mock = await mockRemote(t);
  const note = await saveNote({ memo: '分割する架空のメモ'.repeat(60), tags: [scope.tag] });
  t.after(async () => {
    await removePosts([note.id]);
  });
  const transport = (code: string) => Object.assign(new Error('PRIVATE ERROR'), { code });
  await pairRemote(server, code, { ...scope, memos: true }, 7, { articles: false, fullMemos: true });
  const { key: id } = (await remoteState())!;
  const part = mock.calls.find((action) => action.startsWith('split-part/'));
  assert.ok(part);
  for (const error of [new TypeError('network'), transport('MCP_NETWORK')]) {
    mock.calls.length = 0;
    mock.partErrors.push(error);
    await refreshRemote(id);
    assert.deepEqual(mock.calls.slice(0, 3), ['split-start', part, part]);
    assert.equal(mock.calls.at(-1), 'split-finish');
  }
  for (const [errors, reason] of [
    [[transport('MCP_NETWORK'), transport('MCP_NETWORK')], 'network'],
    [[transport('MCP_CONNECT_TIMEOUT')], 'connect-timeout'],
    [[transport('MCP_TIMEOUT')], 'timeout'],
    [[new DOMException('PRIVATE ERROR', 'TimeoutError')], 'timeout'],
    [[new Error('MCP connection failed')], 'network'],
    [[new Error('Invalid MCP response')], 'response'],
  ] as const) {
    mock.calls.length = 0;
    mock.partErrors.push(...errors);
    await assert.rejects(refreshRemote(id));
    assert.deepEqual(mock.calls, ['split-start', ...errors.map(() => part), 'suspend']);
    assert.equal((await remoteState())?.problemReason, reason);
    assert.doesNotMatch(JSON.stringify(await getMeta(key)), /PRIVATE ERROR/);
  }
  mock.calls.length = 0;
  mock.fail = part;
  await assert.rejects(refreshRemote(id));
  assert.deepEqual(mock.calls, ['split-start', part, 'suspend']);
  assert.equal((await remoteState())?.problemReason, 502);
});

test('有効期限切れ・更新失敗・解除失敗後はコードを発行せず、解除中は再送しない', async (t) => {
  const mock = await mockRemote(t);
  mock.fail = 'publish';
  await assert.rejects(pairRemote(server, code, scope), /MCP connection failed/);
  const state = (await remoteState())!;
  assert.ok(state.unverified && state.problem);
  await assert.rejects(inviteRemote(state.key));
  mock.fail = '';
  await refreshRemote(state.key);
  const record = (await getMeta<RemotePublisher>(key))!;
  record.state.updatedAt -= 8 * 86400000;
  await setMeta(key, record);
  await assert.rejects(inviteRemote(state.key));
  await assert.rejects(inspectRemote(state.key));
  await refreshRemote();
  assert.equal(mock.published.length, 2);
  mock.fail = 'publish';
  await assert.rejects(refreshRemote(state.key));
  assert.equal(mock.calls.at(-1), 'suspend');
  await assert.rejects(inviteRemote(state.key));
  await assert.rejects(forgetRemote(state.key));
  mock.fail = 'disconnect';
  await assert.rejects(disconnectRemote(state.key));
  assert.ok((await remoteState())?.paused);
  const calls = mock.calls.length;
  await refreshRemote();
  await assert.rejects(inviteRemote(state.key));
  await assert.rejects(inspectRemote(state.key));
  assert.equal(mock.calls.length, calls);
  mock.fail = '';
  assert.equal(await disconnectRemote(state.key), true);
  assert.equal(await remoteState(), undefined);
});

test('明示した全件共有のみ新規・タグなしのカードを含め、承認も同じ範囲に限る', async (t) => {
  const mock = await mockRemote(t);
  await assert.rejects(pairRemote(server, code, { ...scope, tag: '' }));
  await assert.rejects(pairRemote(server, code, { ...scope, all: true }));
  assert.deepEqual(mock.calls, []);
  const ids: string[] = [];
  t.after(() => removePosts(ids));
  const card = await saveBookmark({ title: 'タグなし', url: 'https://scope.example/a', text: '' });
  ids.push(card.id);
  await pairRemote(server, code, { ...scope, tag: '', all: true, allowed: ['tags'] });
  const state = (await remoteState())!;
  assert.equal(state.all, true);
  assert.equal(JSON.parse(mock.published[0]).scope.all, true);
  const next = await saveBookmark({
    title: '今後の保存',
    url: 'https://scope.example/b',
    text: '',
    tags: ['別'],
  });
  const file = await saveBookmark({
    title: '非共有の資料',
    url: 'https://drive.google.com/drive/folders/id',
    text: '',
  });
  ids.push(next.id, file.id);
  await refreshRemote();
  const published = mock.published.at(-1)!;
  assert.match(published, /タグなし/);
  assert.match(published, /今後の保存/);
  assert.doesNotMatch(published, /非共有の資料/);
  const rows = [card, file].map((post) =>
    parseMcpRequest({
      op: 'tags',
      requestId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      id: post.id,
      base: post.updatedAt,
      tags: ['確認済み'],
    }),
  );
  mock.rows = rows;
  assert.deepEqual(await approveRemoteBatch(state.key, rows), { applied: 1, skipped: 1, interrupted: false });
  const stored = await listPosts();
  assert.ok(stored.find((row) => row.id === card.id)?.tags.includes('確認済み'));
  assert.ok(!stored.find((row) => row.id === file.id)?.tags.includes('確認済み'));
  assert.equal(await disconnectRemote(state.key), true);
});

test('対象の版が変わったときと長いメモの抜粋だけを渡したときは全文置換を拒否する', async (t) => {
  const mock = await mockRemote(t);
  const card = await saveBookmark({
    title: '置換テスト',
    url: 'https://replace.remote.example/',
    text: '',
    memo: '長'.repeat(2001),
  });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  await pairRemote(server, code, { ...scope, memos: true, allowed: ['replace'] });
  const state = (await remoteState())!;
  const current = async () => (await listPosts()).find((row) => row.id === card.id)!;
  const make = async () =>
    parseMcpRequest({
      createdAt: new Date().toISOString(),
      requestId: crypto.randomUUID(),
      op: 'replace',
      id: card.id,
      base: (await current()).updatedAt,
      memo: '新しいメモ',
    });
  const long = await make();
  mock.rows = [long];
  assert.equal(await decideRemote(state.key, long, true), 'conflict');
  await updateAnnotations(card.id, { memo: '修正中' });
  const stale = await make();
  await updateAnnotations(card.id, { memo: '修正済み' });
  mock.rows = [stale];
  assert.equal(await decideRemote(state.key, stale, true), 'conflict');
  assert.equal((await current()).memo, '修正済み');
  const valid = await make();
  mock.rows = [valid];
  assert.equal(await decideRemote(state.key, valid, true), 'applied');
  assert.equal((await current()).memo, '新しいメモ');
});

test('共有先エラー中はコードを発行せず、解除を確認できなければ設定を残して停止する', async (t) => {
  const { Window } = await import('happy-dom');
  const { currentLanguage, setLanguage } = await import('../src/lib/i18n');
  const mock = await mockRemote(t);
  const window = new Window();
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    location: window.location,
    navigator: { locks: { request: <T>(_name: string, task: () => Promise<T>) => task() } },
    BroadcastChannel: undefined,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const { remoteControls } = await import('../src/ui/mcp-remote-panel');
  const language = currentLanguage();
  setLanguage('ja');
  t.after(() => {
    setLanguage(language);
    return window.happyDOM.close();
  });
  mock.fail = 'publish';
  await assert.rejects(pairRemote(server, code, { ...scope, allowed: ['note'] }));
  remoteControls(document.body, true);
  const box = document.querySelector<HTMLDetailsElement>('.mcp-remote')!;
  const wait = async (text: string) => {
    for (let i = 0; i < 150; i++) {
      if (box.textContent?.includes(text) && !box.querySelector('[aria-busy]')) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(box.textContent!);
  };
  const click = (title: string) =>
    Array.from(box.querySelectorAll('button'))
      .find((node) => node.textContent === title)!
      .click();
  box.open = true;
  box.dispatchEvent(new window.Event('toggle') as unknown as Event);
  await wait('今すぐ更新');
  assert.doesNotMatch(box.textContent!, /AI接続コード|変更を確認|DO NOT EXPOSE/);
  mock.fail = '';
  click('今すぐ更新');
  await wait('AI接続コードを発行');
  assert.match(box.textContent!, /変更を確認/);
  const guide = box.querySelector('.mcp-invite-guide')!;
  assert.match(guide.textContent!, /初回接続.*カスタム MCP サーバーを追加/);
  assert.match(guide.textContent!, /再接続.*アカウント.*「再接続」/);
  const plugins = guide.querySelector('a')!;
  assert.equal(plugins.href, 'https://chatgpt.com/plugins');
  assert.equal(plugins.target, '_blank');
  assert.match(plugins.rel, /noreferrer/);
  const claude = box.querySelector<HTMLAnchorElement>('a[href="https://claude.ai/customize/connectors"]')!;
  assert.equal(claude.target, '_blank');
  assert.match(claude.rel, /noopener noreferrer/);
  assert.match(
    claude.closest('details')!.textContent!,
    /初回接続.*OAuth.*自動登録（DCR）.*再接続.*新しいAI接続コード/,
  );
  assert.ok(!mock.calls.includes('invite'));
  const destination = box.querySelector('#remote-invite-destination')!;
  assert.match(
    destination.textContent!,
    /AIに共有を許可しますか？.*TrueFavで発行したAI接続コード.*接続を許可/,
  );
  assert.match(destination.textContent!, /チャットには貼らない/);
  assert.match(destination.textContent!, /chatgpt\.com.*claude\.ai.*ポート番号/);
  click('AI接続コードを発行');
  await wait('コードをコピー');
  const issued = box.querySelector<HTMLInputElement>('#remote-invite')!;
  assert.equal(issued.value, invite);
  assert.ok(issued.readOnly);
  assert.equal(issued.getAttribute('aria-describedby'), destination.id);
  assert.ok(box.contains(destination) && box.contains(guide));
  assert.ok(!box.textContent?.includes(invite));
  assert.equal(plugins.href, 'https://chatgpt.com/plugins');
  click('コードをコピー');
  await wait('手動でコピー');
  assert.equal(issued.selectionStart, 0);
  assert.equal(issued.selectionEnd, invite.length);
  const writeText = t.mock.fn(async (_value: string) => {});
  Object.assign(navigator, { clipboard: { writeText } });
  click('コードをコピー');
  await wait('コピーしました');
  assert.deepEqual(
    writeText.mock.calls.map((call) => call.arguments),
    [[invite]],
  );
  assert.equal(mock.calls.filter((name) => name === 'invite').length, 1);
  mock.fail = 'disconnect';
  Object.assign(window, { confirm: () => true });
  click('接続を解除');
  await wait('この端末からの更新を停止しました');
  assert.doesNotMatch(box.textContent!, /AI接続コード|依頼を確認|DO NOT EXPOSE/);
  assert.ok((await remoteState())?.paused);
});

test('共有変更は同じ接続で分割とタグの設定を更新し、別画面からの古い選択は受け付けない', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, scope);
  const initial = (await remoteState())!;
  const next = { ...scope, phixiv: true, phixivImages: true, files: true } as const;
  const details = { articles: true, fullMemos: false };
  mock.phixiv = true;
  mock.settings = false;
  await assert.rejects(changeRemoteSettings(initial, next, 30, details), UnsupportedSettingsChange);
  mock.settings = true;
  mock.phixivImages = false;
  await assert.rejects(changeRemoteSettings(initial, next, 30, details), UnsupportedPhixivImages);
  assert.deepEqual(await remoteState(), initial);
  assert(!mock.calls.includes('settings'));
  mock.phixivImages = true;
  await changeRemoteSettings(initial, next, 30, details);
  const updated = (await remoteState())!;
  assert.equal(initial.key, updated.key);
  assert.equal(updated.shareDays, 30);
  assert.ok(updated.settingsRevision);
  assert.deepEqual(updated.split, details);
  assert.equal(updated.phixivImages, true);
  assert.equal(JSON.parse(mock.published.at(-1)!).scope.phixivImages, undefined);
  await assert.rejects(changeRemoteSettings(initial, scope, 7), StaleRemoteSettings);
  await changeRemoteSettings(updated, scope, 7);
  const restored = (await remoteState())!;
  assert.equal(restored.split, undefined);
  assert.equal(restored.phixivImages, undefined);
  assert.equal(restored.phixiv, undefined);
  assert.equal(JSON.parse(mock.published.at(-1)!).version, 1);
  assert.equal(await inviteRemote(restored.key), invite);
  assert.equal(mock.calls.filter((v) => v === 'pair').length, 1);
  assert(!mock.calls.includes('disconnect'));
});

test('未処理の依頼は消さない。共有変更の途中で通信に失敗したら新しい設定だけでやり直す', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['note'] });
  const initial = (await remoteState())!;
  mock.rows = [
    parseMcpRequest({
      requestId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      op: 'note',
      memo: '確認用',
    }),
  ];
  await assert.rejects(changeRemoteSettings(initial, scope, 7), PendingRemoteRequests);
  assert.deepEqual(await remoteState(), initial);
  assert(!mock.calls.includes('settings'));
  mock.rows = [];
  mock.fail = 'publish';
  const revised = { ...scope, tag: '変更後' };
  await assert.rejects(changeRemoteSettings(initial, revised, 90));
  assert.equal(mock.calls.at(-1), 'suspend');
  const failed = (await remoteState())!;
  assert.ok(failed.problem && failed.unverified);
  assert.equal(failed.tag, revised.tag);
  await assert.rejects(inviteRemote(initial.key));
  mock.fail = '';
  await refreshRemote(initial.key);
  assert.deepEqual(mock.calls.slice(-2), ['settings', 'publish']);
  const ok = (await remoteState())!;
  assert.ok(!ok.problem && !ok.unverified);
  assert.equal(ok.shareDays, 90);
  assert.deepEqual(ok.allowed, []);
  assert.equal(JSON.parse(mock.published.at(-1)!).scope.tag, revised.tag);
});

test('Androidの共有更新失敗中は既存の端末許可だけを照合でき、復旧まで受信しない', async (t) => {
  const mock = await mockRemote(t);
  await pairRemote(server, code, { ...scope, allowed: ['note', 'tags'] });
  const entry = (await getMeta<RemotePublisher>(key))!;
  await setMeta(key, { ...entry, origin: officialServer });
  const before = (await remoteAutoScope())!;

  await setMeta(key, entry);
  mock.fail = 'publish';
  await assert.rejects(refreshRemote(entry.inbox.key));
  const failed = (await getMeta<RemotePublisher>(key))!;
  assert.ok(failed.state.problem && failed.state.suspensionConfirmed);
  const official = { ...failed, origin: officialServer };
  await setMeta(key, official);
  assert.equal(await matchesFailedAutoScope(before.scope), true);
  assert.equal(await matchesFailedAutoScope(''), false);
  assert.equal(await matchesFailedAutoScope('different'), false);
  assert.equal(await remoteAutoScope(), undefined);
  const received = await receiveRemoteAuto(() => true, {
    connection: before.connection,
    authorized: async () => true,
    post: async () => assert.fail('更新失敗中に受信してはいけない'),
  });
  assert.equal(received, 0);

  const { state, inbox } = official;
  for (const change of [
    { origin: server },
    { settingChange: true },
    { state: { ...state, paused: true } },
    { state: { ...state, unverified: true } },
    { state: { ...state, updatedAt: 0 } },
    { state: { ...state, problemReason: 401 } },
    { state: { ...state, problemReason: 403 } },
    { state: { ...state, settingsRevision: crypto.randomUUID() } },
    { inbox: { ...inbox, key: crypto.randomUUID() } },
    { inbox: { ...inbox, allowed: [] } },
    { inbox: { ...inbox, allowed: ['note'] } },
    { inbox: { ...inbox, allowed: ['note', 'tags', 'append'] } },
    { inbox: { ...inbox, autoRevision: crypto.randomUUID() } },
  ]) {
    await setMeta(key, { ...official, ...change });
    assert.equal(await matchesFailedAutoScope(before.scope), false);
  }

  mock.fail = '';
  await setMeta(key, failed);
  await refreshRemote(entry.inbox.key);
  await setMeta(key, { ...(await getMeta<RemotePublisher>(key))!, origin: officialServer });
  assert.deepEqual(await remoteAutoScope(), before);
});
