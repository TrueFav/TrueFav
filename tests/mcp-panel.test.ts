import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import type { McpState } from '../src/lib/mcp-export';
import type { Bookmark } from '../src/lib/types';

test('ファイル共有は初期状態でオフ。確認用の件数と注意書きは許可に合わせて変わる', async (t) => {
  const window = new Window();
  Object.assign(window, { showSaveFilePicker: () => assert.fail('保存先を開かない') });
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    location: window.location,
    navigator: { locks: {} },
    // 単独実行時もタブ間通知用の接続を残さない。
    BroadcastChannel: undefined,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const { mcpUpdates } = await import('../src/integrations/automation/mcp');
  const { phixivPlugin } = await import('../src/integrations/artwork');
  const { library } = await import('../src/ui/library-state');
  const language = currentLanguage();
  const previous = library.posts;
  t.after(() => {
    library.posts = previous;
    setLanguage(language);
    return window.happyDOM.close();
  });
  setLanguage('ja');

  const card: Bookmark = {
    kind: 'bookmark',
    id: 'test',
    url: 'https://example.org/',
    title: '記事',
    text: '',
    tags: ['AI用'],
    savedAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  library.posts = [
    card,
    { ...card, id: 'file', url: 'https://drive.google.com/file/d/sample/view' },
    { ...card, id: 'folder', url: 'https://www.dropbox.com/sh/folder/link' },
    { ...card, id: 'other', url: 'https://1drv.ms/w/s!other', tags: ['別のタグ'] },
  ];

  let message = '';
  function panel(state?: McpState) {
    const controls = document.createElement('div');
    document.body.replaceChildren(controls);
    mcpUpdates.showSettings({
      controls,
      actions: document.createElement('div'),
      state,
      run: () => assert.fail('設定を変更しない'),
      show: () => assert.fail('共有を開始しない'),
      tell: (text) => {
        message = text;
      },
    });
    const files = controls.querySelector<HTMLInputElement>('[aria-describedby="mcp-files-hint"]')!;
    const hint = controls.querySelector<HTMLElement>('#mcp-files-hint')!;
    const phixiv = controls.querySelector<HTMLInputElement>('#mcp-phixiv');
    const linkHint = controls.querySelector('#mcp-phixiv-hint');
    if (phixivPlugin) {
      assert.ok(phixiv);
      assert.equal(phixiv.getAttribute('aria-describedby'), 'mcp-phixiv-hint');
      assert.match(linkHint!.textContent!, /phixivに作品ID/);
    } else {
      assert.equal(phixiv, null);
      assert.equal(linkHint, null);
    }
    return { files, hint, phixiv };
  }

  const { files, hint, phixiv } = panel();
  // 新規設定では閲覧用リンクも未選択。ファイルの共有とは別に選べる。
  if (phixiv) {
    assert.equal(phixiv.checked, false);
    assert.equal(phixiv.autocomplete, 'off');
    phixiv.click();
    assert.equal(phixiv.checked, true);
    assert.equal(files.checked, false);
    phixiv.click();
    assert.equal(phixiv.checked, false);
  }
  assert.equal(files.checked, false);
  assert.equal(hint.hidden, true);
  assert.match(message, /対象は1件/);
  files.click();
  assert.equal(hint.hidden, false);
  assert.match(hint.textContent!, /--files/);
  assert.match(message, /対象は3件/);
  files.click();
  assert.match(message, /対象は1件/);

  // 旧設定はオフのまま固定し、明示して開始した場合だけチェックと注意書きを維持する。
  const old = {
    name: 'mcp.jsonl',
    count: 1,
    updatedAt: 1,
    tag: 'AI用',
    images: false,
    articles: false,
    memos: false,
  };
  const legacy = panel(old);
  assert.equal(legacy.files.checked, false);
  if (legacy.phixiv) {
    assert.equal(legacy.phixiv.checked, false);
    assert.equal(legacy.phixiv.disabled, true);
  }
  const active = panel({ ...old, files: true, phixiv: true });
  if (active.phixiv) {
    assert.equal(active.phixiv.checked, true);
    assert.equal(active.phixiv.disabled, true);
  }
  assert.equal(active.files.checked, true);
  assert.equal(active.files.disabled, true);
  assert.equal(active.hint.hidden, false);
});
