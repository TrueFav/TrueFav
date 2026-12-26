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
    Object.assign(window, { confirm: (message: string) => prompts.push(message) < 3 });
    assert.equal(confirmSharing(expanded, true), false);
    assert.match(prompts[0], /メモを追加/);
    assert.match(prompts[1], /今後保存するカード/);
    assert.match(prompts[2], /メモ全文.*記事本文/);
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
      const box = body.querySelector<HTMLDetailsElement>('#remote-auto-apply')!;
      assert.equal(box.open, false);
      box.open = true;
      return box;
    };
    const input = (op: string) => body.querySelector<HTMLInputElement>('#remote-auto-' + op)!;
    const readOnly = render({ ...connected, allowed: [] });
    assert.equal(readOnly.querySelectorAll('input:disabled').length, 5);
    assert.equal(readOnly.querySelectorAll('input:checked').length, 0);
    assert.equal(readOnly.querySelector<HTMLButtonElement>('button')!.disabled, true);
    render({ ...connected, memos: false });
    assert.equal(input('check').disabled, true);
    render({ ...connected, allowed: ['append', 'bookmark', 'tags'], automaticOps: ['append'] });
    assert.equal(input('append').checked, true);
    assert.equal(input('note').disabled, true);
    assert.equal(input('check').disabled, true);
    assert.equal(input('tags').disabled, false);
    assert.equal(input('bookmark').disabled, false);
    assert.equal(input('tags').checked, false);
    assert.equal(input('bookmark').checked, false);
    assert.equal(body.querySelector('#remote-auto-replace'), null);

    const work = new Map<HTMLButtonElement, () => Promise<void>>();
    const state: Remote = { ...connected, automaticOps: ['note'] };
    body.replaceChildren();
    showConnection(body, state, true, {
      ...controls,
      task(title, run) {
        const button = document.createElement('button');
        button.textContent = title;
        work.set(button, run);
        return button;
      },
    });
    const save = body.querySelector<HTMLButtonElement>('#remote-save-auto')!;
    assert.equal(save.disabled, true);
    assert.equal(input('note').checked, true);
    assert.equal(input('check').checked, false);
    assert.equal(input('append').disabled, true);
    input('check').click();
    assert.equal(save.disabled, false);
    let prompt = '';
    Object.assign(window, {
      confirm: (text: string) => {
        prompt = text;
        return false;
      },
    });
    await work.get(save)!();
    assert.match(prompt, /すべてのAI.*確認せず.*\n.*Markdown/);
    assert.doesNotMatch(prompt, /メモを追加|メモを置き換え/);
    assert.deepEqual(state.automaticOps, ['note']);
    assert.deepEqual(state.allowed, ['replace', 'note']);
    input('check').click();
    assert.equal(save.disabled, true);
  });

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
