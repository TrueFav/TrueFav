import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { articleDigest, prepareArticle } from '../src/lib/article-search';
import { backupState, enableBackups, recoveryFile, runAutoBackup } from '../src/lib/auto-backup';
import { backupBlob, restoreBackup, verifyBackup } from '../src/lib/backup';
import {
  isDifferenceList,
  reviewWebCopy,
  verifyExtensionCopy,
  type CleanupProof,
  type Difference,
} from '../src/lib/handoff-cleanup';
import { commitWrites, request } from '../src/lib/indexed-db';
import { listCardPins, readPinState, setCardPin } from '../src/lib/pins';
import { memoRevisionPrefix, memoRevisions } from '../src/lib/memo-revisions';
import {
  articleSnapshot,
  CARD_VERSIONS_KEY,
  commitArticleSync,
  countPending,
  getMeta,
  handoffTransaction,
  LAST_SYNC_KEY,
  listRecords,
  markSynced,
  removePosts,
  saveBookmark,
  saveNote,
  setMeta,
} from '../src/lib/repository';
import { CREDENTIALS_KEY } from '../src/lib/sync';
import { preferredLibraryKey } from '../src/lib/launcher-protocol';
import { LAST_HANDOFF_CLEANUP_KEY } from '../src/lib/web-auth';
import { attached } from './image-fixture';
import { recentCardsKey } from '../src/lib/recent-cards';
import { draftKey } from '../src/lib/memo-drafts';
import { changeReadingCopy } from '../src/lib/reading-copy';

const salt = 'handoff-test';
const article = { text: '湖畔の夕日を撮影する。'.repeat(320), truncated: true };
const signal = new AbortController().signal;
const review = (proof?: CleanupProof) => reviewWebCopy(salt, proof, async () => true, signal);

// Web版と拡張版は別の保存領域。テスト用のメモリ内で、書き出し後に空のDBと入れ替える。
async function reset() {
  assert.equal(indexedDB, memory);
  for (const name of ['truefav', 'truefav-recovery', 'remotestorage'])
    await request(memory.deleteDatabase(name));
}

