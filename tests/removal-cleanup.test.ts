import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { removeLegacySearchRanking } from '../src/lib/card-local';
import { changeRecentCards, recentCards, recentCardsKey, recordRecentCard } from '../src/lib/recent-cards';
import {
  changeMemoDraft,
  commitMcpRequest,
  getMeta,
  listCardPins,
  listRecords,
  markSynced,
  mcpHistory,
  mergeRemote,
  pendingIds,
  readMemoDraft,
  removePosts,
  setCardPin,
  setMeta,
  undoMcpChanges,
  updateTrash,
} from '../src/lib/repository';
import { deletionMarker } from '../src/lib/validation';

async function card(id: string) {
  const item = (await listRecords()).find((row) => row.id === id);
  assert.ok(item);
  return item;
}

async function localData(id: string) {
  return {
    draft: await readMemoDraft(`card:${id}`),
    pinned: (await listCardPins()).includes(id),
    recent: (await recentCards())?.entries.some((entry) => entry.id === id),
    history: (await mcpHistory()).filter((row) => row.id === id),
  };
}

// テスト群で同じDBを使うので、架空の受信箱と履歴は試験ごとに元に戻す。
async function fixture(t: TestContext) {
  const inbox = 'truefav-mcp-export';
  const history = 'truefav-mcp-history';
  const originals = await Promise.all(
    [inbox, history, recentCardsKey].map(async (name) => ({ name, value: await getMeta(name) })),
  );
  const ids: string[] = [];
  t.after(async () => {
    await removePosts(ids);
    for (const id of ids) await markSynced(id, (await card(id)).updatedAt);
    for (const { name, value } of originals) await setMeta(name, value);
  });
  const key = crypto.randomUUID();
  await setMeta(inbox, {
    state: { tag: '資料', files: false, memos: true },
    inbox: { key, allowed: ['bookmark'], automatic: false, done: [] },
  });
  await changeRecentCards('start');
  async function add() {
    const requestId = crypto.randomUUID();
    const url = 'https://cleanup.example/' + requestId;
    const result = await commitMcpRequest(
      key,
      {
        requestId,
        op: 'bookmark',
        url,
        createdAt: new Date().toISOString(),
        tags: ['資料'],
        memo: '保存済み',
      },
      'approve',
    );
    assert.equal(result, 'applied');
    const { id } = (await mcpHistory())[0];
    ids.push(id);
    await changeMemoDraft(`card:${id}`, undefined, { revision: requestId, memo: '書きかけ' });
    await setCardPin(id, true);
    await recordRecentCard(await card(id));
    const before = await localData(id);
    assert.ok(before.draft && before.pinned && before.recent);
    assert.equal(before.history[0].requestId, requestId);
    return { id, requestId, before };
  }
  const other = await add();
  const target = await add();
  return { ...target, other };
}

test('旧クイック検索の集計だけを破棄し、最近開いたカードや下書き、同期待ちの内容は維持する', async (t) => {
  const { id, before, other } = await fixture(t);
  const legacy = 'truefav:quick-search:ranking';
  await setMeta(legacy, [{ id, count: 3, last: Date.now() }]);
  const pending = await pendingIds();
  await removeLegacySearchRanking();
  assert.equal(await getMeta(legacy), undefined);
  await removeLegacySearchRanking();
  assert.deepEqual(await localData(id), before);
  assert.deepEqual(await localData(other.id), other.before);
  assert.deepEqual(await pendingIds(), pending);
});

for (const source of ['端末', '同期先'] as const) {
  test(
    source + 'からのゴミ箱移動は最近開いたカードから外し、完全削除は対象の下書き・ピン・MCP履歴も消す',
    async (t) => {
      const { id, before, other } = await fixture(t);
      const saved = await card(id);
      const hidden = { ...before, recent: false };
      const later = (stamp: string) => new Date(Date.parse(stamp) + 1000).toISOString();
      if (source === '端末') {
        assert.equal(await updateTrash([saved], 'move'), 1);
      } else {
        const updatedAt = later(saved.updatedAt);
        assert.ok(await mergeRemote({ ...saved, updatedAt, trashedAt: updatedAt }));
      }
      const trashed = await card(id);
      assert.ok(trashed.trashedAt);
      assert.deepEqual(await localData(id), hidden);
      if (source === '端末') assert.equal(await updateTrash([trashed], 'restore'), 1);
      else assert.ok(await mergeRemote({ ...saved, updatedAt: later(trashed.updatedAt) }));
      const restored = await card(id);
      assert.equal(restored.trashedAt, undefined);
      assert.equal(restored.memo, saved.memo);
      assert.deepEqual(await localData(id), hidden);
      await recordRecentCard(restored);
      assert.deepEqual(await localData(id), before);

      if (source === '端末') {
        assert.equal(await updateTrash([restored], 'move'), 1);
        assert.equal(await updateTrash([await card(id)], 'purge'), 1);
      } else {
        assert.ok(await mergeRemote(deletionMarker(restored.kind, id, later(restored.updatedAt))));
      }
      assert.ok((await card(id)).purged);
      assert.equal((await pendingIds()).has(id), source === '端末');
      assert.deepEqual(await localData(id), { draft: undefined, pinned: false, recent: false, history: [] });
      assert.deepEqual(await localData(other.id), other.before);
    },
  );
}

test('MCPの新規保存を取り消したら、ゴミ箱から戻せる情報を保ち、最近開いたカードからは外す', async (t) => {
  const { id, requestId, before, other } = await fixture(t);
  assert.equal(await undoMcpChanges([requestId]), 1);
  assert.ok((await card(id)).trashedAt);
  assert.deepEqual(await localData(id), { ...before, recent: false, history: [] });
  assert.deepEqual(await localData(other.id), other.before);
});
