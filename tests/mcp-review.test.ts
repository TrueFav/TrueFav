import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { approveRemoteBatch, decideRemote } from '../src/lib/mcp-remote';
import { parseMcpRequest } from '../src/lib/mcp-request';
import { createNote } from '../src/lib/note';
import {
  commitMcpRequest,
  getMeta,
  listPosts,
  mcpHistory,
  removePosts,
  setMeta,
} from '../src/lib/repository';
import type { Bookmark } from '../src/lib/types';
import { reviewSharing } from '../src/ui/mcp-review-sharing';

const scope = { tag: 'AI用テスト', memos: true, files: false };
const stamp = '2026-12-18T00:00:00Z';
const request = () => ({ requestId: crypto.randomUUID(), createdAt: stamp });
const note = () => parseMcpRequest({ ...request(), op: 'note', memo: '保存するメモ', tags: ['旅行'] });
const link = () =>
  parseMcpRequest({ ...request(), op: 'bookmark', url: 'https://review.example/', memo: '旅先' });

function japanese(t: TestContext) {
  const language = currentLanguage();
  t.after(() => setLanguage(language));
  setLanguage('ja');
}

test('承認前の共有案内は全件・指定タグ・メモ・ファイル・サイト名を区別する', (t) => {
  japanese(t);
  const page = link();
  const all = { ...scope, tag: '', all: true as const };
  const noMemo = { ...scope, memos: false };
  const file = parseMcpRequest({ ...page, url: 'https://drive.google.com/file/d/example/view' });
  const full = parseMcpRequest({ ...page, tags: Array.from({ length: 32 }, (_, i) => String(i)) });
  const shared = parseMcpRequest({ ...page, tags: [scope.tag] });
  for (const remote of [false, true]) {
    const missing = reviewSharing(note(), scope, remote)!;
    assert.match(missing.message, /AI用テスト.*検索対象外/);
    assert.match(missing.withTag!, /更新後にAIの検索対象/);
    assert.match(reviewSharing(shared, scope, remote)!.message, /更新後にAIの検索対象/);
    assert.equal(reviewSharing(shared, scope, remote)!.withTag, undefined);
    assert.equal(reviewSharing(full, scope, remote)!.withTag, undefined);
    assert.match(reviewSharing(full, scope, remote)!.message, /32個/);
    assert.match(reviewSharing(note(), noMemo, remote)!.message, /メモの共有がオフ/);
    assert.equal(reviewSharing(note(), noMemo, remote)!.withTag, undefined);
    assert.match(reviewSharing(page, noMemo, remote)!.withTag!, /更新後.*メモは除きます/);
    assert.match(reviewSharing(file, scope, remote)!.message, /ファイルの共有がオフ/);
    assert.equal(reviewSharing(file, scope, remote)!.withTag, undefined);
    const site = reviewSharing(page, { ...scope, tag: 'review.example' }, remote)!;
    assert.match(site.message, /サイト名/);
    assert.equal(site.withTag, undefined);
  }
  assert.match(reviewSharing(note(), all, true)!.message, /全件共有.*更新後/);
  assert.equal(reviewSharing(note(), all, true)!.withTag, undefined);
  assert.equal(reviewSharing(note(), all, false), undefined);
  assert.match(reviewSharing(file, all, true)!.message, /ファイルの共有がオフ/);
});

test('追記がクラウドの抜粋に含まれるかを判定し、変更済み・共有解除済みのカードには追加しない', (t) => {
  japanese(t);
  const target: Bookmark = {
    kind: 'bookmark',
    url: 'https://review.example/',
    title: '旅',
    id: 'trip',
    text: '',
    tags: [scope.tag],
    updatedAt: stamp,
    savedAt: stamp,
    memo: '文'.repeat(1998),
  };
  const append = parseMcpRequest({
    ...request(),
    op: 'append',
    memo: '🚆の時刻',
    base: stamp,
    id: target.id,
  });
  const replace = parseMcpRequest({ ...append, op: 'replace' });
  const preview = (length: number) =>
    reviewSharing(append, scope, true, { ...target, memo: '文'.repeat(length) })!.message;
  assert.match(preview(1998), /今回の追記はAIの検索対象外/);
  assert.match(preview(1997), /今回の追記はAIの検索対象外/);
  assert.match(preview(1996), /更新後.*先頭2,000文字/);
  assert.doesNotMatch(preview(10), /2,000/);
  assert.match(reviewSharing(append, scope, false, target)!.message, /更新後/);
  assert.match(
    reviewSharing(append, { ...scope, memos: false }, true, target)!.message,
    /追記はAIの検索対象外/,
  );
  assert.equal(reviewSharing(replace, scope, true, { ...target, memo: '文'.repeat(2001) }), undefined);
  assert.equal(reviewSharing(append, scope, false, { ...target, tags: [] }), undefined);
  assert.equal(reviewSharing(append, scope, true, { ...target, updatedAt: 'changed' }), undefined);
});

