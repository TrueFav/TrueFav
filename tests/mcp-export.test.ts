import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { readBackupSnapshot, verifyBackup } from '../src/lib/backup';
import {
  acknowledgeMcpFile,
  mcpState,
  pauseMcpExport,
  refreshMcpExport,
  startMcpExport,
  stopMcpExport,
  writeOutsideMcpFile,
} from '../src/lib/mcp-export';
import {
  getMeta,
  listPosts,
  removePosts,
  saveBookmark,
  setMeta,
  updateAnnotations,
  updateTags,
  updateTrash,
} from '../src/lib/repository';
import { attached, blue, red } from './image-fixture';

class Destination {
  name = '共有用.jsonl';
  file = new File([], this.name);
  granted = true;
  prompts = 0;
  canRequest = false;
  opened = 0;
  commits = 0;
  onWrite?: () => void;
  get handle() {
    return this as unknown as FileSystemFileHandle;
  }
  async isSameEntry(other: FileSystemFileHandle) {
    return other === this.handle;
  }
  async queryPermission() {
    return this.granted ? 'granted' : this.canRequest ? 'prompt' : 'denied';
  }
  async requestPermission() {
    this.prompts++;
    this.granted = true;
    return 'granted';
  }
  async getFile() {
    return this.file;
  }
  async createWritable() {
    this.opened++;
    if (!this.granted) throw new Error('Not allowed');
    let pending: Blob;
    return {
      write: async (blob: Blob) => {
        pending = blob;
        this.onWrite?.();
      },
      close: async () => {
        this.file = new File([pending], this.name);
        this.commits++;
      },
      abort: async () => {},
    };
  }
}

// Node's structuredClone doesn't implement the browser's native file handles.
// Preserve only that reference, letting fake-indexeddb clone every other field.
function mockHandles(t: TestContext) {
  const clone = globalThis.structuredClone;
  t.mock.method(globalThis, 'structuredClone', (value: any) =>
    value?.handle instanceof Destination
      ? { ...clone({ ...value, handle: undefined }), handle: value.handle }
      : clone(value),
  );
  t.after(async () => {
    const state = await mcpState();
    if (state?.unverified) await acknowledgeMcpFile(state);
    await stopMcpExport();
  });
}

const scope = { tag: 'share-mcp.example', images: false, articles: false, memos: false };
const draft = { title: '共有記事', text: '公開する概要', memo: '手書きメモ', attachments: attached() };
const article = { text: '検索用本文', truncated: false };

test('MCPの共有先と照合できた別ファイルだけに、手動バックアップを書き込める', async (t) => {
  mockHandles(t);
  const shared = new Destination();
  const backup = new Destination();
  const write = async (stream: FileSystemWritableFileStream) => {
    await stream.write(new Blob(['通常バックアップ']));
    return 1;
  };

  // MCPを開始していない場合は、通常のファイルにそのまま書き出せる。
  assert.equal(await writeOutsideMcpFile(backup.handle, write), 1);
  assert.equal(await backup.file.text(), '通常バックアップ');
  await startMcpExport(shared.handle, scope);
  const original = shared.file;

  // 同じファイルならストリームを開く前に止める。名前が同じでも別ファイルなら許可する。
  await assert.rejects(writeOutsideMcpFile(shared.handle, write), /MCP/);
  assert.equal(shared.opened, 1);
  assert.equal(shared.file, original);
  assert.equal(shared.name, backup.name);
  await writeOutsideMcpFile(backup.handle, write);
  assert.equal(backup.commits, 2);

  // 機能を外して休止した場合や、保存先を照合できない場合にも上書きしない。
  await pauseMcpExport();
  await assert.rejects(writeOutsideMcpFile(shared.handle, write), /MCP/);
  t.mock.method(backup, 'isSameEntry', async () => {
    throw new DOMException('Unavailable', 'NotAllowedError');
  });
  await assert.rejects(writeOutsideMcpFile(backup.handle, write), /MCP/);
  assert.equal(shared.file, original);
  assert.equal(backup.opened, 2);
});

