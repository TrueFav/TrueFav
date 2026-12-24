import { strict as assert } from 'node:assert';
import test from 'node:test';
import { askLibrary, isLibrarySession, profileLinks, serveProfileSearch } from '../src/lib/profile-search';
import { detailTarget } from '../src/lib/card-detail-target';
import { detailVisit, isDetailVisit, type DetailVisit } from '../src/lib/library-visit';
import { deliverCapture, listenForCaptures } from '../src/lib/profile-capture';
import type { Bookmark } from '../src/lib/types';

const a = () => ({ id: crypto.randomUUID(), session: crypto.randomUUID(), name: 'Study' });
const stamp = '2026-12-01T00:00:00.000Z';
const cards: Bookmark[] = Array.from({ length: 52 }, (_, i) => ({
  id: 'hidden-' + i,
  kind: 'bookmark',
  title: 'Library ' + i,
  url: 'https://fixture.example/' + i,
  tags: ['topic'],
  memo: 'secret needle',
  text: 'snippet',
  savedAt: stamp,
  updatedAt: stamp,
}));
const query = { text: 'needle', mode: 'all' } as const;
test('クイック候補は選んだ一覧の中で本文を照合し、表示するURLとタイトルだけを返す', () => {
  const result = profileLinks([...cards, { ...cards[2], id: 'deleted', trashedAt: stamp }], query);
  assert.equal(result.links.length, 6);
  assert.equal(result.total, 52);
  assert.deepEqual(result.tags, []);
  assert.doesNotMatch(JSON.stringify(result), /hidden-|secret|topic|snippet/);
  const side = profileLinks(cards, { ...query, page: 1, tag: 'topic' });
  assert.equal(side.links.length, 2);
  assert.deepEqual(side.tags, ['topic']);
  assert.equal(profileLinks(cards, { ...query, page: 0, mode: 'social' }).total, 0);
});
test('追加プロファイルだけの順序とメモを使い、ロック後のピン留め・メモ表示を断る', async () => {
  const target = a();
  const note = { ...cards[1], url: 'https://notes.truefav.invalid/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
  const rows = [...cards.slice(2), note];
  let open = true;
  const pins = [note.id, cards[11].id];
  const changes: string[] = [];
  const visits: string[] = [];
  const server = serveProfileSearch(
    target,
    () => open,
    async () => rows,
    async (_text, id) => !!id && !!visits.push(id),
    {
      list: async () => pins,
      set: async (id) => {
        changes.push(id);
      },
    },
  );
  try {
    const send = (request: Parameters<typeof askLibrary>[1]) => askLibrary(target, request);
    const quick = await send({ kind: 'query', query });
    assert.equal(quick.results?.links[0].title, cards[11].title);
    assert.doesNotMatch(JSON.stringify(quick), /notes.truefav|hidden-|secret/);
    const panel = await send({ kind: 'query', query: { ...query, page: 0 } });
    assert.equal(panel.results?.links[0].note, true);
    assert.equal(panel.results?.links[1].id, cards[11].id);
    assert.doesNotMatch(JSON.stringify(panel), /notes.truefav|secret/);
    assert.deepEqual(await send({ kind: 'focus', note: note.id }), { ok: true });
    assert.deepEqual(await send({ kind: 'pin', id: cards[3].id, enabled: true }), { ok: true });
    open = false;
    assert.deepEqual(await send({ kind: 'pin', id: cards[4].id, enabled: true }), { ok: false });
    assert.deepEqual(await send({ kind: 'focus', note: note.id }), { ok: false });
    assert.deepEqual(changes, [cards[3].id]);
    assert.deepEqual(visits, [note.id]);
  } finally {
    server.stop();
  }
});
test('詳細は同じカードへの移動だけ許可し、同じURLの再登録やロック後は開かない', async () => {
  const target = a();
  const item = cards[0];
  let active = true;
  let rows = [item];
  const opened: DetailVisit[] = [];
  const server = serveProfileSearch(
    target,
    () => active,
    async () => rows,
    async (_text, _note, detail) => !!detail && !!opened.push(detail),
  );
  try {
    const answer = await askLibrary(target, { kind: 'query', query: { ...query, withDetails: true } });
    const detail = answer.results?.links[0]?.detail;
    assert.ok(detail && isDetailVisit(detail));
    assert.deepEqual(detail, { kind: 'detail', id: item.id, savedAt: stamp });
    assert.doesNotMatch(JSON.stringify(answer), /secret|snippet|topic/);
    const focus = () => askLibrary(target, { kind: 'focus', detail });
    assert.ok((await focus()).ok);
    for (const change of [
      { id: 'other' },
      { savedAt: '2026-12-02T00:00:00.000Z' },
      { trashedAt: stamp },
      { purged: true as const },
      { deletedAt: stamp },
    ]) {
      rows = [{ ...item, ...change }];
      assert.equal(detailTarget(rows, detail), undefined);
      assert.equal((await focus()).ok, false);
    }
    rows = [item];
    active = false;
    assert.equal((await focus()).ok, false);
    assert.deepEqual(opened, [detailVisit(item)]);
    assert.equal(isDetailVisit({ id: item.id, kind: 'detail' }), false);
  } finally {
    server.stop();
  }
});

test('別の一覧を参照せず、ロックされた後に届く検索結果は消す', async () => {
  let open = true;
  const owner = a();
  assert(isLibrarySession(owner));
  assert(!isLibrarySession({ id: owner.id, session: '' }));
  assert(!isLibrarySession(null));
  const one = serveProfileSearch(
    owner,
    () => open,
    async () => {
      open = false;
      return cards;
    },
    async () => true,
  );
  const two = serveProfileSearch(
    a(),
    () => true,
    async () => cards,
    async () => true,
  );
  try {
    assert.equal((await askLibrary(owner, { kind: 'check' })).ok, true);
    assert.deepEqual(await askLibrary(owner, { kind: 'query', query }), { ok: false });
    assert.equal((await askLibrary(owner, { kind: 'focus', text: 'private' })).ok, false);
  } finally {
    one.stop();
    two.stop();
  }
});
test('サイドバーの保存先を開き直したら古い保存要求を受け付けない', async () => {
  const owner = a();
  let saved = 0;
  const stop = listenForCaptures(
    owner.id,
    () => true,
    async () => {
      saved++;
      return 'saved';
    },
    owner,
  );
  const input = { kind: 'bookmark' as const, draft: { title: 'X', url: 'https://example.org/', text: '' } };
  try {
    await assert.rejects(deliverCapture(owner.id, input, false, crypto.randomUUID()));
    assert.equal(saved, 0);
    assert.deepEqual(await deliverCapture(owner.id, input, false, owner.session), {
      routed: 'saved',
      name: 'Study',
    });
    assert.equal(saved, 1);
  } finally {
    stop();
  }
});