async function fixture(t: TestContext) {
  await reset();
  t.after(reset);
  const local: Record<string, string> = {};
  Object.defineProperties(local, {
    getItem: { value: (key: string) => local[key] ?? null },
    setItem: { value: (key: string, value: string) => (local[key] = value) },
    removeItem: { value: (key: string) => delete local[key] },
  });
  const locks = {
    request: async (name: string, _options: LockOptions, run: LockGrantedCallback<unknown>) =>
      run({ name, mode: 'exclusive' }),
  };
  for (const [name, value] of Object.entries({ localStorage: local, navigator: { locks } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  t.after(() => assert.equal(network.mock.callCount(), 0));
  return saveBookmark(
    {
      url: 'https://handoff.example/article',
      title: '撮影予定',
      text: '持ち物',
      memo: '三脚を忘れずに',
      tags: ['湖畔', '夕方'],
      attachments: attached(),
    },
    'new',
    article,
  );
}

async function matches(cards: string[], key = salt) {
  let result: boolean | undefined;
  await verifyExtensionCopy(
    key,
    cards,
    async (ok) => {
      result = ok;
    },
    signal,
  );
  return result;
}

test('容量解放は端末の控えと有効な下書きを守り、期限切れの下書き・画像・閲覧履歴だけは最終確認後に片付ける', async (t) => {
  const card = await fixture(t);
  const proof = await review();
  const copy = await changeReadingCopy(card, undefined, { article });
  await assert.rejects(review(proof), { issue: 'offline' });
  await changeReadingCopy(card, copy!.revision);
  const draft = { revision: 'test', memo: 'まだ編集中' };
  await setMeta(draftKey('new-note'), draft);
  await assert.rejects(review(proof), { issue: 'draft' });
  await setMeta(draftKey('new-note'), { ...draft, expires: Date.now() - 1 });
  await setMeta('memo-draft-images:new-note', attached());
  await setMeta(recentCardsKey, { generation: 'one', entries: [] });
  const ready = await review();
  assert(await getMeta(draftKey('new-note')));
  await review(ready);
  for (const key of [draftKey('new-note'), 'memo-draft-images:new-note', recentCardsKey])
    assert.equal(await getMeta(key), undefined);
});

test('圧縮本文と添付画像を含むJSONLの復元後、拡張版だけのカードがあっても元の全件を照合する', async (t) => {
  const post = await fixture(t);
  const { file } = await backupBlob();
  const proof = await review();
  assert.equal(proof.articles, 1);
  assert.equal(proof.cards.length, 1);
  assert.equal(await countPending(), 1);
  assert.doesNotMatch(JSON.stringify(proof), /湖畔|三脚|handoff\.example/);
  await reset();
  await restoreBackup(file);
  await saveNote({ memo: '拡張版にだけ保存' });
  // 圧縮方法だけが違っても、同じ本文として照合する。
  await setMeta('article-body:' + post.id, article.text);
  assert.equal(await matches(proof.cards), true);
  assert.equal(await matches(proof.cards, 'other-session'), false);
  assert.equal(await matches([]), false);
  assert.equal(await matches([...proof.cards, ...proof.cards]), false);
});

test('容量解放は未転送のピンと解除記録を残し、カードを戻したときに反映する', async (t) => {
  const article = await fixture(t);
  const note = await saveNote({ memo: '後からピン留め' });
  const { file } = await backupBlob();
  const proof = await review();

  // 旧版へのコピー後や照合後のピン変更はカード本文の照合では検知できない。
  await setCardPin(article.id, true);
  await setCardPin(article.id, false);
  await setCardPin(note.id, true);
  const pins = await readPinState();
  assert.equal(pins.cards.length, 2);
  await review(proof);
  assert.deepEqual(await listRecords(), []);
  assert.equal(await getMeta('article-body:' + article.id), undefined);
  assert.deepEqual(await readPinState(), pins);

  await restoreBackup(file);
  assert.deepEqual(await listCardPins(), [note.id]);
  assert.deepEqual(await readPinState(), pins);
});

test('旧版と照合するときは不一致の位置だけを返し、見出しを照合値に含めない', async (t) => {
  await fixture(t);
  await saveNote({ memo: '無題メモの判別用テキスト' });
  const source = await reviewWebCopy(
    salt,
    undefined,
    async (cards, labels) => {
      assert.equal(labels.length, 2);
      assert.ok(labels.some((line) => line.includes('無題メモの判別用テキスト')));
      assert.ok(labels.some((line) => line.includes('撮影予定')));
      assert.ok(cards.every((hash) => /^[a-f0-9]{64}$/.test(hash)));
      return true;
    },
    signal,
  );
  assert.doesNotMatch(JSON.stringify(source), /無題メモ|撮影予定/);
  await verifyExtensionCopy(
    salt,
    ['a'.repeat(64), ...source.cards, 'b'.repeat(64)],
    async (yes, missing, ready) => {
      assert.equal(yes, false);
      assert.deepEqual(missing, [0, 3]);
      assert.equal(ready, false);
    },
    signal,
  );
});

async function webDetails(proof: CleanupProof, key = salt, positions = proof.cards.map((_, i) => i)) {
  const batches: string[][][] = [];
  await assert.rejects(
    reviewWebCopy(
      key,
      proof,
      async () => ({
        positions,
        exchange: async (hashes) => {
          batches.push(hashes);
        },
      }),
      signal,
    ),
    { issue: 'mismatch' },
  );
  return batches;
}

async function extensionDetails(proof: CleanupProof, batches: string[][][]) {
  let offset = 0;
  const out: Difference[][] = [];
  await verifyExtensionCopy(
    salt,
    proof.cards,
    async (yes, missing) => {
      assert.equal(yes, false);
      assert.equal(missing.length, batches.flat().length);
      return { receive: async () => batches[offset++], send: (changes) => out.push(...changes) };
    },
    signal,
  );
  assert.equal(offset, batches.length);
  return out;
}

test('差異の説明は照合ごとに異なる値だけを使い、最終確認で不一致なら削除しない', async (t) => {
  const post = await fixture(t);
  const proof = await review();
  const before = await webDetails(proof);
  const other = await webDetails(
    await reviewWebCopy('new-session', undefined, async () => true, signal),
    'new-session',
  );
  assert.equal(before.length, 1);
  assert.equal(before[0][0].length, 8);
  for (const [i, hash] of before[0][0].entries()) {
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.notEqual(hash, other[0][0][i]);
  }
  assert.deepEqual(await listRecords(), [post]);
  assert.equal(localStorage.getItem(preferredLibraryKey), null);
  await assert.rejects(
    reviewWebCopy(salt, proof, async () => false, signal),
    { issue: 'mismatch' },
  );

  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').put({
      ...post,
      memo: '拡張版だけのメモ',
      tags: [],
      title: '別名',
      attachments: undefined,
      authorOverride: '変更',
      updatedAt: '2030-01-01T00:00:00Z',
    });
  });
  const version = (await articleSnapshot()).get(post.id)!;
  const next = await prepareArticle(post.id, { ...article, text: article.text.replace('夕日', '朝日') });
  assert.ok(await commitArticleSync(version, { ...version, digest: next.digest }, next));
  assert.deepEqual(await extensionDetails(proof, before), [
    ['memo', 'tags', 'images', 'text', 'article', 'time', 'other'],
  ]);
  await reset();
  assert.deepEqual(await extensionDetails(proof, before), [['missing']]);
  await assert.rejects(extensionDetails(proof, [[['bad']]]), { issue: 'mismatch' });
});

