import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { createBookmark } from '../src/lib/bookmark';
import { markdownReferences, markdownScript, renderMarkdown } from '../src/lib/markdown';
import { exportMarkdown } from '../src/lib/markdown-export';
import { cardLink, markdownLinks } from '../src/lib/markdown-links';
import { sharedCard } from '../src/lib/mcp-scope';
import { createNote } from '../src/lib/note';
import { noteBacklinks, noteOutgoing } from '../src/lib/note-backlinks';
import { readNoteLinks } from '../src/lib/note-bindings';
import { noteDirectory } from '../src/lib/note-directory';
import { decodePack, encodePack, groupOf } from '../src/lib/packed-format';
import { removePosts, saveBookmark, saveNote, validatedRecord } from '../src/lib/repository';
import type { Favorite, Post } from '../src/lib/types';

const sample: Post = {
  kind: 'post',
  id: '2345678901234567890',
  url: 'https://x.com/sample/status/2345678901234567890',
  savedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  text: '非公開の感想',
  author: { name: '喫茶店', handle: 'sample' },
  source: 'manual',
  postedAt: null,
  links: [],
  media: [],
  tags: [],
};

test('カード参照はメモ・記事・SNS・ファイルを区別し、本文と被リンクとリンク一覧で一致する', async () => {
  const note = await createNote({ title: '喫茶店', memo: 'メモ' });
  const page = await createBookmark({ title: '喫茶店', text: '', url: 'https://example.org/' });
  const file = await createBookmark({
    title: '地図',
    text: '',
    url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
    file: { name: '地図.pdf', size: 34, modified: 3 },
  });
  const targets: Favorite[] = [note, page, sample, file];
  const source = await createNote({ title: '行程表', memo: targets.map(cardLink).join(' ') });
  source.memo += ' [[喫茶店]] ' + cardLink(source);
  const posts = [...targets, source];
  const index = markdownLinks(posts);
  assert.equal(index({}, '喫茶店', 'wiki'), note);
  assert.deepEqual(noteOutgoing(source, index), targets);
  const incoming = noteBacklinks(posts, index);
  for (const item of targets) assert.deepEqual(incoming.get(item.id), [source]);
  assert.equal(incoming.has(source.id), false);
  const directory = noteDirectory(posts);
  assert.deepEqual(
    directory.linked.map((r) => r.destination),
    targets,
  );
  assert.deepEqual(directory.missing, []);
  assert.deepEqual(
    directory.noOutgoing.map((r) => r.source),
    [note],
  );
  assert.deepEqual(
    directory.noIncoming.map((r) => r.source),
    [source],
  );
});

test('保存し直した同じURL、別の一覧、ゴミ箱、完全削除、重複時には誤った参照先を開かない', async () => {
  const original = cardLink(sample);
  // カード参照は本文に残るため、後の版で文字列の作り方を変えない。
  assert.equal(original, '[[truefav-card:905384fd948ba31d]]');
  const target = original.slice(2, -2);
  const newCopy = { ...sample, savedAt: '2026-02-01T00:00:00.000Z' };
  const trashed = { ...sample, trashedAt: sample.updatedAt };
  const removed = { ...sample, deletedAt: sample.updatedAt };
  assert.equal(cardLink(trashed), '');
  assert.equal(cardLink(removed), '');
  assert.notEqual(cardLink(newCopy), original);
  const source = await createNote({ title: '旅', memo: original });
  for (const candidates of [[], [trashed], [removed], [newCopy]]) {
    const cards = [source, ...candidates];
    assert.equal(markdownLinks(cards)(source, target, 'wiki'), undefined);
    assert.equal(noteDirectory(cards).missing[0].missing, 'unavailable');
    assert.equal(noteBacklinks(cards).size, 0);
  }
  assert.equal(noteDirectory([source, sample, { ...sample }]).missing[0].missing, 'ambiguous');
  assert.equal(markdownLinks([source, sample])(source, target, 'wiki'), sample);
});

test('プレビューと単独HTMLで改題を表示し、明示した別名は維持する。画像・コード・不正なリンクは対象外', async (t) => {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  const document = window.document as unknown as Document;
  const offline = runInNewContext(
    markdownScript +
      '\nconst __name = fn => fn; ({ renderMarkdown, markdownLinks: (' +
      markdownLinks +
      ') })',
    { document },
  ) as { renderMarkdown: typeof renderMarkdown; markdownLinks: typeof markdownLinks };
  const page = await createBookmark({ title: '旧題', text: '', url: 'https://example.org/card-test' });
  const link = cardLink(page);
  const target = link.slice(2, -2);
  const alias = '[[' + target + '|しおり]]';
  const memo = [
    link,
    alias,
    '!' + link,
    '`' + link + '`',
    '[外部](' + target + ')',
    '[[truefav-card:bad]]',
  ].join(' ');
  const current = { ...page, title: '新しい題名', updatedAt: '2026-10-01T12:30:00.000Z' };
  assert.equal(cardLink(current), link);
  assert.deepEqual(
    markdownReferences(memo).map((r) => r.target),
    [target, target],
  );
  for (const renderer of [{ renderMarkdown, markdownLinks }, offline]) {
    const lookup = renderer.markdownLinks([current]);
    const clicks: string[] = [];
    const body = renderer.renderMarkdown(memo, {
      document,
      resolveLink(target, kind) {
        const { note, label } = lookup.details({}, target, kind);
        if (note) return { label, open: () => clicks.push(note.id) };
      },
    });
    const buttons = Array.from(body.querySelectorAll('button'));
    assert.deepEqual(
      buttons.map((b) => b.textContent),
      ['新しい題名', 'しおり'],
    );
    buttons.forEach((b) => b.click());
    assert.deepEqual(clicks, [page.id, page.id]);
    assert.equal(body.querySelector('img, a'), null);
  }
});

test('本文のみでカード参照を同期・復元し、通常のメモは従来の束縛を維持する。共有時に参照先を含めない', async (t) => {
  const page = await saveBookmark(
    {
      url: 'https://example.org/card-binding',
      title: '注釈のある記事',
      text: '',
      memo: '非公開のメモ',
    },
    'new',
  );
  const note = await saveNote({ title: '参照のテスト', memo: '本文' });
  const memo = cardLink(page) + ' [[参照のテスト]]';
  const source = await saveNote({ title: '旅行の準備', memo });
  t.after(() => removePosts([source.id, page.id, note.id]));
  assert.deepEqual(
    source.noteLinks?.map((link) => link.id),
    [note.id],
  );
  assert.equal(
    readNoteLinks([{ kind: 'wiki', target: cardLink(page).slice(2, -2), id: note.id }], memo),
    undefined,
  );
  const shared = sharedCard(source, { memos: true, images: false });
  assert.ok(shared);
  for (const value of [page.id, page.title, page.url, page.memo!])
    assert.ok(!JSON.stringify(shared).includes(value));
  const name = groupOf(source.id);
  const pack = await encodePack(name, [await validatedRecord(source)], new Map());
  const restored = (await decodePack(name, pack.text)).records.get(source.id)!;
  assert.deepEqual(noteOutgoing(restored, markdownLinks([restored, note, page])), [page, note]);
  const exported = await exportMarkdown([restored, note, page], async () => ({ images: [] }));
  assert.ok((await exported!.file.text()).includes('[[注釈のある記事]] [[参照のテスト]]'));
});
