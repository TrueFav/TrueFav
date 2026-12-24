import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { renderNote } from '../src/ui/markdown-view';
import { createMarkdownEditor } from '../src/ui/markdown-editor';

async function setup(t: TestContext, text: string, compact = false) {
  const window = new Window();
  for (const [name, value] of Object.entries({
    document: window.document,
    Event: window.Event,
    InputEvent: window.InputEvent,
    HTMLInputElement: window.HTMLInputElement,
    HTMLButtonElement: window.HTMLButtonElement,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => window.happyDOM.close());
  const language = currentLanguage();
  setLanguage('en');
  t.after(() => setLanguage(language));
  const toolbar = document.createElement('div');
  const historyBar = compact ? document.createElement('div') : toolbar;
  const input = document.createElement('textarea');
  input.value = text;
  input.maxLength = 100000;
  const preview = document.createElement('div');
  preview.hidden = compact;
  const form = document.createElement('div');
  form.append(toolbar, historyBar, input, preview);
  document.body.append(form);
  const changes: string[] = [];
  const warnings: string[] = [];
  form.addEventListener('input', () => changes.push(input.value));
  let renders = 0;
  const editor = createMarkdownEditor(input, {
    toolbar,
    historyBar,
    preview,
    links: compact ? undefined : { cards: () => [], from: () => undefined },
    feedback(message) {
      if (message) warnings.push(message);
    },
    render(source, events) {
      renders++;
      return renderNote(source, [], undefined, events);
    },
    showTable: compact
      ? (focus) => {
          preview.hidden = false;
          editor.paint(focus);
        }
      : undefined,
  });
  toolbar.prepend(editor.tools);
  function type(node: HTMLTextAreaElement | HTMLInputElement, value: string) {
    node.value = value;
    node.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
  const click = (selector: string) => form.querySelector<HTMLButtonElement>(selector)!.click();
  const cells = () => [...preview.querySelectorAll<HTMLInputElement>('.markdown-cell')];
  return { input, preview, editor, click, type, cells, changes, warnings, renders: () => renders };
}

for (const compact of [false, true]) {
  const mode = compact ? '切り替え表示' : '常時表示';
  test(mode + 'で表の後続位置を補正し、チェックとセルを1操作ずつ取り消せる', async (t) => {
    const text = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |\n| --- | --- |\n| 3 | 4 |\n\n- [ ] 終了';
    const { input, preview, editor, click, type, cells, changes, renders } = await setup(t, text, compact);
    if (compact) {
      assert.equal(renders(), 0);
      preview.hidden = false;
      editor.paint();
    }
    const first = cells()[2];
    type(first, '午前');
    type(first, '午前10時');
    assert.equal(cells()[2], first);
    type(cells()[6], '午後2時');
    const before = input.value;
    assert.match(before, /午前10時[\s\S]+午後2時/);
    click('input[data-task-offset]');
    assert.equal(input.value, before.replace('[ ]', '[x]'));
    assert.equal(changes.length, 4);
    click('.markdown-undo');
    assert.equal(input.value, before);
    click('.markdown-undo');
    assert.equal(cells()[6].value, '3');
    click('.markdown-undo');
    assert.equal(input.value, text);
    click('.markdown-redo');
    assert.equal(cells()[2].value, '午前10時');
  });

  test(mode + 'で選択中の文章を残して表を追加し、行を増やす', async (t) => {
    const { input, preview, cells, click, changes } = await setup(t, '先頭の本文', compact);
    input.select();
    click('[data-format="table"]');
    assert.equal(preview.hidden, false);
    assert.match(input.value, /^先頭の本文\n\n\|/);
    assert.equal(cells().length, 4);
    assert.equal(document.activeElement, cells()[0]);
    click('.markdown-grid-actions button');
    assert.equal(cells().length, 6);
    assert.equal(changes.length, 2);
    click('.markdown-undo');
    assert.equal(cells().length, 4);
    click('.markdown-undo');
    assert.equal(input.value, '先頭の本文');
  });

  test(mode + 'で検索・置換・目次を使用し、検索語を下書きの入力に含めない', async (t) => {
    const { input, type, click, changes, renders } = await setup(t, '# 案内\n京都 京都', compact);
    click('[data-navigation=find]');
    const [query, replacement] = document.querySelectorAll<HTMLInputElement>('.markdown-find input');
    type(query, '京都');
    type(replacement, '奈良');
    assert.deepEqual(changes, []);
    click('.markdown-find .markdown-action:last-child');
    assert.equal(input.value, '# 案内\n奈良 奈良');
    assert.deepEqual(changes, [input.value]);
    type(input, '最初\n# 新しい見出し\n');
    click('[data-navigation=outline]');
    click('.markdown-navigation-list button');
    assert.equal(input.selectionStart, input.value.indexOf('新しい見出し'));
    if (compact) assert.equal(renders(), 0);
  });
}

test('編集不可・上限超過では入力を保護し、版を復元するときは本文とリンクの履歴を一緒に戻す', async (t) => {
  const { editor, input, click, changes, warnings } = await setup(t, '本文');
  input.readOnly = true;
  assert.equal(editor.edit(0, 2, '置換'), false);
  input.readOnly = false;
  assert.equal(editor.edit(0, 2, 'a'.repeat(100001)), false);
  assert.equal(warnings.length, 1);
  assert.deepEqual(changes, []);
  const revision = { memo: '前の本文', updatedAt: '2026-04-15T00:00:00Z' };
  assert.equal(editor.edit(0, input.value.length, revision.memo, revision), true);
  assert.equal(editor.revision(), revision);
  click('.markdown-undo');
  assert.equal(input.value, '本文');
  assert.equal(editor.revision(), undefined);
  click('.markdown-redo');
  assert.equal(input.value, revision.memo);
  assert.equal(editor.revision(), revision);
});

test('添付の対応と表示順を共有し、未登録の埋め込み画像を取得しない', async (t) => {
  await setup(t, '');
  const seen: [string, number][] = [];
  const doc = renderNote('![[b.webp]] ![[a.webp]] ![[未登録.webp]]', [], undefined, {
    images: [
      { source: 'a.webp', data: 'YQ==' },
      { source: 'b.webp', data: 'Yg==' },
    ],
    onImage: (name, index) => seen.push([name, index]),
  });
  assert.deepEqual(seen, [
    ['b.webp', 1],
    ['a.webp', 0],
  ]);
  assert.equal(doc.querySelectorAll('img').length, 2);
  assert.equal(doc.querySelector('[data-markdown-image]')?.textContent, '未登録.webp');
});