test('バックアップ途中のファイルを別の画面からMCP共有先に登録できない', async (t) => {
  mockHandles(t);
  const target = new Destination();
  let registration: Promise<void> | undefined;
  await writeOutsideMcpFile(target.handle, async (stream) => {
    await stream.write(new Blob(['共有しない内容']));
    registration = assert.rejects(startMcpExport(target.handle, scope));
  });

  await registration;
  assert.equal(await mcpState(), undefined);
  assert.equal(target.commits, 1);
  assert.equal(await target.file.text(), '共有しない内容');
});

test('共有設定の欠落や不正な値を、記事本文・メモ・画像の許可として扱わない', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const card = await saveBookmark({ ...draft, url: 'https://example.org/mcp-options' }, 'capture', article);
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  await startMcpExport(target.handle, scope);

  // 保存済みの設定が不完全なまま一覧を開き、共有対象のカードを更新する場合を再現する。
  const key = 'truefav-mcp-export';
  const entry = await getMeta<{ state: Record<string, unknown> }>(key);
  assert.ok(entry);
  delete entry.state.articles;
  entry.state.memos = 'false';
  entry.state.images = 1;
  entry.state.files = 'true';
  await setMeta(key, entry);
  await updateAnnotations(card.id, { text: '変更した概要' });

  await refreshMcpExport();
  const text = await target.file.text();
  assert.match(text, /変更した概要/);
  assert.doesNotMatch(text, /検索用本文|手書きメモ|attachments/);
  assert.equal((await verifyBackup(target.file)).articles, 0);
  const state = await mcpState();
  assert.ok(state);
  assert.deepEqual([state.articles, state.memos, state.images, state.files], [false, false, false, false]);
});

test('ファイルカードの自動更新にはマイタグと明示した許可が必要。照合用ハッシュは書き出さない', async (t) => {
  mockHandles(t);
  const previous = new Destination();
  const cloud = await saveBookmark({ ...draft, url: 'https://drive.google.com/file/d/test-mcp/view' });
  const local = await saveBookmark({
    ...draft,
    url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
    file: { name: '企画書.pdf', size: 1200, modified: 1740000000000, sha256: 'a'.repeat(64) },
  });
  const ids = [cloud.id, local.id];
  t.after(() => removePosts(ids));
  await updateTags(ids, [scope.tag]);

  // 以前の設定に files がなくても、共有中のファイルに後からカードが増えない。
  const old = await startMcpExport(previous.handle, { ...scope, images: true, articles: true, memos: true });
  assert.equal(old.files, false);
  assert.equal(old.count, 0);
  const key = 'truefav-mcp-export';
  const saved = await getMeta<{ state: Record<string, unknown> }>(key);
  assert.ok(saved);
  delete saved.state.files;
  await setMeta(key, saved);
  assert.equal((await refreshMcpExport())?.files, false);
  assert.doesNotMatch(await previous.file.text(), /drive\.google|企画書|files\.truefav|手書きメモ/);
  assert.equal(await stopMcpExport(), true);

  const target = new Destination();
  const active = await startMcpExport(target.handle, { ...scope, files: true });
  assert.equal(active.count, 2);
  const shared = await target.file.text();
  assert.ok(shared.includes(cloud.url));
  assert.match(shared, /企画書\.pdf/);
  assert.doesNotMatch(shared, /sha256|a{64}|手書きメモ|attachments/);
  const original = (await listPosts()).find((p) => p.id === local.id);
  assert.ok(original?.kind === 'bookmark');
  assert.equal(original.file?.sha256, 'a'.repeat(64));

  await updateTags([cloud.id], ['drive.google.com']);
  assert.equal((await refreshMcpExport())?.count, 1);
  assert.doesNotMatch(await target.file.text(), /drive\.google/);
  await updateTags([local.id], []);
  assert.equal((await refreshMcpExport())?.count, 0);
  assert.doesNotMatch(await target.file.text(), /企画書/);
});

