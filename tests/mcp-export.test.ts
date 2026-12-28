import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { readBackupSnapshot, verifyBackup } from '../src/lib/backup';
import {
  acknowledgeMcpFile,
  changeMcpExport,
  mcpEditLimits,
  mcpState,
  pauseMcpExport,
  refreshMcpExport,
  setLocalArtworkGrant,
  startMcpExport,
  setupInbox,
  stopInbox,
  stopMcpExport,
  writeOutsideMcpFile,
} from '../src/lib/mcp-export';
import {
  getMeta,
  mcpHistory,
  undoMcpChanges,
  listPosts,
  removePosts,
  saveBookmark,
  setMeta,
  updateAnnotations,
  updateTags,
  updateTrash,
} from '../src/lib/repository';
import { attached, blue, red } from './image-fixture';
import { approveInboxBatch, decideMcpRequest, inspectInbox, receiveMcpRequests } from '../src/lib/mcp-inbox';
import { parseMcpRequest } from '../src/lib/mcp-request';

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
      ? {
          ...clone({ ...value, handle: undefined }),
          handle: value.handle,
          ...(value.inbox && { inbox: { ...clone(value.inbox), handle: value.inbox.handle } }),
        }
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
  entry.state.phixiv = 'true';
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
  assert.equal(state.phixiv, undefined);
  assert.equal(JSON.parse(text.split('\n')[0]).mcp.phixiv, false);
});

test('phixivの許可は共有用ファイルだけに記録し、許可が欠けたらカードが同じでも取り消す', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const card = await saveBookmark({ ...draft, url: 'https://www.pixiv.net/artworks/24001122' });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  await startMcpExport(target.handle, { ...scope, phixiv: true });
  assert.equal((await mcpState())?.phixiv, true);
  const text = await target.file.text();
  assert.deepEqual(JSON.parse(text.split('\n')[0]).mcp, { phixiv: false, phixivPerWork: true });
  assert.doesNotMatch(text, /phixivUrl|phixivArtwork|phixiv\.net/);
  await refreshMcpExport();
  assert.equal(target.commits, 1);

  const key = 'truefav-mcp-export';
  const entry = await getMeta<{ state: Record<string, unknown> }>(key);
  assert.ok(entry);
  delete entry.state.phixiv;
  await setMeta(key, entry);
  assert.equal((await refreshMcpExport())?.phixiv, undefined);
  assert.equal(target.commits, 2);
  assert.equal(JSON.parse((await target.file.text()).split('\n')[0]).mcp.phixiv, false);
  await stopMcpExport();
  assert.doesNotMatch(await target.file.text(), /phixiv|24001122/);
});

test('一括許可しかない旧設定は、共有先を識別し直して新たな許可を待つ', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const card = await saveBookmark(
    { ...draft, url: 'https://www.pixiv.net/artworks/112233', tags: [scope.tag] },
    'new',
  );
  t.after(() => removePosts([card.id]));
  await startMcpExport(target.handle, { ...scope, phixiv: true });
  const key = 'truefav-mcp-export';
  const entry = await getMeta<{ state: Record<string, unknown>; content: string }>(key);
  assert.ok(entry);
  delete entry.state.revision;
  entry.content = entry.content.replace('phixiv-work:', 'phixiv:');
  await setMeta(key, entry);
  const state = await mcpState();
  assert.ok(state?.revision);
  assert.equal(state.artworkGrants, undefined);
  await assert.rejects(setLocalArtworkGrant(undefined, card, true));
  await refreshMcpExport();
  assert.equal(target.commits, 2);
  assert.doesNotMatch(await target.file.text(), /phixivArtwork/);
  const granted = await setLocalArtworkGrant(state.revision, card, true);
  assert.deepEqual(granted.artworkGrants, ['112233']);
});