test('不一致のカードだけを複数回に分け、拡張版に存在しないカードと日時だけ異なるカードを区別する', async (t) => {
  const post = await fixture(t);
  const edits = await Promise.all(Array.from({ length: 22 }, (_, i) => saveNote({ memo: '架空の予定' + i })));
  const proof = await review();
  const cards = (await listRecords()).sort((a, b) => indexedDB.cmp(a.id, b.id));
  const positions = cards.flatMap((p, i) => (p.id === post.id ? [] : [i]));
  const batches = await webDetails(proof, salt, positions);
  assert.ok(batches.length > 1);
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    const posts = tx.objectStore('posts');
    for (const item of edits) posts.put({ ...item, updatedAt: '2030-01-01T00:00:00Z' });
    posts.put({ ...edits[0], trashedAt: '2030-01-01T00:00:00Z' });
  });
  assert.deepEqual(
    await extensionDetails(proof, batches),
    positions.map((i) => (cards[i].id === edits[0].id ? ['missing'] : ['time'])),
  );
});

test('差異の説明に任意の内容や不正な項目の組み合わせを受け付けない', () => {
  for (const value of [
    null,
    [],
    ['note', 'memo'],
    ['memo', 'memo'],
    ['missing', 'tags'],
    ['<img>'],
    Array(1),
  ])
    assert.equal(isDifferenceList(value), false);
  assert.ok(isDifferenceList(['missing']));
  assert.ok(isDifferenceList(['tags', 'article']));
});

test('拡張版ではカードと本文の両方が現在のアカウントに同期できた場合だけ警告を省略できる', async (t) => {
  const post = await fixture(t);
  const { cards } = await review();
  const check = async (ready: boolean) =>
    verifyExtensionCopy(
      salt,
      cards,
      async (yes, missing, syncReady) => {
        assert.equal(yes, true);
        assert.deepEqual(missing, []);
        assert.equal(syncReady, ready);
      },
      signal,
    );
  await check(false);
  const credentials = { provider: 'dropbox', address: 'mock@example.invalid', clientId: 'fixture' };
  await setMeta(CREDENTIALS_KEY, credentials);
  await setMeta(LAST_SYNC_KEY, post.updatedAt);
  await check(false);
  await markSynced(post.id, post.updatedAt);
  await check(false);
  const version = (await articleSnapshot()).get(post.id)!;
  const account = await articleDigest(
    JSON.stringify(['dropbox', credentials.address, credentials.clientId]),
    false,
  );
  assert.ok(await commitArticleSync(version, { ...version, confirmed: { account, etag: 'ok' } }));
  await check(true);
  await setMeta(CREDENTIALS_KEY, { ...credentials, address: 'other@example.invalid' });
  await check(false);
});

test('カードの日時が変わらなくても、添付画像の順序が変わったときは整理しない', async (t) => {
  const post = await fixture(t);
  const proof = await review();
  const attachments = attached();
  attachments.images.reverse();
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').put({ ...post, attachments });
  });
  assert.equal(await matches(proof.cards), false);
  await assert.rejects(review(proof), { issue: 'changed' });
  assert.deepEqual((await listRecords())[0].attachments, attachments);
});