test('分割時は検索できる240文字と詳細で読める範囲を分け、追記の位置も反映する', async (t) => {
  japanese(t);
  const limited = { ...scope, split: { fullMemos: false, articles: true } };
  const full = { ...scope, split: { fullMemos: true, articles: false } };
  const long = parseMcpRequest({ ...note(), memo: '旅'.repeat(10_000) });
  assert.match(reviewSharing(long, limited, true)!.withTag!, /先頭240文字.*更新後.*詳細.*2,000/);
  assert.match(reviewSharing(long, full, true)!.withTag!, /先頭240文字.*更新後.*詳細.*全文/);
  const target = await createNote({ memo: '旅'.repeat(1999), tags: [scope.tag] });
  const append = parseMcpRequest({
    ...request(),
    op: 'append',
    memo: '📚の感想',
    id: target.id,
    base: target.updatedAt,
  });
  assert.match(reviewSharing(append, limited, true, target)!.message, /今回の追記はAIの検索対象外/);
  assert.match(reviewSharing(append, full, true, target)!.message, /今回の追記.*含まれません.*更新後.*全文/);
  const boundary = { ...target, memo: '旅'.repeat(237) };
  assert.match(
    reviewSharing(append, limited, true, boundary)!.message,
    /今回の追記.*含まれません.*詳細.*2,000/,
  );
  const replace = parseMcpRequest({ ...append, op: 'replace' });
  assert.equal(reviewSharing(replace, full, true, target)?.blocked, true);
  assert.equal(reviewSharing(replace, full, true, boundary)?.blocked, undefined);
  assert.equal(reviewSharing(replace, scope, true, target)?.blocked, undefined);
});

async function inbox(t: TestContext, source: 'local' | 'remote') {
  const key = crypto.randomUUID();
  const name = source === 'remote' ? 'truefav-mcp-remote' : 'truefav-mcp-export';
  const previous = await getMeta(name);
  const history = await mcpHistory();
  t.after(async () => {
    const fresh = (await mcpHistory()).filter(
      (edit) => !history.some((old) => edit.requestId === old.requestId),
    );
    await removePosts([...new Set(fresh.map((edit) => edit.id))]);
    await setMeta('truefav-mcp-history', history);
    await setMeta(name, previous);
  });
  const entry = {
    origin: 'https://mcp.example',
    token: 'a'.repeat(43),
    state: { ...scope, updatedAt: Date.now() },
    inbox: { key, allowed: ['bookmark', 'note', 'append'], automatic: source === 'local', done: [] },
  };
  await setMeta(name, entry);
  return { key, name, entry };
}

for (const source of ['local', 'remote'] as const) {
  test(source + ' MCPからの無題メモは承認後も本文をタイトルや概要に複製しない', async (t) => {
    const { key } = await inbox(t, source);
    const row = note();
    assert.equal(await commitMcpRequest(key, row, 'approve', source), 'applied');
    const id = (await mcpHistory()).find((edit) => edit.requestId === row.requestId)?.id;
    const saved = (await listPosts()).find((post) => post.id === id);
    assert.ok(saved?.kind === 'bookmark');
    assert.equal(saved.title, '');
    assert.equal(saved.memo, '保存するメモ');
    assert.equal(saved.text, '');
  });
}

test('分割時、詳細で全文を許可しても検索索引で切れたメモの置き換えは保存時に拒否する', async (t) => {
  const { key, name, entry } = await inbox(t, 'remote');
  await setMeta(name, {
    ...entry,
    state: { ...entry.state, split: { fullMemos: true, articles: false } },
    inbox: { ...entry.inbox, allowed: ['note', 'replace'] },
  });
  for (const length of [240, 241]) {
    const row = parseMcpRequest({ ...note(), memo: '字'.repeat(length), tags: [scope.tag] });
    assert.equal(await commitMcpRequest(key, row, 'approve', 'remote'), 'applied');
    const { id, revision } = (await mcpHistory())[0];
    const change = parseMcpRequest({ ...request(), op: 'replace', memo: '置換後', id, base: revision });
    assert.equal(
      await commitMcpRequest(key, change, 'approve', 'remote'),
      length === 240 ? 'applied' : 'conflict',
    );
    assert.equal(
      (await listPosts()).find((item) => item.id === id)?.memo,
      length === 240 ? '置換後' : '字'.repeat(length),
    );
  }
});