test('共有先を変えずに画像URLを許可・停止する。古い設定画面や第三者による書き換えは上書きしない', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const path = 'img-master/img/2026/02/03/04/05/06/24001123_p0_master1200.jpg';
  const card = await saveBookmark({
    url: 'https://www.pixiv.net/artworks/24001123',
    title: '作品',
    text: '',
    pixiv: { previewUrl: 'https://i.pximg.net/' + path },
  });
  t.after(() => removePosts([card.id]));
  await updateTags([card.id], [scope.tag]);
  const original = await startMcpExport(target.handle, { ...scope, phixiv: true });
  assert.doesNotMatch(await target.file.text(), /img-master|pximg/);
  await assert.rejects(changeMcpExport(original, { ...scope, phixivImages: true }));
  const saved = (await listPosts()).find((p) => p.id === card.id)!;
  const viewing = await setLocalArtworkGrant(original.revision, saved, true);
  assert.deepEqual(viewing.artworkGrants, ['24001123']);
  assert.match(await target.file.text(), /"phixivArtwork":"24001123"/);
  assert.doesNotMatch(await target.file.text(), /img-master|pximg/);
  const settings = { ...scope, phixiv: true, phixivImages: true } as const;
  const enabled = await changeMcpExport(viewing, settings);
  assert.equal(enabled.artworkGrants, undefined);
  assert.doesNotMatch(await target.file.text(), /phixivArtwork|img-master/);
  assert.equal(enabled.phixivImages, true);
  assert.equal(enabled.name, original.name);
  await assert.rejects(setLocalArtworkGrant(original.revision, saved, true));
  await assert.rejects(
    setLocalArtworkGrant(enabled.revision, { ...saved, url: 'https://www.pixiv.net/artworks/1' }, true),
  );
  const granted = await setLocalArtworkGrant(enabled.revision, saved, true);
  const content = await target.file.text();
  assert.equal(JSON.parse(content.split('\n')[0]).mcp.phixivImages, true);
  assert.equal(JSON.parse(content.split('\n')[0]).mcp.phixiv, false);
  assert.equal(JSON.parse(content.split('\n')[1]).phixivArtwork, '24001123');
  assert.ok(content.includes(path));
  assert.doesNotMatch(content, /pximg|previewUrl|phixiv\.net/);
  await assert.rejects(changeMcpExport(original, scope));
  const edited = await changeMcpExport(granted, { ...settings, memos: true });
  assert.deepEqual(edited.artworkGrants, granted.artworkGrants);
  const disabled = await changeMcpExport(edited, scope);
  assert.equal(disabled.artworkGrants, undefined);
  assert.doesNotMatch(await target.file.text(), /img-master|phixivImage/);
  target.file = new File(['外部で変更した内容'], target.name);
  await assert.rejects(changeMcpExport(disabled, scope));
  assert.equal(await target.file.text(), '外部で変更した内容');
});

test('PCの個別許可は作品番号・共有先・タグを照合し、未許可の添付、概要、メモを渡さない', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const settings = { ...scope, memos: true, images: true, phixiv: true, artworkGrants: ['111'] } as const;
  const shared = await saveBookmark({ ...draft, url: 'https://www.pixiv.net/artworks/111' });
  const other = await saveBookmark({ ...draft, url: 'https://www.pixiv.net/artworks/222' });
  const ids = [shared.id, other.id];
  t.after(() => removePosts(ids));
  await updateTags(ids, [scope.tag]);
  const state = await startMcpExport(target.handle, settings);
  const saved = (await listPosts()).find((p) => p.id === shared.id)!;
  assert.doesNotMatch(await target.file.text(), /phixivArtwork|attachments|公開する概要|手書きメモ/);
  const granted = await setLocalArtworkGrant(state.revision, saved, true);
  assert.deepEqual(granted.artworkGrants, ['111']);
  const entries = await readBackupSnapshot(target.file, () => true, false);
  const visible = entries.find(({ post }) => post.id === shared.id)!.post;
  const hidden = entries.find(({ post }) => post.id === other.id)!.post;
  assert.equal(visible.memo, draft.memo);
  assert.equal(visible.text, draft.text);
  assert.equal(visible.attachments?.images[0].data, blue);
  assert.equal(hidden.memo, undefined);
  assert.equal(hidden.text, '');
  assert.equal(hidden.attachments, undefined);
  assert.equal(hidden.url, other.url);
  target.granted = false;
  await assert.rejects(setLocalArtworkGrant(granted.revision, saved, false));
  target.granted = true;
  const revoked = await setLocalArtworkGrant(granted.revision, saved, false);
  assert.doesNotMatch(await target.file.text(), /phixivArtwork|attachments|公開する概要|手書きメモ/);
  const again = await setLocalArtworkGrant(revoked.revision, saved, true);
  const changed = await changeMcpExport(again, { ...settings, tag: '別のタグ' });
  assert.equal(changed.artworkGrants, undefined);
  await assert.rejects(setLocalArtworkGrant(changed.revision, saved, true));
  assert.equal(await stopMcpExport(), true);
  const next = await startMcpExport(new Destination().handle, settings);
  assert.equal(next.artworkGrants, undefined);
  await assert.rejects(setLocalArtworkGrant(again.revision, saved, true));
});

