import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import type { Remote, ReviewActions } from '../src/ui/mcp-remote/common';

test('クラウドMCP設定の表示と共有範囲の変更', async (t) => {
  const window = new Window();
  const language = currentLanguage();
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    location: window.location,
    BroadcastChannel: undefined,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  setLanguage('ja');
  t.after(() => {
    setLanguage(language);
    return window.happyDOM.close();
  });
  const { confirmSharing, confirmSettings, sharingOptions, sharingChanged } =
    await import('../src/ui/mcp-remote/scope');
  const { showSetup } = await import('../src/ui/mcp-remote/setup');
  const { showConnection } = await import('../src/ui/mcp-remote/connection');
  const controls: ReviewActions = {
    status: document.createElement('p'),
    task(title) {
      const button = document.createElement('button');
      button.textContent = title;
      return button;
    },
    tell() {},
    recordCount() {},
    async draw() {
      assert.fail('実際の共有は開始しない');
    },
  };

  await t.test('メモや分割保存を外すと、従属する選択と書き込み許可をクリアする', () => {
    const form = sharingOptions(() => {});
    document.body.replaceChildren(...form.fields);
    const input = (id: string) => document.querySelector<HTMLInputElement>('#remote-' + id)!;
    const initial = form.read();
    const regular = [...document.querySelectorAll<HTMLElement>('.field-hint')].find((el) =>
      el.textContent?.includes('記事本文は対象外'),
    )!;
    const split = document.querySelector<HTMLElement>('.mcp-split-options')!;
    assert.equal(regular.hidden, false);
    assert.equal(split.hidden, true);
    assert.equal(initial.days, 7);
    assert.deepEqual(initial.scope, { tag: 'AI用', files: false, memos: false, allowed: [] });
    assert.equal(input('allow-replace').disabled, true);
    input('all').click();
    input('memos').click();
    input('split').click();
    form.read();
    input('full-memos').click();
    input('articles').click();
    input('allow-replace').click();
    const expanded = form.read();
    assert.equal(regular.hidden, true);
    assert.equal(split.hidden, false);
    assert.match(split.textContent!, /通常検索.*240文字.*対応サーバー.*共有した範囲の最後まで/);
    assert.deepEqual(expanded.scope, { all: true, tag: '', files: false, memos: true, allowed: ['replace'] });
    assert.deepEqual(expanded.details, { fullMemos: true, articles: true });
    const prompts: string[] = [];
    Object.assign(window, { confirm: (message: string) => prompts.push(message) < 2 });
    assert.equal(confirmSharing(expanded, true), false);
    assert.match(prompts[0], /メモを追加/);
    assert.match(prompts[1], /今後の保存分を含む/);
    assert.match(prompts[1], /メモ全文.*記事本文/);
    assert.match(prompts[1], /AIが読んだ版/);
    input('memos').click();
    const narrowed = form.read();
    assert.deepEqual(narrowed.scope.allowed, []);
    assert.deepEqual(narrowed.details, { fullMemos: false, articles: true });
    input('split').click();
    assert.equal(form.read().details, undefined);
    assert.equal(regular.hidden, false);
    assert.equal(split.hidden, true);
    for (const id of ['articles', 'full-memos', 'allow-replace']) {
      assert.equal(input(id).checked, false);
      assert.equal(input(id).disabled, true);
    }
  });

  const connected: Remote = {
    key: 'edit-test',
    origin: 'https://example.org',
    tag: '画集',
    memos: true,
    files: true,
    phixiv: true,
    allowed: ['replace', 'note'],
    shareDays: 30,
    updatedAt: Date.now(),
    digest: '',
    problem: false,
    unverified: false,
    paused: false,
  };

  await t.test(
    'チェックだけの許可では保留中の置き換えを反映できず、履歴と同じ短い受付番号を表示する',
    async () => {
      const { reviewRequests } = await import('../src/ui/mcp-review');
      const { showHistory } = await import('../src/ui/mcp-history');
      const requestId = 'abcdef01-2222-3333-4444-555555555555';
      const time = '2026-01-01T00:00:00.000Z';
      const id = 'sample';
      const requests = reviewRequests(
        [{ op: 'replace', requestId, id, createdAt: time, base: time, memo: '- [x] sample' }],
        {
          scope: connected,
          allowed: ['check'],
          remote: true,
          task: controls.task,
          status: controls.status,
          decide: async () => assert.fail(),
          apply: async () => assert.fail(),
          refresh: controls.draw,
        },
      );
      assert.deepEqual(
        [...requests.querySelectorAll('button')].map((button) => button.textContent),
        ['見送る'],
      );
      const history = document.createElement('div');
      showHistory(
        history,
        [{ op: 'replace', checklist: true, requestId, id, applied: time, revision: time }],
        controls.task,
        controls.draw,
        controls.status,
      );
      assert.match(history.textContent!, /Markdownのチェック/);
      for (const panel of [requests, history]) {
        assert.match(panel.textContent!, /受付番号 abcdef01/);
        assert(!panel.textContent?.includes(requestId));
      }
    },
  );

  await t.test(
    '履歴の検索は表示名と受付番号を使う。番号が同じ候補や無題メモも見つかり、絞り込み中は一括取消不可',
    async (t) => {
      const { library } = await import('../src/ui/library-state');
      const { showHistory } = await import('../src/ui/mcp-history');
      const { createNote } = await import('../src/lib/note');
      const previous = library.posts;
      t.after(() => {
        library.posts = previous;
      });
      const notes = await Promise.all([
        createNote({ title: '旅のPlan', memo: '会計' }),
        createNote({ memo: 'ガイドを確認\nカード名に含めない' }),
      ]);
      library.posts = notes;
      const history = document.createElement('div');
      const entries = notes.map(({ id, updatedAt }, i) => ({
        id,
        op: 'note' as const,
        requestId: 'ab12cd34-2222-3333-4444-55555555555' + i,
        applied: updatedAt,
        revision: updatedAt,
      }));
      showHistory(history, entries, controls.task, controls.draw, controls.status);
      const search = history.querySelector('input')!;
      const all = history.querySelector<HTMLButtonElement>(':scope > button')!;
      const find = (value: string) => {
        search.value = value;
        search.dispatchEvent(new window.Event('input') as unknown as Event);
        assert.equal(all.hidden, !!value);
        return [...history.querySelectorAll<HTMLElement>('.inbox-card')].filter((el) => !el.hidden).length;
      };
      assert.equal(find('ＡＢ１２ＣＤ３４'), 2);
      assert.equal(find('旅のplan'), 1);
      assert.equal(find('ガイド'), 1);
      assert.equal(find('カード名に含めない'), 0);
      assert.equal(find('会計'), 0);
      assert.equal(find(''), 2);
    },
  );

  await t.test('接続済みの共有条件を復元し、閲覧用リンクのみの許可で画像URLを追加しない', () => {
    const current = { ...connected, split: { fullMemos: true, articles: true } };
    const form = sharingOptions(() => {}, current);
    document.body.replaceChildren(...form.fields);
    const page = document.querySelector<HTMLInputElement>('#remote-phixiv')!;
    const image = document.querySelector<HTMLInputElement>('#remote-phixiv-images')!;
    assert.equal(page.checked, true);
    assert.equal(image.checked, false);
    assert.equal(sharingChanged(current, form.read()), false);
    page.click();
    image.click();
    assert.equal(page.checked, true);
    const direct = form.read();
    assert.equal(sharingChanged(current, direct), true);
    assert.equal(direct.scope.phixiv, true);
    assert.equal(direct.scope.phixivImages, true);
    const prompts: string[] = [];
    Object.assign(window, {
      confirm: (message: string) => {
        prompts.push(message);
        return false;
      },
    });
    assert.equal(confirmSettings(direct), false);
    assert.match(prompts[0], /#画集.*0件/);
    assert.match(prompts[0], /メモ全文.*記事本文/);
    assert.match(prompts[0], /30日間/);
    assert.match(prompts[0], /作品ID.*日時.*画像パス/);
    assert.match(prompts[0], /未使用のAI接続コード.*読み取り専用/);
    assert.match(prompts[0], /接続済みのすべてのAI/);
    assert.equal(confirmSharing(direct, false), false);
    assert.match(prompts[1], /作品ID.*日時.*画像パス/);
    assert.doesNotMatch(prompts[1], /未使用のAI接続コード/);
    page.click();
    assert.equal(image.checked, false);
    assert.equal(form.read().scope.phixivImages, undefined);
    page.click();
    assert.equal(sharingChanged(current, form.read()), false);
  });

  await t.test('既存の全件共有を編集でき、確認の取り消しとキャンセルでは送信しない', async () => {
    const { showSharingEditor } = await import('../src/ui/mcp-remote/settings');
    const current = { ...connected, all: true as const, tag: '', phixivImages: true as const };
    const body = document.createElement('div');
    document.body.replaceChildren(body);
    let edited = 0;
    for (const state of [
      current,
      { ...current, paused: true },
      { ...current, updatedAt: Date.now() - 91 * 86400000 },
    ]) {
      body.replaceChildren();
      showConnection(body, state, true, {
        ...controls,
        editSettings() {
          edited++;
        },
      });
      body.querySelector<HTMLButtonElement>('#remote-edit-settings')?.click();
      assert.equal(edited, 1);
    }
    body.replaceChildren();
    const work = new Map<HTMLButtonElement, () => Promise<void>>();
    let draws = 0;
    const editor = showSharingEditor(body, current, {
      ...controls,
      task(title, run) {
        const button = document.createElement('button');
        button.textContent = title;
        work.set(button, run);
        return button;
      },
      async draw() {
        draws++;
      },
    });
    const input = (id: string) => body.querySelector<HTMLInputElement>('#remote-' + id)!;
    assert.equal(input('all').checked, true);
    assert.equal(input('tag').hidden, true);
    assert.equal(input('phixiv-images').checked, true);
    assert.equal(body.querySelector('#remote-code'), null);
    const save = body.querySelector<HTMLButtonElement>('#remote-save-settings')!;
    const cancel = body.querySelector<HTMLButtonElement>('#remote-cancel-settings')!;
    assert.equal(save.disabled, true);
    input('phixiv-images').click();
    assert.equal(save.disabled, false);
    let confirmations = 0;
    Object.assign(window, {
      confirm: (message: string) => {
        assert.match(message, /今後の保存分を含む/);
        confirmations++;
        return false;
      },
    });
    await work.get(save)!();
    assert.equal(confirmations, 1);
    assert.equal(draws, 0);
    input('phixiv-images').click();
    assert.equal(save.disabled, true);
    await work.get(cancel)!();
    assert.equal(draws, 1);
    assert.equal(current.phixivImages, true);
    editor.dispose();
  });

  await t.test('自動反映は接続が有効な間だけ表示し、許可済みの操作に限定する', async () => {
    const body = document.createElement('div');
    document.body.replaceChildren(body);
    for (const entry of [
      { ...connected, paused: true },
      { ...connected, problem: true },
      { ...connected, unverified: true },
      { ...connected, updatedAt: Date.now() - (connected.shareDays! + 1) * 86400000 },
    ]) {
      body.replaceChildren();
      showConnection(body, entry, true, controls);
      assert.equal(body.querySelectorAll('#remote-auto-apply').length, 0);
    }
    const render = (entry: Remote) => {
      body.replaceChildren();
      showConnection(body, entry, true, controls);
      return body.querySelector<HTMLDetailsElement>('#remote-auto-apply');
    };
    assert.equal(render({ ...connected, allowed: [] }), null);
    const old = render(connected)!;
    assert.equal(old.open, false);
    assert.match(old.textContent!, /手動で確認/);
    assert.equal(old.querySelector('input,button'), null);
    const partial = render({
      ...connected,
      allowed: ['append', 'bookmark', 'tags'],
      automaticOps: ['append'],
    })!;
    assert.match(partial.textContent!, /メモに追記/);
    assert.doesNotMatch(partial.textContent!, /get_statistics|availableTools/);
    assert.doesNotMatch(partial.textContent!, /set_checklist_item|readVersion/);
    assert.doesNotMatch(partial.textContent!, /URLを追加|タグを追加|置き換え/);
    const active = render({ ...connected, automaticOps: ['note', 'check', 'replace'] })!;
    assert.match(active.textContent!, /メモを追加.*Markdown.*メモを置き換え/);
    assert.equal(active.querySelector('.remote-tool-help'), null);
    assert.equal(body.querySelector<HTMLDetailsElement>('#remote-tool-diagnostics')!.open, false);
    assert.equal(active.querySelector('input,button'), null);
  });

  await t.test('チェックだけの許可・置換に含まれる許可・メモ共有の解除を区別する', () => {
    const form = sharingOptions(() => {});
    document.body.replaceChildren(...form.fields);
    const input = (id: string) => document.querySelector<HTMLInputElement>('#remote-' + id)!;
    const check = input('allow-check');
    const replace = input('allow-replace');
    assert(check.disabled && !check.checked);
    input('memos').click();
    assert.deepEqual(form.read().scope.allowed, []);
    check.click();
    assert.deepEqual(form.read().scope.allowed, ['check']);
    assert.equal(replace.checked, false);
    replace.click();
    assert.deepEqual(form.read().scope.allowed, ['replace']);
    assert(check.checked && check.disabled);
    replace.click();
    assert.deepEqual(form.read().scope.allowed, ['check']);
    input('memos').click();
    assert.deepEqual(form.read().scope.allowed, []);
    assert(check.disabled && !check.checked && replace.disabled && !replace.checked);
    input('memos').click();
    assert.deepEqual(form.read().scope.allowed, []);
    const legacy = sharingOptions(() => {}, connected);
    document.body.replaceChildren(...legacy.fields);
    assert(input('allow-check').disabled && input('allow-check').checked);
    assert.deepEqual(legacy.read().scope.allowed, ['note', 'replace']);
    input('allow-replace').click();
    assert.deepEqual(legacy.read().scope.allowed, ['note']);
    assert(!input('allow-check').checked);
  });

  await t.test('公式接続は再確定時に共有元を明示し、独自サーバーには追加しない', async () => {
    const { officialServer } = await import('../src/lib/mcp-publisher');
    const old = { ...connected, origin: officialServer };
    const form = sharingOptions(() => {}, old);
    const selection = form.read();
    assert.equal(selection.scope.source, 'web');
    assert(sharingChanged(old, selection));
    assert(!sharingChanged({ ...old, source: 'web' }, selection));
    Object.assign(window, {
      confirm: (message: string) => {
        assert.match(message, /共有元の種類（Web）.*更新日時.*有効期限/);
        return false;
      },
    });
    assert.equal(confirmSettings(selection), false);
    assert.equal(form.read(connected.origin).scope.source, undefined);
  });

  await t.test(
    '5言語で診断を折り畳む。質問のコピーに共有内容を含めず、コピー不可でも手動選択できる',
    async (t) => {
      t.after(() => {
        setLanguage('ja');
      });
      const body = document.createElement('div');
      document.body.replaceChildren(body);
      const headings = new Set<string>();
      const questions = new Set<string>();
      const { reference } = await import('../src/ui/mcp-review');
      const references = new Set<string>();
      for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
        setLanguage(lang);
        body.replaceChildren();
        showConnection(body, { ...connected, allowed: [], problem: true }, true, controls);
        const diagnostics = body.querySelector<HTMLDetailsElement>('#remote-tool-diagnostics')!;
        assert.equal(diagnostics.open, false);
        headings.add(diagnostics.querySelector('summary')!.textContent!);
        diagnostics.open = true;
        const field = diagnostics.querySelector('textarea')!;
        assert(field.readOnly);
        questions.add(field.value);
        for (const token of [
          'get_statistics',
          'serverVersion',
          'toolRevision',
          'sharing',
          'source',
          'updatedAt',
          'expiresAt',
          'availableTools',
          'toolInputs',
          'get_change_status',
          'set_checklist_item',
          'replace_memo',
          'readVersion',
        ])
          assert(field.value.includes(token), lang + ': ' + token);
        for (const privateValue of [connected.key, connected.tag, connected.origin])
          assert(!field.value.includes(privateValue));
        diagnostics.querySelector('button')!.click();
        await Promise.resolve();
        assert.equal(field.selectionStart, 0);
        assert.equal(field.selectionEnd, field.value.length);
        const number = reference('abcdef01-2222-3333-4444-555555555555');
        assert.match(number, /abcdef01$/);
        references.add(number);
      }
      // 簡体字と繁体字で同じ見出しを使う。
      assert(headings.size >= 4);
      assert.deepEqual([questions.size, references.size], [5, 5]);
    },
  );

  await t.test('セットアップを閉じる際に入力済みのワンタイムコードを消す', () => {
    const body = document.createElement('div');
    document.body.replaceChildren(body);
    const setup = showSetup(body, false, false, controls);
    const code = body.querySelector<HTMLInputElement>('#remote-code')!;
    code.value = 'test';
    setup.updateGoal(true);
    assert.match(body.querySelector('.mcp-goal')!.textContent!, /会話をメモに保存/);
    assert.equal(code.value, 'test');
    setup.dispose();
    assert.equal(code.value, '');
  });

  await t.test('モジュールを外しても既存の共有の解除と解除失敗からの復旧ができる', () => {
    const state: Remote = {
      key: 'test',
      origin: 'https://example.org',
      tag: 'AI用',
      memos: false,
      files: false,
      phixiv: true,
      allowed: ['note'],
      updatedAt: Date.now(),
      digest: '',
      problem: false,
      unverified: false,
      paused: false,
    };
    for (const paused of [false, true]) {
      const body = document.createElement('div');
      assert.equal(showConnection(body, { ...state, paused }, false, controls), undefined);
      assert.match(body.textContent!, /pixivの画像閲覧用リンクはオン/);
      assert.equal(body.querySelector('.mcp-invite-panel'), null);
      assert.deepEqual(
        [...body.querySelectorAll('button')].map((button) => button.textContent),
        paused ? ['接続を解除', 'この端末の接続設定だけを消す'] : ['接続を解除'],
      );
    }
  });
});