test('同じ長さ・日時でも本文の差し替えを検出し、版と本文が食い違うときも整理しない', async (t) => {
  const post = await fixture(t);
  const proof = await review();
  const old = (await articleSnapshot()).get(post.id)!;
  const next = await prepareArticle(post.id, { ...article, text: article.text.replace('夕日', '朝日') });
  assert.ok(await commitArticleSync(old, { ...old, digest: next.digest }, next));
  assert.equal(await matches(proof.cards), false);
  await assert.rejects(review(proof), { issue: 'changed' });
  await setMeta('article-body:' + post.id, article.text);
  await assert.rejects(review(), { issue: 'mismatch' });
  assert.deepEqual(await listRecords(), [post]);
});

test('確認後にAI共有の設定や旧版の原本が見つかったら、どちらも手放さない', async (t) => {
  const post = await fixture(t);
  const proof = await review();
  for (const key of ['truefav-mcp-remote', 'truefav-mcp-export']) {
    const paused = { state: { paused: true } };
    await setMeta(key, paused);
    await assert.rejects(review(proof), { issue: 'sharing' });
    assert.deepEqual(await getMeta(key), paused);
    await setMeta(key, undefined);
  }
  const key = 'local-file:' + post.id;
  await setMeta(key, new Blob(['original']));
  await assert.rejects(review(proof), { issue: 'original' });
  assert.equal(await (await getMeta<Blob>(key))?.text(), 'original');
  assert.deepEqual(await listRecords(), [post]);
});

test('確認後に増えた削除の送信待ちを、コピー済みのカードと一緒に消さない', async (t) => {
  await fixture(t);
  const proof = await review();
  const note = await saveNote({ memo: '削除するメモ' });
  await removePosts([note.id]);
  assert.equal(await countPending(), 2);
  await assert.rejects(review(proof), { issue: 'changed' });
  assert.equal(await countPending(), 2);
  assert.ok((await listRecords()).find((item) => item.id === note.id)?.deletedAt);
});

test('容量解放前の比較・中断ではメモの履歴を保持し、確定したらこの一覧からのみ消す', async (t) => {
  await fixture(t);
  const before = await saveNote({ memo: '最初のメモ' });
  const note = await saveNote({ memo: '引き継ぐメモ' }, before);
  const proof = await review();
  await assert.rejects(
    reviewWebCopy(salt, proof, async () => false, signal),
    { issue: 'mismatch' },
  );
  assert.equal((await memoRevisions(note))[0].memo, before.memo);
  await review(proof);
  assert.equal(await getMeta(memoRevisionPrefix + note.id), undefined);
});

test('クラウド未接続で完全削除した記録は維持し、新しい削除を同期キューに追加しない', async (t) => {
  const post = await fixture(t);
  const note = await saveNote({ memo: '引き継ぐメモ' });
  await removePosts([post.id]);
  const records = (await listRecords()).filter((row) => row.id !== note.id);
  const marker = (await articleSnapshot()).get(post.id);
  assert.equal(marker?.digest, null);
  const proof = await review();
  assert.equal(proof.cards.length, 1);
  await review(proof);
  assert.deepEqual(await listRecords(), records);
  assert.deepEqual((await articleSnapshot()).get(post.id), marker);
  assert.equal(await countPending(), 1);
});

test('照合した後に別のクラウドへ接続されていたら解除しない', async (t) => {
  await fixture(t);
  const post = await saveNote({ memo: '引き継ぐメモ' });
  for (const item of await listRecords()) await markSynced(item.id, item.updatedAt);
  const credentials = { provider: 'dropbox', address: 'one@example.invalid', clientId: 'fixture' };
  await setMeta(CREDENTIALS_KEY, credentials);
  await setMeta(LAST_SYNC_KEY, post.updatedAt);
  const version = [...(await articleSnapshot()).values()][0];
  const confirmed = {
    account: await articleDigest(
      JSON.stringify(['dropbox', credentials.address, credentials.clientId]),
      false,
    ),
    etag: 'etag',
  };
  assert.ok(await commitArticleSync(version, { ...version, confirmed }));
  const proof = await review();
  const next = { ...credentials, address: 'two@example.invalid' };
  await setMeta(CREDENTIALS_KEY, next);
  await assert.rejects(review(proof), { issue: 'pending' });
  assert.deepEqual(await getMeta(CREDENTIALS_KEY), next);
  assert.equal((await listRecords()).length, 2);
});

