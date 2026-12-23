import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { markdownScript, renderMarkdown } from '../src/lib/markdown';
import { exportMarkdown } from '../src/lib/markdown-export';
import { markdownLinks } from '../src/lib/markdown-links';
import { createNote } from '../src/lib/note';
import { noteBacklinks } from '../src/lib/note-backlinks';

async function fixture() {
  const note = await createNote({ title: '京都の朝', memo: '# 朝食' });
  note.notePath = '旅/朝.md';
  note.noteAliases = ['行きたい店'];
  const other = await createNote({ title: '予定', memo: '別のメモ' });
  const source = await createNote({
    title: '持ち物',
    memo: '[[予定#朝食]] [[予定#朝食|明日]] [[行きたい店]] [地図](予定.md#朝食)',
  });
  source.noteLinks = [
    { kind: 'wiki', target: '予定#朝食', id: note.id, followTitle: true },
    { kind: 'wiki', target: '行きたい店', id: note.id },
    { kind: 'markdown', target: '予定.md#朝食', id: note.id },
  ];
  return { source, note, other };
}

test('改題後も同じIDへ移動する。表示名の指定・別名・見出しは残し、オフラインでも同じ表示になる', async (t) => {
  const { source, note, other } = await fixture();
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
  for (const renderer of [{ renderMarkdown, markdownLinks }, offline]) {
    const resolve = renderer.markdownLinks([source, note, other]);
    const opened: string[] = [];
    const view = renderer.renderMarkdown(source.memo!, {
      document,
      resolveLink(target, kind) {
        const { note, label } = resolve.details(source, target, kind);
        if (note) return { label, open: () => opened.push(note.id) };
      },
    });
    const buttons = Array.from(view.querySelectorAll('button'));
    assert.deepEqual(
      buttons.map((b) => b.textContent),
      ['京都の朝#朝食', '明日', '行きたい店', '地図'],
    );
    for (const button of buttons) button.click();
    assert.deepEqual(opened, Array(4).fill(note.id));
  }
});

test('参照元は1件だけ数え、削除・ゴミ箱・通常のカード・別の一覧では同名のメモに付け替えない', async () => {
  const { source, note, other } = await fixture();
  const resolve = markdownLinks([note, other]);
  assert.equal(resolve(source, '予定#朝食', 'wiki'), note);
  assert.equal(resolve(source, '予定#朝食', 'markdown'), other);
  assert.equal(resolve(source, '予定#夜', 'wiki'), other);
  assert.equal(resolve({}, '予定#朝食', 'wiki'), other);
  assert.deepEqual(noteBacklinks([source, note, other]), new Map([[note.id, [source]]]));
  assert.equal(noteBacklinks([{ ...source, trashedAt: source.savedAt }, note, other]).size, 0);
  for (const rows of [
    [source, other],
    [source, other, { ...note, trashedAt: note.savedAt }],
    [source, other, { ...note, deletedAt: note.savedAt }],
    [source, other, { ...note, url: 'https://example.org/' }],
  ]) {
    assert.equal(markdownLinks(rows)(source, '予定#朝食', 'wiki'), undefined);
    assert.equal(noteBacklinks(rows).size, 0);
  }
});

test('ZIP内の参照先に新しい表示名を補う。参照先が出力対象外なら同名ファイルへの移動を防ぐ', async () => {
  const { source, note, other } = await fixture();
  const original = source.memo;
  const load = async () => ({ images: [] });
  const zip = await exportMarkdown([source, note, other], load);
  // TrueFavのZIPは無圧縮。元の本文や保存済みのIDに手を加えずに出力する。
  const body = await zip!.file.text();
  assert.ok(body.includes('[[旅/朝#朝食|京都の朝#朝食]] [[旅/朝#朝食|明日]] [[旅/朝|行きたい店]]'));
  assert.ok(body.includes('[地図](' + encodeURI('旅/朝.md') + '#朝食)'));
  assert.ok(!body.includes(note.id));
  const partial = await exportMarkdown([source, other], load);
  assert.ok(
    (await partial!.file.text()).includes(
      '\\[[予定#朝食]] \\[[予定#朝食|明日]] \\[[行きたい店]] \\[地図](予定.md#朝食)',
    ),
  );
  assert.equal(source.memo, original);
});
