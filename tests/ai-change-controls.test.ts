import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import type { Remote } from '../src/ui/mcp-remote/common';

test('クラウドAIの自動反映は新規接続で許可した操作だけを提案し、確認後に有効にする', async (t) => {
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
  const auto = (op: string) => field('setup-auto-' + op);
  assert.equal(fresh.read().auto, undefined);
  assert.equal(document.querySelectorAll('input[type=checkbox]:checked').length, 0);
  for (const id of ['allow-bookmark', 'allow-tags', 'allow-note', 'allow-append', 'memos', 'allow-replace'])
    field(id).click();
  assert.deepEqual(new Set(fresh.read().auto), new Set(['bookmark', 'tags', 'note', 'append', 'check']));
  assert.equal(auto('replace'), null);
  auto('append').click();
  field('memos').click();
  assert.equal(auto('check').checked, false);
  assert.equal(auto('check').disabled, true);
  const selected = fresh.read();
  assert.deepEqual(new Set(selected.auto), new Set(['bookmark', 'tags', 'note']));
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
  assert.match(prompts[0], /すべてのAI.*確認せず/);
  for (const name of ['URLを追加', 'タグを追加', 'メモを追加']) assert.ok(prompts[0].includes(name));
  assert.doesNotMatch(prompts[0], /メモに追記|Markdown|置き換え/);
  field('allow-note').click();
  field('allow-note').click();
  assert.equal(auto('note').checked, false);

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
  assert.equal(edit.read().auto, undefined);
  field('memos').click();
  assert.equal(edit.read().auto, undefined);
  assert.equal(auto('note').checked, false);
  auto('tags').click();
  assert.deepEqual(edit.read().auto, ['tags']);
  assert.equal(confirmSettings(edit.read()), false);
  assert.match(prompts.at(-1)!, /確認せず.*\nタグを追加/);
  assert.deepEqual(current.automaticOps, ['note']);
});
