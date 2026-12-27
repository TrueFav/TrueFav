import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { passwordField, resetPassword } from '../src/ui/password-field';
import { deviceUnlockLabel, unlockProfileInput } from '../src/ui/profile-unlock';

function setup(t: TestContext) {
  const window = new Window();
  const language = currentLanguage();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true });
  setLanguage('ja');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    setLanguage(language);
    return window.happyDOM.close();
  });
  return window;
}

test('パスワードの表示は操作した欄だけに適用し、送信時と設定の解除時は隠す', (t) => {
  const window = setup(t);
  const form = document.createElement('form');
  const input = document.createElement('input');
  const confirm = document.createElement('input');
  form.append(passwordField('パスワード', input, true), passwordField('再入力', confirm));
  document.body.append(form);
  const [show, showAgain] = form.querySelectorAll('button');
  assert.equal(show.type, 'button');
  assert.equal(show.getAttribute('aria-controls'), input.id);
  assert.equal(show.getAttribute('aria-label'), 'パスワードを表示');
  assert.equal(form.querySelector('label')!.htmlFor, input.id);
  assert.equal(form.querySelectorAll('.password-hint').length, 1);
  assert.match(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent!, /日本語/);
  assert.equal(confirm.hasAttribute('aria-describedby'), false);
  input.value = confirm.value = 'これは表示の切り替えを確認するテストです';
  show.click();
  assert.equal(input.type, 'text');
  assert.equal(confirm.type, 'password');
  assert.equal(show.getAttribute('aria-label'), 'パスワードを隠す');
  show.click();
  assert.equal(input.type, 'password');
  assert.equal(input.value, confirm.value);
  show.click();
  showAgain.click();
  form.dispatchEvent(new window.Event('submit', { bubbles: true }) as unknown as Event);
  assert.equal(input.type, 'password');
  assert.equal(confirm.type, 'password');
  assert.equal(input.value, confirm.value);
  showAgain.click();
  resetPassword(confirm);
  assert.equal(confirm.type, 'password');
  assert.equal(confirm.value, '');
  assert.equal(showAgain.getAttribute('aria-label'), 'パスワードを表示');
  input.disabled = true;
  show.click();
  assert.equal(input.type, 'password');
  assert.ok(!form.innerHTML.includes(input.value));
});

test('5言語でパスフレーズの案内を表示し、タブを離れると再び伏せ字にする', (t) => {
  const window = setup(t);
  const hints = new Set<string>();
  for (const key of Object.keys(languages)) {
    setLanguage(key);
    const input = document.createElement('input');
    const row = passwordField('Test', input, true);
    document.body.replaceChildren(row);
    hints.add(row.querySelector('.password-hint')!.textContent!);
    const toggle = row.querySelector('button')!;
    const initial = toggle.textContent;
    toggle.click();
    assert.equal(input.type, 'text');
    assert.notEqual(toggle.textContent, initial);
    window.dispatchEvent(new window.Event('pagehide'));
    assert.equal(input.type, 'password');
    assert.equal(toggle.textContent, initial);
  }
  assert.equal(hints.size, Object.keys(languages).length);
});

test('プロファイルを開く時も転送時も、選んだ解除方法の再試行だけを5言語で案内する', async (t) => {
  setup(t);
  const input = document.createElement('input');
  const row = passwordField('Test', input);
  const descriptor = { version: 1, id: 'test', name: 'test' } as const;
  const { signal } = new AbortController();
  const labels = new Set<string>();
  const messages = new Set<string>();
  let attempts = 0;
  const unavailable = {
    async unlock() {
      attempts++;
      throw new Error('private error');
    },
  };
  for (const locale of Object.keys(languages)) {
    setLanguage(locale);
    labels.add(deviceUnlockLabel());
    for (const device of [unavailable, undefined]) {
      input.value = 'private input';
      row.querySelector('button')!.click();
      const task = unlockProfileInput(descriptor, input, signal, device);
      assert.equal(input.value, '');
      assert.equal(input.type, 'password');
      const result = await task;
      assert.ok(!result.ok);
      assert.doesNotMatch(result.message, /private/);
      messages.add(result.message);
      if (locale === 'ja') assert.match(result.message, device ? /もう一度試すか/ : /パスワードを確認/);
    }
  }
  assert.equal(labels.size, Object.keys(languages).length);
  assert.equal(attempts, labels.size);
  assert.equal(messages.size, 2 * labels.size);
});

test('端末認証の操作を取り消したら、後から届いた成功も採用しない', async (t) => {
  setup(t);
  const input = document.createElement('input');
  passwordField('Test', input);
  const descriptor = { version: 1, id: 'test', name: 'test' } as const;
  const controller = new AbortController();
  const { signal } = controller;
  const key = {} as CryptoKey;
  let attempts = 0;
  const device = {
    async unlock() {
      attempts++;
      return key;
    },
  };
  assert.deepEqual(await unlockProfileInput(descriptor, input, signal, device), { ok: true, key });
  const pending = unlockProfileInput(descriptor, input, signal, device);
  controller.abort();
  assert.equal((await pending).ok, false);
  assert.equal((await unlockProfileInput(descriptor, input, signal, device)).ok, false);
  assert.equal(attempts, 2);
});