test('同期済みカードの未送信の本文を保護し、照合後も設定と復元用バックアップを残す', async (t) => {
  const post = await fixture(t);
  const credentials = {
    provider: 'googledrive',
    token: 'fixture',
    address: 'fixture@example.invalid',
    clientId: 'fixture-client',
  };
  await setMeta(CREDENTIALS_KEY, credentials);
  await setMeta(LAST_SYNC_KEY, post.updatedAt);
  await markSynced(post.id, post.updatedAt);
  await assert.rejects(review(), { issue: 'pending' });
  const version = (await articleSnapshot()).get(post.id)!;
  const { provider, address, clientId } = credentials;
  const account = await articleDigest(JSON.stringify([provider, address, clientId]), false);
  const confirmed = { account, etag: 'test' };
  assert.ok(await commitArticleSync(version, { ...version, confirmed }));
  const keep = {
    settings: { domainTags: false },
    'article-revisit-origins': ['https://handoff.example'],
    'truefav-actions:https://x.com': ['like'],
    'unknown-key': '保持',
  };
  for (const [key, value] of Object.entries(keep)) await setMeta(key, value);
  const remove = ['file-cache:', 'file-cache-digest:', 'local-file-digest:'].map(
    (prefix) => prefix + post.id,
  );
  remove.push('local-file-digests-ready', 'truefav-mcp-history', CARD_VERSIONS_KEY);
  for (const key of remove) await setMeta(key, true);
  await enableBackups(true);
  const recovery = await runAutoBackup(true);
  const proof = await review();
  assert.ok(proof.connected);
  assert.doesNotMatch(JSON.stringify(proof), /fixture/);
  await review(proof);
  assert.ok(await getMeta(LAST_HANDOFF_CLEANUP_KEY));
  assert.equal(localStorage.getItem(preferredLibraryKey), 'extension');
  assert.deepEqual(await listRecords(), []);
  for (const prefix of ['article-index:', 'article-version:', 'article-body:']) remove.push(prefix + post.id);
  for (const key of [...remove, CREDENTIALS_KEY, LAST_SYNC_KEY]) assert.equal(await getMeta(key), undefined);
  for (const [key, value] of Object.entries(keep)) assert.deepEqual(await getMeta(key), value);
  assert.deepEqual(await backupState(), recovery);
  const copy = await recoveryFile(recovery.history[0]);
  assert.equal((await verifyBackup(copy)).articles, 1);
});

test('相手の拒否・中断・書き込みの取り消しでカードと本文と同期待ちの一部だけが消えない', async (t) => {
  const post = await fixture(t);
  const proof = await review();
  await assert.rejects(
    reviewWebCopy(salt, proof, async () => false, signal),
    { issue: 'mismatch' },
  );
  const abort = new AbortController();
  await assert.rejects(
    reviewWebCopy(
      salt,
      proof,
      async () => {
        abort.abort();
        return true;
      },
      abort.signal,
    ),
    { name: 'AbortError' },
  );
  const clear = IDBObjectStore.prototype.clear;
  localStorage.setItem(preferredLibraryKey, 'web');
  let aborted = false;
  t.mock.method(IDBObjectStore.prototype, 'clear', function (this: IDBObjectStore) {
    const deletion = clear.call(this);
    if (this.name === 'posts')
      deletion.onsuccess = () => {
        aborted = true;
        this.transaction.abort();
      };
    return deletion;
  });
  await assert.rejects(review(proof));
  assert.equal(aborted, true);
  assert.equal(localStorage.getItem(preferredLibraryKey), 'web');
  assert.equal(await getMeta(LAST_HANDOFF_CLEANUP_KEY), undefined);
  assert.deepEqual(await review(), proof);
  assert.deepEqual(await listRecords(), [post]);
  assert.equal(await countPending(), 1);
});
