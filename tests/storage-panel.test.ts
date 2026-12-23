import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import config from '../truefav.config.json';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import type { SyncProgress } from '../src/lib/sync';

async function storageDialog(t: TestContext, window: Window, chrome?: unknown) {
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    location: window.location,
    chrome,
    // この試験だけを実行したときもタブ間通信用のチャンネルを開かない。
    BroadcastChannel: undefined,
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
  const previousStop = panelUpdates.stopPendingChanges;
  const previousAdvice = panelUpdates.stopSyncAdvice;
  const language = currentLanguage();
  t.after(() => {
    panelUpdates.stopPendingChanges?.();
    panelUpdates.stopPendingChanges = previousStop;
    panelUpdates.stopSyncAdvice?.();
    panelUpdates.stopSyncAdvice = previousAdvice;
    library.sync = oldState;
    panelUpdates.sync = previousSync;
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

  return { show, library, panelUpdates };
}

test('利用者の接続画面には、開発者用の設定や登録先を表示しない', async (t) => {
  const { show, library, panelUpdates } = await storageDialog(t, new Window(), {
    runtime: { id: 'test', getManifest: () => ({}) },
    identity: {
      getAuthToken: () => assert.fail('認証を開始しない'),
      launchWebAuthFlow: () => assert.fail('認証を開始しない'),
      getRedirectURL: (name: string) => 'https://test.chromiumapp.org/' + name,
    },
  });
  const previousKey = config.dropboxAppKey;
  t.after(() => {
    config.dropboxAppKey = previousKey;
  });
  config.dropboxAppKey = '';
  for (const language of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
    setLanguage(language);
    for (const provider of ['googledrive', 'dropbox'] as const) {
      const box = show(provider);
      const panel = box.querySelector('#provider-panel')!;
      assert.equal(panel.querySelector('a'), null);
      assert.equal(panel.querySelector('.packed-sync'), null);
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
  for (const otherTab of [
    'unknown',
    'local',
    'connecting',
    'connected',
    'syncing',
    'error',
    'review',
  ] as const) {
    library.sync = { status: 'standby', otherTab };
    panelUpdates.sync!();
    const status = ready.querySelector('.connection-status')!;
    assert.match(
      status.querySelector('strong.sync-tab-action')!.textContent!,
      /ほかのTrueFavタブをすべて閉じ/,
    );
    assert.match(
      status.querySelector('.sync-tab-action + .sync-tab-detail')!.textContent!,
      /このタブが自動で引き継ぎ/,
    );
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
  library.sync = { status: 'standby', otherTab: 'local', loginPending: true };
  panelUpdates.sync!();
  const notice = ready.querySelector('.connection-status')!;
  assert.match(
    notice.querySelector('strong.sync-tab-action')!.textContent!,
    /このタブは再読み込みせず、ほかのTrueFavタブをすべて閉じ/,
  );
  assert.match(notice.querySelector('.sync-tab-detail')!.textContent!, /閉じる前に保存/);
  assert.equal(submit.disabled, true);
  library.sync = { status: 'local' };
  panelUpdates.sync!();
  assert.equal(ready.querySelector('.sync-tab-action'), null);
  assert.doesNotMatch(ready.textContent!, /先に開いたTrueFav/);
  assert.equal(submit.disabled, false);
});

test('DriveとDropboxの接続前後にまとめて同期の注意を表示し、切り替え操作は求めない', async (t) => {
  const browser = new Window({ url: 'https://fixture.example/index.html' });
  browser.document.head.innerHTML =
    '<meta name="truefav-google-client" content="fixture.apps.googleusercontent.com">';
  const { show, library, panelUpdates } = await storageDialog(t, browser);
  const previousKey = config.dropboxAppKey;
  t.after(() => {
    config.dropboxAppKey = previousKey;
  });
  config.dropboxAppKey = 'test-key';
  Object.defineProperty(browser, 'confirm', { value: () => assert.fail('確認を求めない') });
  setLanguage('ja');
  for (const provider of ['googledrive', 'dropbox'] as const) {
    library.sync = { status: 'local' };
    const box = show(provider);
    document.body.append(box);
    const checkNotice = () => {
      assert.equal(box.querySelectorAll('.packed-sync').length, 1);
      const notice = box.querySelector('.packed-sync')!;
      assert.equal(notice.querySelector('input, button, select, [role=switch]'), null);
      assert.match(notice.textContent!, /まとめて同期.*旧版.*バックアップ.*すべての端末.*0\.21\.2以降/);
      assert.match(notice.textContent!, /メイン.*自動.*読み直して.*照合.*変更のない.*個別ファイルだけを削除/);
      assert.match(
        notice.textContent!,
        /空き容量.*中断.*手動で削除せずに再同期.*JSONL.*先に同期.*新しい端末/,
      );
    };
    checkNotice();
    assert.equal(library.sync.status, 'local');
    library.sync = { status: 'connected', provider };
    panelUpdates.sync!();
    checkNotice();
    box.querySelector<HTMLButtonElement>('#provider-tab-remotestorage')!.click();
    assert.equal(box.querySelector('.packed-sync'), null);
    box.remove();
  }
});

test('Web版のDriveで認証が切れたら再接続、通信エラーなら再同期を案内する', async (t) => {
  const window = new Window({ url: 'https://fixture.example/index.html' });
  const client = window.document.createElement('meta');
  client.name = 'truefav-google-client';
  client.content = 'fixture.apps.googleusercontent.com';
  window.document.head.append(client);
  const { show, library, panelUpdates } = await storageDialog(t, window);
  setLanguage('ja');

  library.sync = { status: 'error', provider: 'googledrive', needsReconnect: true };
  const box = show('googledrive');
  const submit = box.querySelector<HTMLButtonElement>('#provider-panel button[type=submit]')!;
  function available(label: string) {
    const button = Array.from(box.querySelectorAll<HTMLButtonElement>('.storage-actions button')).find(
      (item) => item.textContent === label,
    );
    return !!button && !button.disabled && !button.closest('[hidden]');
  }

  assert.equal(submit.textContent, 'Google Driveに再接続');
  assert.equal(submit.hidden || submit.disabled, false);
  assert.equal(available('今すぐ同期'), false);
  assert.equal(available('接続を解除'), true);

  library.sync = { status: 'error', provider: 'googledrive', message: '通信エラー' };
  panelUpdates.sync!();
  assert.equal(available('今すぐ同期'), true);

  // Googleから戻ったタブは、同期を引き継ぐまで認証結果を保持している。
  const status = box.querySelector('.connection-status')!;
  library.sync = { status: 'standby', otherTab: 'error', loginPending: true };
  panelUpdates.sync!();
  assert.match(status.textContent!, /再読み込み/);
  assert.equal(submit.disabled, true);
  assert.equal(available('今すぐ同期'), false);
  assert.equal(available('接続を解除'), false);

  library.sync = { status: 'connected', provider: 'googledrive' };
  panelUpdates.sync!();
  assert.doesNotMatch(status.textContent!, /再読み込み/);
  assert.equal(submit.hidden, true);
  assert.equal(available('今すぐ同期'), true);
});

test('Driveの認証期限の目安は最終同期と別の行に表示し、担当を離れたら消す', async (t) => {
  const { show, library, panelUpdates } = await storageDialog(
    t,
    new Window({ url: 'https://fixture.example/index.html' }),
  );
  setLanguage('ja');
  const current = {
    status: 'connected',
    provider: 'googledrive',
    lastSynced: '2026-12-16T01:30:00Z',
    driveExpiresAt: Date.parse('2026-12-16T02:24:00Z'),
    token: 'private-fixture-token',
  } as const;
  library.sync = current;
  const summary = show('googledrive').querySelector('.connection-status')!;
  const lines = () => Array.from(summary.querySelectorAll('small'), (node) => node.textContent);
  const expiry = new Date(current.driveExpiresAt);
  assert.deepEqual(lines(), [
    '最終同期：' + new Date(current.lastSynced).toLocaleString('ja'),
    '認証期限の目安：' + expiry.toLocaleString('ja'),
  ]);
  assert.ok(!summary.innerHTML.includes(current.token));
  assert.ok(!summary.innerHTML.includes(String(current.driveExpiresAt)));

  library.sync = { ...current, status: 'syncing' };
  panelUpdates.sync!();
  assert.equal(summary.querySelector('strong')?.textContent, '同期しています…');
  assert.equal(lines()[0], '前回の同期完了：' + new Date(current.lastSynced).toLocaleString('ja'));
  library.sync = { ...current, status: 'syncing', fullCheck: 'connection', lastSynced: undefined };
  panelUpdates.sync!();
  assert.equal(summary.querySelector('strong')?.textContent, '接続時の全件照合中…');
  assert.equal(lines()[0], '初回の同期はまだ完了していません。');

  const step = (progress: SyncProgress) => {
    library.sync = { ...library.sync, progress };
    panelUpdates.syncProgress!();
    return summary.querySelector('.sync-progress')?.textContent;
  };
  assert.equal(
    step({ phase: 'preparing', done: 60, total: 100 }),
    '端末のカードを確認中… 確認済み 60 / 100件',
  );
  assert.equal(step({ phase: 'checking', done: 0, total: 0 }), 'カードを照合中…');
  assert.equal(step({ phase: 'receiving', received: 7 }), 'カードを受信中… 受信済み 7件');
  assert.equal(step({ phase: 'sending', total: 3 }), 'カードを送信中… 送信対象 3件');
  assert.equal(step({ phase: 'verifying', done: 2, total: 12 }), '保存先を確認中… 確認済み 2 / 12件');
  assert.equal(step({ phase: 'retiring', done: 2, total: 3 }), '旧ファイルを整理中… 2 / 3ファイル');
  assert.equal(
    step({ phase: 'articles', done: 6, total: 15, sending: 1, receiving: 2 }),
    '記事本文を送受信中… 確認済み 6 / 15件',
  );
  assert.equal(summary.querySelector('strong')?.textContent, '接続時の全件照合中…');
  for (const [language, text, retiring] of [
    ['en', 'Checking cards… Checked: 1 of 7', 'Removing old card files… 1 of 7 files'],
    ['ko', '카드 대조 중… 확인한 항목 1 / 7건', '기존 카드 파일 정리 중… 파일 1 / 7개'],
    ['zh-CN', '正在核对卡片… 已核对 1 / 7 项', '正在清理旧版卡片文件… 1 / 7 个文件'],
    ['zh-TW', '正在核對卡片… 已核對 1 / 7 項', '正在清理舊版卡片檔案… 1 / 7 個檔案'],
  ]) {
    setLanguage(language);
    assert.equal(step({ phase: 'checking', done: 1, total: 7 }), text);
    assert.equal(step({ phase: 'retiring', done: 1, total: 7 }), retiring);
  }

  setLanguage('en');
  library.sync = {
    ...current,
    status: 'error',
    driveRejected: true,
    needsReconnect: true,
    message: 'Google Drive rejected access before the expected expiry.',
  };
  panelUpdates.sync!();
  assert.equal(lines().at(-1), 'Estimated authorization expiry: ' + expiry.toLocaleString('en'));
  assert.match(summary.textContent!, /rejected access before the expected expiry/);
  assert.equal(summary.querySelector('.sync-progress'), null);

  library.sync = { status: 'standby', otherTab: 'connected' };
  panelUpdates.sync!();
  assert.deepEqual(lines(), []);
  assert.ok(!summary.textContent!.includes(expiry.toLocaleString('en')));

  library.sync = { ...current, driveExpiresAt: Number.NaN };
  panelUpdates.sync!();
  assert.equal(lines().length, 1);
  assert.doesNotMatch(summary.textContent!, /Invalid Date|expiry/);
});

test('同期の遅れと失敗で次の操作を切り替え、再開時には案内を消す', async (t) => {
  const browser = new Window();
  const { show, library, panelUpdates } = await storageDialog(t, browser);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const network = { onLine: true };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: network });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  const { syncingLabel } = await import('../src/ui/sync-status');
  for (const language of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
    setLanguage(language);
    library.sync = {
      status: 'syncing',
      provider: 'googledrive',
      fullCheck: 'startup',
      progress: { phase: 'checking', done: 2, total: 4 },
    };
    const dialog = show('googledrive');
    const advice = dialog.querySelector<HTMLElement>('.sync-advice')!;
    const first = syncingLabel(library.sync);
    assert.ok(advice.hidden);
    library.sync.delayed = true;
    panelUpdates.syncProgress!();
    assert.notEqual(syncingLabel(library.sync), first);
    assert.ok(!advice.hidden);
    assert.match(advice.textContent!, /15/);
    network.onLine = false;
    browser.dispatchEvent(new browser.Event('offline'));
    assert.match(advice.textContent!, /オフライン|offline|오프라인|离线|離線/);
    network.onLine = true;
    browser.dispatchEvent(new browser.Event('online'));
    assert.match(advice.textContent!, /15/);
    assert.ok(dialog.querySelector<HTMLButtonElement>('.storage-actions button')!.disabled);
    library.sync.delayed = false;
    panelUpdates.syncProgress!();
    assert.ok(advice.hidden);
    library.sync = { status: 'error', provider: 'googledrive', message: 'Test' };
    panelUpdates.sync!();
    assert.ok(!advice.hidden);
    assert.match(advice.textContent!, /バックアップ|backup|백업|备份|備份/);
    library.sync.needsReconnect = true;
    panelUpdates.sync!();
    assert.ok(advice.hidden);
    library.sync = { status: 'connected', provider: 'googledrive' };
    panelUpdates.sync!();
    assert.equal(dialog.querySelector('.sync-advice'), null);
  }
});
