import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as fakeDb } from 'fake-indexeddb';
import { request } from '../src/lib/indexed-db';
import type { BackupState } from '../src/lib/auto-backup';
import {
  countPending,
  markAllPending,
  markSynced,
  pendingKind,
  removePosts,
  saveNote,
} from '../src/lib/repository';
import {
  backupCondition,
  diagnosticReport,
  lowSpace,
  rememberFailure,
  usagePercent,
  usesSync,
} from '../src/lib/storage-health';
import type { SyncState } from '../src/lib/sync';

test('容量が不明なときに安全・容量不足のどちらも断定せず、9割を境に警告する', () => {
  for (const sample of [
    undefined,
    {},
    { quota: 0, usage: 0 },
    { quota: 50, usage: -1 },
    { quota: Infinity, usage: 2 },
    { quota: 5, usage: NaN },
  ]) {
    assert.equal(usagePercent(sample), undefined);
    assert.equal(lowSpace(usagePercent(sample)), false);
  }
  assert.equal(lowSpace(usagePercent({ quota: 1000, usage: 899 })), false);
  assert.equal(lowSpace(usagePercent({ quota: 1000, usage: 900 })), true);
  assert.equal(usagePercent({ quota: 1000, usage: 1001 }), 100);
});

test('自動バックアップの作成と日々の確認を区別し、設定やフォルダーの異常を優先する', () => {
  const backup: BackupState = { enabled: true, history: [], mirrors: [] };
  assert.equal(backupCondition(), 'unknown');
  assert.equal(backupCondition(backup), 'waiting');
  assert.equal(backupCondition(backup, false), 'paused');
  assert.equal(
    backupCondition({ ...backup, protection: { id: 'locked', salt: 'fixture', proof: 'fixture' } }),
    'locked',
  );
  backup.history.push({ key: 'record', at: 1, hash: 'hash', count: 1, articles: 0, size: 12 });
  const now = Date.now();
  assert.equal(backupCondition(backup, true, now), 'overdue');
  backup.checked = now - 86400000;
  assert.equal(backupCondition(backup, true, now), 'on');
  assert.equal(backupCondition(backup, true, now + 86400001), 'overdue');
  backup.problem = 'folder';
  assert.equal(backupCondition(backup), 'folder-error');
  backup.problem = 'archive';
  assert.equal(backupCondition(backup), 'archive-error');
  backup.enabled = false;
  assert.equal(backupCondition(backup), 'off');
});

test('ローカル保存や起動中の待機は未同期として警告しない', () => {
  assert(!usesSync({ status: 'local' }));
  assert(!usesSync({ status: 'standby' }));
  assert(!usesSync({ status: 'standby', otherTab: 'local' }));
  assert(!usesSync({ status: 'standby', otherTab: 'unknown' }));
  assert(usesSync({ status: 'standby', otherTab: 'connected' }));
  assert(usesSync({ status: 'error', provider: 'googledrive', needsReconnect: true }));
});

test('送信待ちは同じメモを1件とし、削除した変更も含める', async (t) => {
  assert.equal(indexedDB, fakeDb);
  // キュー全体の分類を調べるため、ほかの試験からの未送信データを引き継がない。
  await request(fakeDb.deleteDatabase('truefav'));
  t.after(async () => {
    await request(fakeDb.deleteDatabase('truefav'));
  });
  const before = await countPending();
  const first = await saveNote({ memo: '待ち件数の試験' });
  assert.equal(await countPending(), before + 1);
  const updated = await saveNote({ memo: '待ち件数の試験続き' }, first);
  assert.equal(await countPending(), before + 1);
  await markSynced(updated.id, updated.updatedAt);
  assert.equal(await countPending(), before);
  assert.equal(await pendingKind(), 'none');
  await markAllPending();
  assert.equal(await pendingKind(), 'recheck');
  const other = await saveNote({ memo: '同期中に追加' });
  assert.equal(await pendingKind(), 'mixed');
  await markSynced(other.id, other.updatedAt);
  await removePosts([updated.id]);
  assert.equal(await countPending(), before + 1);
  assert.equal(await pendingKind(), 'changes');
});

