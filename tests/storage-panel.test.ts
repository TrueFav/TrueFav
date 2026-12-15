import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import config from '../truefav.config.json';
import { currentLanguage, setLanguage } from '../src/lib/i18n';

test('クラウド未設定の拡張では、同梱した接続ガイドだけを案内する', async (t) => {
  const window = new Window();
  const chrome = {
    runtime: { id: 'test', getManifest: () => ({}) },
    identity: {
      getAuthToken: () => assert.fail('認証を開始しない'),
      launchWebAuthFlow: () => assert.fail('認証を開始しない'),
      getRedirectURL: (name: string) => 'https://test.chromiumapp.org/' + name,
    },
  };
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    location: window.location,
    chrome,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const { createStoragePanel } = await import('../src/ui/storage-panel');
  const { panelUpdates } = await import('../src/ui/dialogs');
  const previousSync = panelUpdates.sync;
  const previousKey = config.dropboxAppKey;
  const language = currentLanguage();
  t.after(() => {
    panelUpdates.sync = previousSync;
    config.dropboxAppKey = previousKey;
    setLanguage(language);
    return window.happyDOM.close();
  });

  function show(provider: 'googledrive' | 'dropbox') {
    const box = document.createElement('dialog');
    box.open = true;
    createStoragePanel(box, () => {})(box);
    box.querySelector<HTMLButtonElement>('#provider-tab-' + provider)!.click();
    return box;
  }

  config.dropboxAppKey = '';
  setLanguage('ja');
  for (const provider of ['googledrive', 'dropbox'] as const) {
    const box = show(provider);
    assert.equal(box.querySelector('.provider-guide-link')?.getAttribute('href'), './setup.html#' + provider);
    assert.equal(box.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled, true);
  }

  // Chromium版と未設定Chrome版はどちらも oauth2 を持たない。ガイドの有無で区別する。
  document.documentElement.dataset.setupGuide = 'false';
  for (const provider of ['googledrive', 'dropbox'] as const) {
    const box = show(provider);
    assert.equal(box.querySelector('.provider-guide-link'), null);
    assert.match(box.textContent!, /この拡張版では接続できません/);
  }

  // Chrome専用のガイドがなくても、設定済みのDropboxは従来どおり使える。
  config.dropboxAppKey = 'test-key';
  const ready = show('dropbox');
  assert.match(ready.textContent!, /https:\/\/test\.chromiumapp\.org\/dropbox/);
  assert.equal(ready.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled, false);
});
