import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';

test('Android版のテスト参加手順はWeb版のインストールと分け、設置先と言語を維持する', async (t) => {
  const window = new Window({ url: 'https://example.org/truefav/index.html' });
  const original = currentLanguage();
  t.after(() => {
    setLanguage(original);
    return window.happyDOM.close();
  });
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

  const { webSharing } = await import('../src/ui/web-sharing');
  const labels = new Set<string>();
  for (const lang of Object.keys(languages)) {
    setLanguage(lang);
    const panel = document.createElement('div');
    webSharing(panel);
    const link = panel.querySelector<HTMLAnchorElement>('.sharing-guide a.android-test');
    assert.ok(link);
    const suffix = lang === 'ja' ? '' : lang + '/';
    assert.equal(link.href, 'https://example.org/truefav/about/' + suffix + '#android-test');
    assert.ok(link.relList.contains('noopener'));
    assert.ok(link.relList.contains('noreferrer'));
    assert.ok(panel.querySelector('.web-install')?.textContent?.includes('Chrome'));
    assert.equal(panel.querySelector('.shortcut-guide .android-test'), null);
    labels.add(link.textContent!);
  }
  assert.equal(labels.size, Object.keys(languages).length);
});
