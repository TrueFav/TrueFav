import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import config from '../truefav.config.json';
import { currentLanguage, setLanguage } from '../src/lib/i18n';

test('利用者の接続画面には、開発者用の設定や登録先を表示しない', async (t) => {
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
  const { library } = await import('../src/ui/library-state');
  const oldState = library.sync;
  const previousSync = panelUpdates.sync;
  const previousKey = config.dropboxAppKey;
  const language = currentLanguage();
  t.after(() => {
    library.sync = oldState;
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
  for (const language of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
    setLanguage(language);
    for (const provider of ['googledrive', 'dropbox'] as const) {
      const box = show(provider);
      const panel = box.querySelector('#provider-panel')!;
      assert.equal(panel.querySelector('a'), null);
      assert.doesNotMatch(panel.textContent!, /setup|redirect|URI|chromiumapp|準備|リダイレクト|設定が必要/i);
      assert.equal(panel.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled, true);
    }
  }

  setLanguage('ja');
  config.dropboxAppKey = 'test-key';
  const ready = show('dropbox');
  assert.doesNotMatch(ready.textContent!, /chromiumapp|Redirect|登録します/);
  const submit = ready.querySelector<HTMLButtonElement>('button[type=submit]')!;
  assert.equal(submit.disabled, false);

  library.sync = { status: 'connected', provider: 'dropbox', lastSynced: '2026-12-01T00:00:00Z' };
  panelUpdates.sync!();
  assert.equal(submit.hidden, true);
  assert.match(ready.textContent!, /最終同期/);
  library.sync = { status: 'error', provider: 'dropbox', message: 'Dropboxにもう一度接続してください。' };
  panelUpdates.sync!();
  assert.match(ready.querySelector('.connection-status')!.textContent!, /もう一度接続/);
  assert.equal(submit.hidden || submit.disabled, false);

  // 他のタブの接続状況が変わっても、待機中のタブからは接続を始めない。
  for (const otherTab of ['unknown', 'local', 'connected', 'syncing', 'error', 'review'] as const) {
    library.sync = { status: 'standby', otherTab };
    panelUpdates.sync!();
    const status = ready.querySelector('.connection-status')!;
    assert.match(status.textContent!, /先に開いたTrueFav/);
    assert.match(status.textContent!, /このタブが自動で引き継ぎます/);
    assert.match(ready.querySelector('#provider-tab-dropbox')!.textContent!, /別タブで操作/);
    assert.equal(
      status.textContent!.includes('このタブで保存した変更も'),
      otherTab === 'connected' || otherTab === 'syncing',
    );
    assert.equal(status.textContent!.includes('別のタブで同期中'), otherTab === 'syncing');
    assert.equal(status.classList.contains('has-error'), otherTab === 'error' || otherTab === 'review');
    assert.equal(submit.disabled, true);
  }
  library.sync = { status: 'local' };
  panelUpdates.sync!();
  assert.doesNotMatch(ready.textContent!, /先に開いたTrueFav/);
  assert.equal(submit.disabled, false);
});
