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
  const { confirmSharing, sharingOptions } = await import('../src/ui/mcp-remote/scope');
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
