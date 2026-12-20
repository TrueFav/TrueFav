import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import {
  approveRemoteBatch,
  connectRemoteLinks,
  decideRemote,
  disconnectRemote,
  forgetRemote,
  inspectRemote,
  inviteRemote,
  pairRemote,
  refreshRemote,
  remoteOrigin,
  remoteState,
  UnsupportedPhixiv,
  UnsupportedSharingPeriod,
  type RemotePublisher,
} from '../src/lib/mcp-remote';
import { maxBytes, previewRemoteBytes } from '../src/lib/mcp-remote-index';
import { parseMcpRequest, type McpRequest } from '../src/lib/mcp-request';
import {
  commitMcpRequest,
  getMeta,
  listLibraryPosts,
  listPosts,
  mcpHistory,
  removePosts,
  saveBookmark,
  setMeta,
  updateAnnotations,
  updateTags,
} from '../src/lib/repository';

const server = 'https://mcp.remote.example';
const key = 'truefav-mcp-remote';
const code = 'a'.repeat(43);
const token = 'b'.repeat(43);
const invite = 'c'.repeat(43);
const scope = { tag: 'AI用-クラウド試験', files: false, memos: false, allowed: [] };

async function mockRemote(t: TestContext) {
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
    supported: [7, 30, 90],
    phixiv: undefined as unknown,
    rows: [] as McpRequest[],
    published: [] as string[],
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
    assert.equal(url.origin, server);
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
    if (mock.fail === action) return new Response('DO NOT EXPOSE SERVER TEXT', { status: 502 });
    if (action === 'capabilities') {
      assert.deepEqual(body, {});
      return Response.json({ shareDays: mock.supported, phixiv: mock.phixiv });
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
    if (action === 'publish') mock.published.push(String(init.body));
    if (action === 'invite') return Response.json({ code: invite });
    if (action === 'pending') {
      if (body.id) mock.checks.push(body.id);
      return Response.json({ rows: mock.rows.filter((row) => !body.id || row.requestId === body.id) });
    }
    if (action === 'remove') mock.rows = mock.rows.filter((row) => row.requestId !== body.id);
    return Response.json({ ok: true, cleared: true });
  });

  const links = await connectRemoteLinks(server + '/');
  assert.deepEqual(await connectRemoteLinks(server), links);
  mock.challenge = new URL(links.google).searchParams.get('challenge')!;
  assert.match(mock.challenge, /^[\w-]{43}$/);
  assert.equal(links.dropbox, server + '/connect/dropbox?challenge=' + mock.challenge);
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
    const localized = await connectRemoteLinks(server, lang);
    assert.equal(localized.google, links.google + '&lang=' + lang);
    assert.equal(localized.dropbox, links.dropbox + '&lang=' + lang);
  }
  assert.notEqual((await connectRemoteLinks('https://other.example')).google.split('=')[1], mock.challenge);
  return mock;
}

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
  assert.deepEqual(index.scope, settings);
  assert.equal(index.items.find((row: { id: string }) => row.id === card.id).url, url);
  assert.doesNotMatch(mock.published[0], /phixivUrl|phixiv\.net/);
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
  assert.doesNotMatch(box.textContent!, /AI接続コード|依頼を確認|DO NOT EXPOSE/);
  mock.fail = '';
  click('今すぐ更新');
  await wait('AI接続コードを発行');
  assert.match(box.textContent!, /依頼を確認/);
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
