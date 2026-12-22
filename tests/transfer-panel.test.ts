import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { Window } from 'happy-dom';
import 'fake-indexeddb/auto';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { writeBackup } from '../src/lib/backup';

async function setup(t: TestContext) {
  const window = new Window();
  const language = currentLanguage();
  setLanguage('ja');
  for (const [name, value] of Object.entries({
    document: window.document,
    location: window.location,
    window,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => {
    setLanguage(language);
    return window.happyDOM.close();
  });

  const { backupControls } = await import('../src/ui/transfer-panel');
  const { library } = await import('../src/ui/library-state');
  const refresh = t.mock.fn(async () => {});
  const view = { refresh, render() {}, renderGrid() {} };

  function open() {
    const panel = document.createElement('div');
    document.body.replaceChildren(panel);
    backupControls(panel, view);
    const input = panel.querySelector<HTMLInputElement>('.upload-area input')!;
    const backup = panel.querySelector<HTMLButtonElement>('#export-jsonl-backup')!;
    const read = panel.querySelector('#transfer-import-status')!;
    const write = panel.querySelector('.backup-result')!;
    const controls = [...panel.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button,input')];
    function choose(file: File) {
      input.files = [file] as unknown as FileList;
      input.dispatchEvent(new window.Event('change') as unknown as Event);
    }
    return { input, backup, read, write, controls, choose };
  }

  async function finish() {
    const started = Date.now();
    while (library.transferring) {
      if (Date.now() - started > 5000) assert.fail('転送が終了しません');
      await settle();
    }
  }
  return { window, open, finish, refresh };
}

test('保存先の選択中は取り込みと全形式の書き出しを止め、タブを開き直しても引き継ぐ', async (t) => {
  const { window, open, finish } = await setup(t);
  let cancel!: () => void;
  const pick = t.mock.fn(
    () =>
      new Promise((_, reject) => {
        cancel = () => reject(new DOMException('picker', 'AbortError'));
      }),
  );
  Object.assign(window, { showSaveFilePicker: pick });
  const first = open();
  first.backup.click();
  const selector = document.querySelector<HTMLSelectElement>('#migration-source')!;
  assert.equal(selector.disabled, true);
  for (const id of ['notion', 'hatena', 'markdown', 'keep'])
    assert.ok(selector.querySelector('option[value="' + id + '"]'));
  assert.ok(first.controls.every((node) => node.disabled));

  const next = open();
  assert.ok(next.controls.every((node) => node.disabled));
  assert.equal(next.backup.getAttribute('aria-busy'), 'true');
  assert.equal(next.backup.getAttribute('aria-describedby'), next.write.id);
  assert.equal(next.write.getAttribute('role'), 'status');
  assert.match(next.write.textContent!, /準備/);
  next.backup.click();
  assert.equal(pick.mock.callCount(), 1);

  cancel();
  await finish();
  assert.ok(next.controls.every((node) => !node.disabled));
  assert.equal(next.backup.hasAttribute('aria-busy'), false);
  assert.equal(next.write.textContent, 'キャンセルしました。');
});

test('閲覧用HTMLの保存中も同じ排他制御を使い、書き込みに失敗したらファイルを確定しない', async (t) => {
  const { window, open, finish } = await setup(t);
  const close = t.mock.fn(async () => {});
  const abort = t.mock.fn(async () => {});
  const write = t.mock.fn(async () => {
    throw new DOMException('private path', 'QuotaExceededError');
  });
  const picker = t.mock.fn(async (_settings: { suggestedName: string }) => ({
    createWritable: async () => ({ write, close, abort }),
  }));
  Object.assign(window, { showSaveFilePicker: picker });
  const first = open();
  first.controls.find((btn) => btn.textContent?.includes('オフライン閲覧用HTMLを保存'))!.click();
  const next = open();
  assert.ok(next.controls.every((item) => item.disabled));
  assert.equal(
    next.controls.find((btn) => btn.getAttribute('aria-busy'))?.textContent,
    'オフライン閲覧用HTMLを保存',
  );
  await finish();
  assert.match(picker.mock.calls[0].arguments[0].suggestedName, /^truefav-\d{4}-\d{2}-\d{2}\.html$/);
  assert.equal(abort.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 0);
  assert.equal(next.write.getAttribute('data-state'), 'error');
  assert.doesNotMatch(next.write.textContent!, /private path/);
  assert.ok(next.controls.every((item) => !item.disabled));
});

test('Markdownはメモがある場合だけZIPで書き出し、復元用ファイル選択や保存実績とは分ける', async (t) => {
  const { window, open, finish } = await setup(t);
  const { library } = await import('../src/ui/library-state');
  const { createNote } = await import('../src/lib/note');
  const posts = library.posts;
  t.after(() => {
    library.posts = posts;
  });
  library.posts = [];
  const { write, input, controls } = open();
  const button = document.querySelector<HTMLButtonElement>('#export-markdown')!;
  assert.match(button.getAttribute('aria-describedby')!, /export-markdown-hint transfer-export-status/);
  assert.doesNotMatch(input.accept, /zip|\.md/);
  const clicks: string[] = [];
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', function (this: { download: string }) {
    clicks.push(this.download);
  });
  button.click();
  await finish();
  assert.match(write.textContent!, /書き出すメモがありません/);
  assert.deepEqual(clicks, []);
  library.posts = [await createNote({ title: '資料', memo: 'メモ' })];
  button.click();
  assert.ok(controls.every((control) => control.disabled));
  await finish();
  assert.equal(clicks.length, 1);
  assert.match(clicks[0], /^truefav-notes-\d{4}-\d{2}-\d{2}\.zip$/);
  assert.match(write.textContent!, /メモ1件/);
  assert.ok(controls.every((control) => !control.disabled));
});

test('保存先を選んだ後の書き込み中断はキャンセルとして扱わず、再試行を案内する', async (t) => {
  const { window, open, finish } = await setup(t);
  Object.assign(window, {
    showSaveFilePicker: async () => ({
      createWritable: async () => {
        throw new DOMException('stopped writing', 'AbortError');
      },
    }),
  });
  const { backup, write, read, controls } = open();
  backup.click();
  await finish();
  assert.match(write.textContent!, /空き容量/);
  assert.equal(write.getAttribute('data-state'), 'error');
  assert.equal(read.textContent, '');
  assert.ok(controls.every((control) => !control.disabled));
});

test('5言語で取り込みエラーは選択欄の下にだけ残り、本文を表示せず同じ名前のファイルで再試行できる', async (t) => {
  const { open, finish, refresh } = await setup(t);
  const messages = new Set<string>();
  const sharingNotices = new Set<string>();
  for (const lang of Object.keys(languages)) {
    setLanguage(lang);
    const { input, read, write, choose } = open();
    const name = 'backup.json';
    const notice = input.ownerDocument.querySelector('#transfer-sharing-notice')!;
    assert.equal(input.getAttribute('aria-describedby'), notice.id + ' ' + read.id);
    assert.ok(notice.textContent?.trim());
    sharingNotices.add(notice.textContent);
    assert.equal(read.getAttribute('aria-atomic'), 'true');
    choose(new File(['PRIVATE-TEXT'], name));
    assert.equal(input.disabled, true);
    await finish();
    assert.equal(input.disabled, false);
    assert.equal(input.value, '');
    assert.equal(write.textContent, '');
    assert.equal(read.getAttribute('data-state'), 'error');
    assert.doesNotMatch(read.textContent!, /PRIVATE-TEXT|SyntaxError|Unexpected/);
    messages.add(read.textContent!);

    choose(new File([JSON.stringify({ app: 'TrueFav', version: 1, posts: [] })], name));
    await finish();
    assert.equal(read.getAttribute('data-state'), 'done');
    assert.match(read.textContent!, /0/);
    assert.doesNotMatch(read.textContent!, /\{0\}/);
  }
  assert.equal(messages.size, 5);
  assert.equal(sharingNotices.size, 5);
  assert.equal(refresh.mock.callCount(), 5);
});

test('JSONLの確認を断ると復元を行わず、同じファイルを選び直せる', async (t) => {
  const { window, open, finish, refresh } = await setup(t);
  const pieces: Blob[] = [];
  await writeBackup(
    async (piece) => {
      pieces.push(piece);
    },
    undefined,
    undefined,
    'empty',
  );
  const file = new File(pieces, 'empty.jsonl');
  const { input, choose, read } = open();
  let approved = false;
  const confirm = t.mock.fn((message: string) => {
    assert.match(message, /カード0件、記事本文0件/);
    return approved;
  });
  Object.assign(window, { confirm });

  choose(file);
  await finish();
  assert.equal(read.textContent, '取り込みをキャンセルしました。');
  assert.equal(refresh.mock.callCount(), 0);
  assert.equal(input.value, '');

  approved = true;
  choose(file);
  await finish();
  assert.equal(confirm.mock.callCount(), 2);
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(read.textContent, '追加 0件、本文復元 0件、スキップ 0件。');
});

test('保管庫を選んでもタグは初期オフ。共有の注意と選択したタグを確認でき、キャンセル後は選び直せる', async (t) => {
  const { window, open, finish, refresh } = await setup(t);
  const { listPosts, removePosts } = await import('../src/lib/repository');
  const proto = window.HTMLInputElement.prototype;
  const old = Object.getOwnPropertyDescriptor(proto, 'webkitdirectory');
  Object.defineProperty(proto, 'webkitdirectory', { value: false, writable: true, configurable: true });
  t.after(() => {
    if (old) Object.defineProperty(proto, 'webkitdirectory', old);
    else Reflect.deleteProperty(proto, 'webkitdirectory');
  });
  const before = await listPosts();
  open();
  const select = document.querySelector<HTMLSelectElement>('#migration-source')!;
  assert.equal(document.querySelector('#import-markdown-folder'), null);
  select.value = 'markdown';
  select.dispatchEvent(new window.Event('change') as unknown as Event);
  const button = document.querySelector<HTMLButtonElement>('#import-markdown-folder')!;
  const folder = document.querySelector<HTMLInputElement>('#import-markdown-folder + input')!;
  assert.equal(folder.webkitdirectory, true);
  const sample = Object.defineProperty(
    new File(['---\ntags: [旅の共有]\n---\n#外出'], 'タグを確認.md'),
    'webkitRelativePath',
    {
      value: 'Vault/春/タグを確認.md',
    },
  );
  async function choose() {
    folder.files = [sample] as unknown as FileList;
    folder.dispatchEvent(new window.Event('change') as unknown as Event);
    assert.ok(button.disabled && folder.disabled);
    const started = Date.now();
    while (!document.querySelector('.migration-preview')) {
      if (Date.now() - started > 3000) assert.fail('プレビューが開きません');
      await settle();
    }
    const preview = document.querySelector('.migration-preview')!;
    assert.match(preview.querySelector('.migration-option')!.textContent!, /春\/タグを確認\.md/);
    const tags = preview.querySelector<HTMLInputElement>('.migration-tags input')!;
    assert.equal(tags.checked, false);
    assert.doesNotMatch(preview.querySelector('.migration-samples')!.textContent!, /旅の共有/);
    tags.click();
    assert.match(preview.querySelector('.migration-privacy')!.textContent!, /共有用タグ.*AI/);
    assert.match(preview.querySelector('.migration-samples')!.textContent!, /旅の共有.*外出/);
    return preview;
  }
  (await choose()).querySelector<HTMLButtonElement>('.dialog-footer .secondary')!.click();
  await finish();
  assert.deepEqual(await listPosts(), before);
  assert.ok(!folder.disabled && !button.disabled);
  (await choose()).querySelector<HTMLButtonElement>('.dialog-footer .primary')!.click();
  await finish();
  const saved = (await listPosts()).find((p) => p.notePath === '春/タグを確認.md');
  assert.ok(saved);
  t.after(() => removePosts([saved.id]));
  assert.deepEqual(saved.tags, ['旅の共有', '外出']);
  assert.equal(refresh.mock.callCount(), 1);
});

test('Notionの列選択と確認後、設定を開き直しても直前の取り込みだけを確認付きで取り消せる', async (t) => {
  const { window, open, finish, refresh } = await setup(t);
  const { listPosts, removePosts } = await import('../src/lib/repository');
  const before = await listPosts();
  const { read } = open();
  const selector = document.querySelector<HTMLSelectElement>('#migration-source')!;
  selector.value = 'notion';
  selector.dispatchEvent(new window.Event('change') as unknown as Event);
  const file = document.querySelector<HTMLInputElement>('#import-notion + input')!;
  const sample = new File(
    ['名前,訪問先,タグ,メモ,担当\n図書館,https://library.example/place,外出,市内,個人用'],
    'places.csv',
  );
  file.files = [sample] as unknown as FileList;
  file.dispatchEvent(new window.Event('change') as unknown as Event);
  async function untilVisible<T extends HTMLElement>(selector: string) {
    const started = Date.now();
    while (Date.now() - started < 3500) {
      const node = document.querySelector<T>(selector);
      if (node) return node;
      await settle();
    }
    assert.fail(selector + 'がありません ' + read.textContent);
  }
  const url = await untilVisible<HTMLSelectElement>('.migration-notion select[name=url]');
  const next = document.querySelector<HTMLButtonElement>('.migration-notion .primary')!;
  assert.equal(next.disabled, true);
  const change = (value: string) => {
    url.value = value;
    url.dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
  };
  change('0');
  assert.equal(next.disabled, true);
  change('1');
  assert.equal(next.disabled, false);
  next.click();
  const submit = await untilVisible<HTMLButtonElement>('.migration-preview:not(.migration-notion) .primary');
  assert.deepEqual(await listPosts(), before);
  assert.doesNotMatch(document.body.textContent!, /個人用/);
  submit.click();
  await finish();
  assert.equal(refresh.mock.callCount(), 1);
  const after = await listPosts();
  assert.equal(after.length, before.length + 1);
  const card = after.find((post) => post.url === 'https://library.example/place')!;
  assert.ok(card);
  t.after(() => removePosts([card.id]));
  assert.equal(card.memo, '市内');
  assert.deepEqual(card.tags, ['外出']);
  const again = open();
  const undo = document.querySelector<HTMLButtonElement>('#undo-migration')!;
  let approve = false;
  Object.assign(window, {
    confirm: (message: string) => {
      assert.match(message, /今回追加した1件.*ゴミ箱.*同期.*AI/);
      return approve;
    },
  });
  undo.click();
  await finish();
  assert.deepEqual(await listPosts(), after);
  approve = true;
  undo.click();
  await finish();
  assert.deepEqual(await listPosts(), before);
  assert.match(again.read.textContent!, /ゴミ箱に移動しました（1件）/);
  assert.equal(document.querySelector('#undo-migration'), null);
});