test('連携のない版を経由したら共有は休止し、対応版に戻しても新しいカードを書き出さない', async (t) => {
  mockHandles(t);
  const file = new Destination();
  assert.equal(await pauseMcpExport(), undefined);
  const state = await startMcpExport(file.handle, scope);
  const before = file.file;
  const paused = { ...state, paused: true };
  assert.deepEqual(await pauseMcpExport(), paused);
  assert.deepEqual(await pauseMcpExport(), paused);

  const card = await saveBookmark({ ...draft, url: 'https://example.org/mcp-after-pause' });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  assert.deepEqual(await refreshMcpExport(), paused);
  assert.deepEqual(await refreshMcpExport(true), paused);
  assert.equal(file.file, before);
  assert.equal(file.commits, 1);

  assert.equal(await stopMcpExport(), true);
  assert.equal(await mcpState(), undefined);
  const restarted = await startMcpExport(new Destination().handle, scope);
  assert.equal(restarted.count, 1);
});

test('a failed first readback keeps the file visible and blocks writes until acknowledged', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const card = await saveBookmark({ ...draft, url: 'https://example.org/first-readback' });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);

  // 初回ファイルの保存直後に読み取り権限を失った状況を再現する。
  t.mock.method(target, 'getFile', async () => {
    if (target.commits) throw new DOMException('Permission lost', 'NotAllowedError');
    return target.file;
  });
  const pending = await startMcpExport(target.handle, scope);
  assert.match(await target.file.text(), /公開する概要/);
  assert.equal(pending.name, target.name);
  assert.equal(pending.problem, true);
  assert.equal(pending.unverified, true);
  await assert.rejects(
    writeOutsideMcpFile(target.handle, async () => {}),
    /MCP/,
  );
  assert.deepEqual(await pauseMcpExport(), pending);
  assert.deepEqual(await mcpState(), pending);
  await assert.rejects(startMcpExport(new Destination().handle, scope));

  // 利用者が別の内容に差し替えても、再試行、停止、確認済みの操作で上書きしない。
  const other = new File(['keep'], target.name);
  target.file = other;
  assert.deepEqual(await refreshMcpExport(), pending);
  assert.deepEqual(await refreshMcpExport(true), pending);
  assert.equal(await stopMcpExport(), false);
  assert.deepEqual(await mcpState(), pending);
  assert.equal(await acknowledgeMcpFile(pending), undefined);
  assert.equal(target.opened, 1);
  assert.equal(target.file, other);
  assert.equal(await mcpState(), undefined);

  // 古い画面からの確認操作では、すでに他のタブで開始した設定を消さない。
  const started = await startMcpExport(new Destination().handle, scope);
  assert.deepEqual(await acknowledgeMcpFile(pending), started);
  assert.deepEqual(await mcpState(), started);
});

test('when the final settings transaction fails the original warning survives', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const put = IDBObjectStore.prototype.put;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (
      this: IDBObjectStore,
      value: { handle?: Destination; digest?: string } | undefined,
      key?: IDBValidKey,
    ) {
      const request = put.call(this, value, key);
      // 書き込み前の仮記録は成功させ、検証後の設定保存だけを取り消す。
      if (value?.handle === target && value.digest) this.transaction.abort();
      return request;
    },
  );

  const pending = await startMcpExport(target.handle, scope);
  assert.equal(target.commits, 1);
  assert.equal(pending.unverified, true);
  assert.deepEqual(await mcpState(), pending);
  assert.deepEqual(await refreshMcpExport(), pending);
  assert.equal(target.opened, 1);
});

