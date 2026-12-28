import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import type { Remote } from '../src/ui/mcp-remote/common';

test('クラウドAIの書き込み許可は一度だけ選択し、共有前に自動反映の条件を知らせる', async (t) => {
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
  t.after(() => {
    setLanguage(language);
    return window.happyDOM.close();
  });
  setLanguage('ja');
  const { sharingOptions, confirmSharing, confirmSettings } = await import('../src/ui/mcp-remote/scope');
  const fresh = sharingOptions(() => fresh.read());
  document.body.replaceChildren(...fresh.fields);
  const field = (id: string) => document.querySelector<HTMLInputElement>('#remote-' + id)!;
  assert.deepEqual(fresh.read().scope.allowed, []);
  assert.equal(document.querySelector('[id^="remote-setup-auto-"]'), null);
  assert.equal(document.querySelectorAll('input[type=checkbox]:checked').length, 0);
  for (const id of ['allow-bookmark', 'allow-tags', 'allow-note', 'allow-append', 'memos', 'allow-replace'])
    field(id).click();
  assert.deepEqual(fresh.read().scope.allowed, ['bookmark', 'note', 'tags', 'append', 'replace']);
  field('memos').click();
  assert.equal(field('allow-replace').checked, false);
  assert.equal(field('allow-replace').disabled, true);
  const selected = fresh.read();
  assert.equal('auto' in selected, false);
  assert.deepEqual(selected.scope.allowed, ['bookmark', 'note', 'tags', 'append']);
  assert.equal('auto' in selected.scope, false);
  const prompts: string[] = [];
  Object.assign(window, {
    confirm: (message: string) => {
      prompts.push(message);
      return false;
    },
  });
  assert.equal(confirmSharing(selected, true), false);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /書き込みを許可したすべてのAI.*確認なしで自動反映/);
  for (const name of ['URLを追加', 'タグを追加', 'メモを追加']) assert.ok(prompts[0].includes(name));
  assert.match(prompts[0], /メモに追記/);
  assert.doesNotMatch(prompts[0], /チェックの変更|置き換え/);
  field('allow-note').click();
  field('allow-note').click();
  assert.ok(fresh.read().scope.allowed.includes('note'));

  const current: Remote = {
    ...selected.scope,
    key: 'existing',
    origin: 'https://example.org',
    updatedAt: Date.now(),
    digest: '',
    paused: false,
    problem: false,
    unverified: false,
    automaticOps: ['note'],
  };
  const edit = sharingOptions(() => edit.read(), current);
  document.body.replaceChildren(...edit.fields);
  assert.deepEqual(edit.read().scope.allowed, current.allowed);
  assert.equal(document.querySelector('[id^="remote-setup-auto-"]'), null);
  field('memos').click();
  field('allow-replace').click();
  field('allow-tags').click();
  assert.equal(confirmSettings(edit.read()), false);
  assert.match(prompts.at(-1)!, /書き込みを許可したすべてのAI.*確認なしで自動反映/);
  assert.match(prompts.at(-1)!, /チェックの変更.*AIが読んだ版/);
  assert.doesNotMatch(prompts.at(-1)!, /タグを追加/);
  assert.deepEqual(current.automaticOps, ['note']);
});