test('本人の選択は依頼本文と別に検証し、受信箱の設定変更や自動承認で共有タグを付けない', async (t) => {
  const { key, name, entry } = await inbox(t, 'local');
  const row = note();
  const approve = () => commitMcpRequest(key, row, 'approve', 'local', scope.tag);
  assert.throws(() => parseMcpRequest({ ...row, shareTag: scope.tag }));
  assert.equal(await commitMcpRequest(key, row, 'auto', 'local', scope.tag), 'conflict');
  assert.equal(await commitMcpRequest(key, row, 'dismiss', 'local', scope.tag), 'conflict');
  await setMeta(name, { ...entry, state: { ...entry.state, tag: '変更後' } });
  assert.equal(await approve(), 'conflict');
  await setMeta(name, { ...entry, state: { ...entry.state, memos: false } });
  assert.equal(await approve(), 'conflict');
  await setMeta(name, entry);
  assert.equal(await approve(), 'applied');
  assert.equal(await approve(), 'done');
  const { id } = (await mcpHistory())[0];
  const post = (await listPosts()).find((item) => item.id === id)!;
  assert.deepEqual(post.tags, ['旅行', scope.tag]);
  const append = parseMcpRequest({ ...request(), op: 'append', id, base: post.updatedAt, memo: '追記' });
  assert.equal(await commitMcpRequest(key, append, 'approve', 'local', scope.tag), 'conflict');
});

test('クラウドの個別・一括承認とも表示した依頼を照合し、チェックしたものだけに共有タグを追加する', async (t) => {
  const { key } = await inbox(t, 'remote');
  const first = note();
  const second = link();
  const third = note();
  const changed = note();
  const pending = [first, second, third, { ...changed, memo: 'すり替え' }];
  const removed: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    const { id } = JSON.parse(String(init.body));
    if (String(input).endsWith('/pending'))
      return Response.json({ rows: pending.filter((row) => row.requestId === id) });
    removed.push(id);
    return Response.json({ ok: true });
  });
  assert.equal(await decideRemote(key, changed, true, scope.tag), 'conflict');
  assert.equal(await decideRemote(key, first, true, scope.tag), 'applied');
  const tags = new Map([
    [second.requestId, scope.tag],
    [changed.requestId, scope.tag],
  ]);
  const result = approveRemoteBatch(key, [second, third, changed], undefined, tags);
  tags.clear();
  tags.set(third.requestId, scope.tag);
  assert.deepEqual(await result, { applied: 2, skipped: 1, interrupted: false });
  assert.deepEqual(removed, [first.requestId, second.requestId, third.requestId]);
  const posts = await listPosts();
  const history = await mcpHistory();
  for (const row of [first, second, third]) {
    const edit = history.find((item) => item.requestId === row.requestId)!;
    assert.equal(posts.find((post) => post.id === edit.id)!.tags.includes(scope.tag), row !== third);
  }
});

test('受信箱の全選択では共有タグを追加しない。見送りと承認対象外のチェックは送らない', async (t) => {
  japanese(t);
  const page = new Window();
  let question = '';
  Object.assign(page, {
    confirm: (text: string) => {
      question = text;
      return true;
    },
  });
  for (const [name, value] of Object.entries({
    window: page,
    document: page.document,
    location: page.location,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => page.happyDOM.close());
  const { reviewRequests } = await import('../src/ui/mcp-review');
  const rows = [note(), link(), note()];
  const original = structuredClone(rows);
  const status = document.createElement('div');
  const details = document.createElement('details');
  details.open = true;
  document.body.append(details);
  let job: Promise<void> | undefined;
  const decisions: unknown[] = [];
  const list = reviewRequests(rows, {
    scope,
    remote: true,
    allowed: ['note', 'bookmark'],
    status,
    task(title, work) {
      const button = document.createElement('button');
      button.textContent = title;
      button.onclick = () => {
        job = work();
      };
      return button;
    },
    async decide(row, approve, tag) {
      decisions.push([row, approve, tag]);
    },
    async apply(selected, _, tags) {
      decisions.push([selected, [...tags]]);
      return { applied: selected.length, skipped: 0, interrupted: false };
    },
    async refresh() {},
  });
  details.append(status, list);
  const add = list.querySelectorAll<HTMLInputElement>('.inbox-add-share-tag');
  const select = list.querySelectorAll<HTMLInputElement>('.inbox-select');
  const first = list.querySelector('.inbox-sharing')!;
  assert.match(first.textContent!, /検索対象外/);
  list.querySelector<HTMLInputElement>('.inbox-select-all')!.click();
  assert.equal(add.length, 3);
  assert.ok([...add].every((box) => !box.checked));
  add[0].click();
  assert.match(first.textContent!, /更新後にAIの検索対象/);
  add[1].click();
  select[1].click();
  list.querySelector<HTMLButtonElement>('.inbox-apply-selected')!.click();
  await job;
  assert.match(question, /うち1件に共有用マイタグ/);
  const buttons = list.querySelector('.inbox-card')!.querySelectorAll('button');
  buttons[1].click();
  await job;
  buttons[0].click();
  await job;
  assert.deepEqual(decisions, [
    [[rows[0], rows[2]], [[rows[0].requestId, scope.tag]]],
    [rows[0], false, undefined],
    [rows[0], true, scope.tag],
  ]);
  assert.deepEqual(rows, original);
});