test('共有を編集しても受信箱の権限とタグを維持する', async (t) => {
  mockHandles(t);
  const target = new Destination();
  const inbox = new Destination();
  const settings = { ...scope, memos: true };
  const state = await startMcpExport(target.handle, settings);
  await setupInbox(inbox.handle, ['replace'], false);
  const before = await inspectInbox();
  assert.deepEqual(await mcpEditLimits(state), { tag: true, memos: true });
  await assert.rejects(changeMcpExport(state, scope));
  await assert.rejects(changeMcpExport(state, { ...settings, tag: '異なるタグ' }));
  await changeMcpExport(state, { ...settings, phixiv: true });
  assert.deepEqual(await inspectInbox(), before);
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

test('AI受信箱は共有元・手動バックアップと分離し、追加と追記の許可、置換の承認、再実行防止と一括取消を守る', async (t) => {
  mockHandles(t);
  const source = new Destination(),
    box = new Destination();
  box.name = 'truefav-inbox.jsonl';
  const url = 'https://inbox-fixture.example/new';
  await startMcpExport(source.handle, { ...scope, memos: true });
  const allowed = ['bookmark', 'note', 'tags', 'append', 'replace'] as const;
  await assert.rejects(setupInbox(source.handle, [...allowed], true));
  await setupInbox(box.handle, [...allowed], true);
  await assert.rejects(
    writeOutsideMcpFile(box.handle, async () => assert.fail('受信箱にバックアップしない')),
    /MCP/,
  );
  const head = JSON.parse(await box.file.text());
  function offer(data: object) {
    const row = parseMcpRequest({
      requestId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...data,
    });
    box.file = new File([box.file, JSON.stringify(row) + '\n'], box.name);
    return row;
  }
  const created = offer({ op: 'bookmark', url, title: '確認用', memo: '最初', tags: [scope.tag] });
  assert.deepEqual(await receiveMcpRequests(), { applied: 1, waiting: 0 });
  const card = async () => (await listPosts()).find((p) => p.url === url)!;
  const { id } = await card();
  t.after(() => removePosts([id]));
  const tag = offer({ op: 'tags', id, base: (await card()).updatedAt, tags: ['旅'] });
  assert.equal((await receiveMcpRequests())?.applied, 1);
  assert.ok((await card()).tags.includes('旅'));
  const append = offer({ op: 'append', id, base: (await card()).updatedAt, memo: '続き' });
  const replies = await Promise.all([receiveMcpRequests(), receiveMcpRequests()]);
  assert.equal(replies[0]!.applied + replies[1]!.applied, 1);
  assert.equal((await card()).memo, '最初\n\n続き');
  const replace = offer({ op: 'replace', id, base: (await card()).updatedAt, memo: '書き直し' });
  assert.deepEqual(await receiveMcpRequests(), { applied: 0, waiting: 1 });
  assert.equal(
    await decideMcpRequest(head.key, { ...replace, createdAt: '2020-01-01T00:00:00Z' }, true),
    'conflict',
  );
  assert.equal((await card()).memo, '最初\n\n続き');
  assert.equal(await decideMcpRequest(head.key, replace, true), 'applied');
  assert.equal((await card()).memo, '書き直し');
  assert.equal(await undoMcpChanges([replace, append, tag].map((v) => v.requestId)), 3);
  assert.equal((await card()).memo, '最初');
  assert.ok(!(await card()).tags.includes('旅'));
  assert.deepEqual(await inspectInbox(), []);
  await updateAnnotations(id, { memo: '手で編集' });
  assert.equal(await undoMcpChanges([created.requestId]), 0);
  assert.equal((await card()).memo, '手で編集');
  assert.ok((await mcpHistory()).some((row) => row.requestId === created.requestId));
  await stopInbox(head.key);
  assert.equal(await receiveMcpRequests(), undefined);
});

test('許可中の作品に届いたメモ置換依頼は、許可を取り消した後に承認できない', async (t) => {
  mockHandles(t);
  const source = new Destination();
  const inbox = new Destination();
  const card = await saveBookmark(
    { ...draft, url: 'https://www.pixiv.net/artworks/987654', tags: [scope.tag] },
    'new',
  );
  t.after(() => removePosts([card.id]));
  const state = await startMcpExport(source.handle, { ...scope, memos: true, phixiv: true });
  await setupInbox(inbox.handle, ['replace'], false);
  const granted = await setLocalArtworkGrant(state.revision, card, true);
  const { key } = JSON.parse(await inbox.file.text());
  const edit = parseMcpRequest({
    requestId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    op: 'replace',
    id: card.id,
    base: card.updatedAt,
    memo: '共有許可後の依頼',
  });
  inbox.file = new File([inbox.file, JSON.stringify(edit) + '\n'], inbox.name);
  assert.deepEqual(await inspectInbox(), [edit]);
  await setLocalArtworkGrant(granted.revision, card, false);
  assert.equal(await decideMcpRequest(key, edit, true), 'conflict');
  assert.equal((await listPosts()).find((v) => v.id === card.id)?.memo, draft.memo);
  assert.equal(await decideMcpRequest(key, edit, false), 'dismissed');
});

test('AI受信箱は失効した依頼、共有していないカード、重複URL、権限外の操作を反映しない', async (t) => {
  mockHandles(t);
  const source = new Destination(),
    box = new Destination();
  const card = await saveBookmark({ ...draft, url: 'https://inbox-fixture.example/hidden' });
  t.after(() => removePosts([card.id]));
  await startMcpExport(source.handle, scope);
  await assert.rejects(setupInbox(box.handle, ['replace'], true));
  // @ts-expect-error 外部入力が型の境界を越えてもクラウド限定の許可を受け付けない。
  await assert.rejects(setupInbox(box.handle, ['check'], true));
  await setupInbox(box.handle, ['append', 'bookmark'], true);
  const head = JSON.parse(await box.file.text());
  const edits = [
    { op: 'append', id: card.id, base: card.updatedAt, memo: '共有範囲外' },
    { op: 'bookmark', url: card.url, title: '重複' },
    { op: 'note', memo: '許可していない操作' },
  ].map((row) =>
    parseMcpRequest({ requestId: crypto.randomUUID(), createdAt: new Date().toISOString(), ...row }),
  );
  box.file = new File([box.file, ...edits.map((v) => JSON.stringify(v) + '\n')], box.name);
  assert.deepEqual(await receiveMcpRequests(), { applied: 0, waiting: 3 });
  await updateTags([card.id], [scope.tag]);
  for (const row of edits) {
    assert.equal(await decideMcpRequest(head.key, row, true), 'conflict');
    assert.equal(await decideMcpRequest(head.key, row, false), 'dismissed');
  }
  assert.deepEqual(await inspectInbox(), []);
  assert.equal((await listPosts()).find((v) => v.id === card.id)?.memo, draft.memo);
  await stopMcpExport();
  assert.equal(await decideMcpRequest(head.key, edits[0], true), 'conflict');
});

test('受信箱の一括承認は選択した追加・追記だけを反映し、置換、競合、差し替えは残す', async (t) => {
  mockHandles(t);
  const source = new Destination();
  const box = new Destination();
  const { id } = await saveBookmark({ ...draft, url: 'https://inbox-fixture.example/batch' });
  const current = async () => (await listPosts()).find((row) => row.id === id)!;
  const notes = async () => (await listPosts()).filter((post) => post.memo?.startsWith('一括試験用'));
  t.after(async () => removePosts([id, ...(await notes()).map((post) => post.id)]));
  await updateTags([id], [scope.tag]);
  const base = (await current()).updatedAt;
  await startMcpExport(source.handle, { ...scope, memos: true });
  await setupInbox(box.handle, ['note', 'tags', 'append', 'replace'], false);
  const header = await box.file.text();
  const { key } = JSON.parse(header);
  const offer = (fields: object) =>
    parseMcpRequest({ requestId: crypto.randomUUID(), createdAt: new Date().toISOString(), ...fields });
  const replace = offer({ op: 'replace', id, base, memo: '置換は個別確認' });
  const append = offer({ op: 'append', id, base, memo: '追記' });
  const tags = offer({ op: 'tags', id, base, tags: ['追記で版が変わる'] });
  const changed = offer({ op: 'note', memo: '一括試験用の差し替え前' });
  const denied = offer({ op: 'bookmark', url: 'https://inbox-fixture.example/denied' });
  const note = offer({ op: 'note', memo: '一括試験用の新しいメモ' });
  const unselected = offer({ op: 'note', memo: '一括試験用の未選択メモ' });
  const file = (rows: object[]) => new File([header, ...rows.map((v) => JSON.stringify(v) + '\n')], box.name);
  box.file = file([replace, append, tags, changed, denied, note, unselected]);
  const shown = (await inspectInbox()).slice(0, 6);
  const newer = { ...changed, memo: '一括試験用の差し替え後' };
  box.file = file([replace, append, tags, newer, denied, note, unselected]);
  const read = t.mock.method(box, 'getFile');
  const progress: number[] = [];
  const action = approveInboxBatch(key, shown, (done, total) => progress.push(total - done));
  shown.push(unselected);
  assert.deepEqual(await action, { applied: 2, skipped: 4, interrupted: false });
  assert.equal(read.mock.callCount(), 1);
  assert.deepEqual(progress, [5, 4, 3, 2, 1, 0]);
  assert.equal((await current()).memo, draft.memo + '\n\n追記');
  assert.deepEqual(
    (await notes()).map((post) => post.memo),
    ['一括試験用の新しいメモ'],
  );
  assert.deepEqual(await inspectInbox(), [replace, tags, newer, denied, unselected]);
  const interrupted = { applied: 0, skipped: 0, interrupted: true };
  assert.deepEqual(await approveInboxBatch('旧受信箱', [unselected]), interrupted);
  assert.deepEqual(await approveInboxBatch(key, Array(31).fill(unselected)), interrupted);
  source.granted = false;
  assert.deepEqual(await approveInboxBatch(key, [unselected]), interrupted);
  assert.equal((await notes()).length, 1);
});