test('診断情報は既知の分類だけに絞り、保存した値・エラー内容・生の利用環境を含めない', () => {
  const privateValue = 'https://user@example.invalid/?credential=secret#個人用カード';
  const info = {
    version: '0.19.3',
    web: true,
    supported: true,
    loadFailed: false,
    sync: {
      status: 'error',
      provider: 'googledrive',
      address: privateValue,
      message: privateValue,
      lastSynced: privateValue,
      pendingMemoCount: 1927,
      needsReconnect: true,
    } as SyncState,
    userAgent: 'Windows NT 10.0 Chrome/223.3829.52.53 ' + privateValue,
    backup: {
      enabled: true,
      problem: 'folder',
      history: [],
      mirrors: [{ name: privateValue, hash: privateValue, size: 217, modified: 3 }],
    } as BackupState,
    pending: 'mixed' as const,
    percent: 96,
  };
  rememberFailure(new DOMException(privateValue, 'QuotaExceededError'));
  assert.equal(
    diagnosticReport(info),
    [
      'TrueFav 0.19.3 / web',
      'Platform: Windows / Chromium',
      'Library: no-read-error',
      'Sync: error / googledrive / reconnect / review',
      'Sync queue: yes',
      'Sync phase: paused / reconnect',
      'Queue contents: mixed',
      'Auto backup: folder-error',
      'Browser storage: low',
      'Last operation error (tab): quota',
    ].join('\n'),
  );
  const mobile = diagnosticReport({ ...info, mobile: true, version: '0.9.0' });
  assert.match(mobile, /^TrueFav 0\.9\.0 \/ mobile\n/);
  assert.match(mobile, /App storage: low\nLast operation error \(app\): quota/);
  assert.ok(!mobile.includes(privateValue));
  const malformed = {
    ...info,
    version: privateValue,
    sync: { status: privateValue, provider: privateValue } as unknown as SyncState,
  };
  rememberFailure(new Error(privateValue));
  assert.doesNotMatch(
    diagnosticReport(malformed),
    /example|credential|5843|1927|3829|secret|個人用カード|96/,
  );
  assert.match(diagnosticReport(malformed), /error \(tab\): other/);
});

test('同期の段階と確認待ちの種類を区別し、件数や任意の文字列を診断情報に出さない', () => {
  const report = (sync: SyncState, pending?: import('../src/lib/repository').PendingKind) =>
    diagnosticReport({
      version: '0.20.3',
      web: true,
      supported: false,
      userAgent: '',
      loadFailed: false,
      sync,
      pending,
    });
  const syncing = { status: 'syncing', provider: 'dropbox', fullCheck: 'startup' } as const;
  for (const phase of [
    'checking',
    'preparing',
    'receiving',
    'sending',
    'verifying',
    'retiring',
    'finishing',
  ] as const) {
    const text = report(
      { ...syncing, progress: { phase, received: 5843, total: 5843, done: 5843 } },
      'recheck',
    );
    assert.ok(text.includes('Sync phase: ' + phase + ' / startup'));
    assert.match(text, /Queue contents: recheck/);
    assert.doesNotMatch(text, /5843/);
  }
  const articles = report(
    {
      ...syncing,
      fullCheck: 'connection',
      progress: { phase: 'articles', sending: 0, receiving: 1, done: 0 },
    },
    'none',
  );
  assert.match(articles, /Sync queue: no\nSync phase: receiving articles \/ connection/);
  assert.match(
    report({ status: 'standby', otherTab: 'syncing' }, 'changes'),
    /Sync phase: other tab\nQueue contents: changes/,
  );
  assert.match(report({ status: 'error', provider: 'dropbox' }), /Sync phase: paused \/ error/);
  const privateText = 'secret-private-value';
  const malformed = {
    ...syncing,
    fullCheck: privateText,
    progress: { phase: privateText },
  } as unknown as SyncState;
  assert.doesNotMatch(report(malformed, privateText as never), /secret|private/);
});