test('only the exact personal tag qualifies, disabled data never reaches disk and stopping clears the file', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const card = await saveBookmark({ ...draft, url: 'https://example.org/scope-a' }, 'capture', article);
  const other = await saveBookmark({ ...draft, url: 'https://example.org/scope-b', title: '非公開' });
  const site = await saveBookmark({ ...draft, url: 'https://share-mcp.example/site', title: 'ドメインのみ' });
  t.after(() => removePosts([card.id, other.id, site.id]));
  await updateTags([card.id, site.id], [scope.tag]);
  await updateTags([other.id], [scope.tag.toUpperCase()]);
  assert.equal(await refreshMcpExport(), undefined);
  await assert.rejects(startMcpExport(target.handle, { ...scope, tag: ' ' }));
  target.file = new File(['keep'], target.name);
  await assert.rejects(startMcpExport(target.handle, scope));
  assert.equal(await target.file.text(), 'keep');
  target.file = new File([], target.name);

  // 書き出し中に別の画面で設定を開いても、途中の記録は表示しない。
  let duringWrite: ReturnType<typeof mcpState> | undefined;
  target.onWrite = () => {
    duringWrite = mcpState();
  };
  const state = await startMcpExport(target.handle, scope);
  target.onWrite = undefined;
  assert.deepEqual(await duringWrite, state);
  assert.equal(state.count, 1);
  assert.deepEqual(await mcpState(), state);
  assert.ok(!('handle' in state));
  await assert.rejects(startMcpExport(new Destination().handle, scope));
  const text = await target.file.text();
  assert.match(text, /公開する概要/);
  assert.doesNotMatch(text, /非公開|ドメインのみ|手書きメモ|検索用本文|attachments|cover/);
  assert.ok(!text.includes(red) && !text.includes(blue));
  assert.equal((await verifyBackup(target.file)).articles, 0);
  await refreshMcpExport();
  assert.equal(target.commits, 1);
  await updateTags([card.id], []);
  assert.equal((await refreshMcpExport())?.count, 0);
  assert.equal((await verifyBackup(target.file)).count, 0);
  await updateTags([other.id], [scope.tag]);
  await Promise.all([refreshMcpExport(), refreshMcpExport()]);
  assert.equal(target.commits, 3);
  assert.match(await target.file.text(), /非公開/);
  assert.equal(await stopMcpExport(), true);
  assert.equal((await verifyBackup(target.file)).count, 0);
  assert.equal(await mcpState(), undefined);
  assert.equal(await refreshMcpExport(), undefined);
});

test('enabled data follows individual attachment permissions, cover changes and trash', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const card = await saveBookmark({ ...draft, url: 'https://example.org/scope-c' }, 'capture', article);
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  await startMcpExport(target.handle, { ...scope, articles: true, memos: true, images: true });
  const read = () => readBackupSnapshot(target.file, () => true, true);
  const [entry] = await read();
  assert.equal(entry.post.memo, draft.memo);
  assert.ok(entry.article?.item);
  assert.deepEqual(entry.post.attachments, { images: [{ data: blue, share: true }], cover: 0 });
  assert.ok(!(await target.file.text()).includes(red));
  await updateAnnotations(card.id, { attachments: { ...attached(), cover: 0 } });
  await refreshMcpExport();
  assert.equal((await read())[0].post.attachments?.cover, undefined);
  await updateAnnotations(card.id, { attachments: { images: [{ data: blue }] } });
  await refreshMcpExport();
  assert.doesNotMatch(await target.file.text(), /attachments/);
  await updateTrash(
    (await listPosts()).filter((item) => item.id === card.id),
    'move',
  );
  assert.equal((await refreshMcpExport())?.count, 0);
  assert.deepEqual(await read(), []);
});

test('lost permission or external edits never overwrite a file, even during a refresh or stop', async (t) => {
  mockHandles(t);
  const target = new Destination();
  await startMcpExport(target.handle, scope);
  target.granted = false;
  assert.equal(await stopMcpExport(), false);
  assert.equal(target.opened, 1);
  assert.equal(await mcpState(), undefined);
  target.granted = true;
  target.file = new File([], target.name);
  await startMcpExport(target.handle, scope);
  target.granted = false;
  assert.equal((await refreshMcpExport())?.problem, true);
  target.canRequest = true;
  assert.equal((await refreshMcpExport())?.problem, true);
  assert.equal(target.prompts, 0);
  assert.equal((await refreshMcpExport(true))?.problem, undefined);
  assert.equal(target.prompts, 1);
  const card = await saveBookmark({ ...draft, url: 'https://example.org/scope-d' });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  const old = target.file;
  const modified = new File([old.slice(0, -1), ' '], target.name, { lastModified: old.lastModified });
  assert.deepEqual(await verifyBackup(modified), await verifyBackup(old));
  target.onWrite = () => {
    target.file = modified;
  };
  assert.equal((await refreshMcpExport())?.problem, true);
  assert.equal(await stopMcpExport(), false);
  assert.equal(await mcpState(), undefined);
  assert.equal(target.commits, 2);
  assert.equal(target.file, modified);
});
