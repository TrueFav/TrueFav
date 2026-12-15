import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { createJobs } from '../src/integrations/automation/jobs';

test('一覧を更新したときは登録した全機能を呼び、時間が経ったときは定期処理だけを呼ぶ', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const backups = t.mock.fn(() => {});
  const share = t.mock.fn(() => {});
  const jobs = createJobs([{ schedule: backups, intervalMs: 100 }, { schedule: share }], assert.fail);

  jobs.afterRefresh();
  jobs.start();
  jobs.start();
  t.mock.timers.tick(100);
  assert.equal(backups.mock.callCount(), 2);
  assert.equal(share.mock.callCount(), 1);

  jobs.stop();
  t.mock.timers.tick(100);
  assert.equal(backups.mock.callCount(), 2);
  jobs.start();
  t.mock.timers.tick(100);
  assert.equal(backups.mock.callCount(), 3);
  jobs.stop();
});

test('追加機能をすべて外しても、予約に失敗する機能があっても、残った処理を続行する', async (t) => {
  let errors = 0;
  const empty = createJobs([], () => {
    errors++;
  });
  empty.start();
  empty.afterRefresh();
  empty.stop();
  assert.equal(errors, 0);

  const working = t.mock.fn(() => {});
  const jobs = createJobs(
    [
      {
        schedule() {
          throw new Error('unavailable');
        },
      },
      {
        schedule: async () => {
          throw new Error('unavailable');
        },
      },
      { schedule: working },
    ],
    () => {
      errors++;
    },
  );
  jobs.afterRefresh();
  await Promise.resolve();
  assert.equal(errors, 2);
  assert.equal(working.mock.callCount(), 1);
});

test('設定欄を描けない機能があっても、既存の履歴の復元と自動処理の停止ができる', async (t) => {
  const window = new Window();
  for (const name of ['document', 'location'] as const) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const language = currentLanguage();
  setLanguage('ja');
  t.after(() => {
    setLanguage(language);
    return window.happyDOM.close();
  });

  const { recoveryControls } = await import('../src/ui/backup-panel');
  const { mcpControls } = await import('../src/ui/mcp-panel');
  const { clearPanelUpdates, panelUpdates } = await import('../src/ui/dialogs');
  t.after(clearPanelUpdates);
  const panel = document.createElement('div');
  document.body.append(panel);
  const view = { async refresh() {}, render() {}, renderGrid() {} };

  // 最初の読み込みが終わった後で、履歴と共有設定がある状態を画面に通知する。
  function brokenJob() {
    let ready!: () => void;
    const loaded = new Promise<void>((resolve) => {
      ready = resolve;
    });
    return {
      loaded,
      schedule() {},
      showSettings() {
        ready();
        throw new Error('broken settings');
      },
    };
  }
  const backups = brokenJob(),
    mcp = brokenJob();
  recoveryControls(panel, view, backups);
  mcpControls(panel, mcp);
  await Promise.all([backups.loaded, mcp.loaded]);

  panelUpdates.backups!({
    enabled: true,
    mirrors: [],
    history: [{ key: 'file', at: 1, size: 123, count: 4, articles: 1, hash: 'test' }],
  });
  panelUpdates.mcp!({
    name: 'shared.jsonl',
    tag: 'AI',
    count: 2,
    updatedAt: 1,
    articles: false,
    memos: false,
    images: false,
  });

  const buttons = [...panel.querySelectorAll('button')].map((button) => button.textContent);
  assert.ok(buttons.includes('自動バックアップを停止'));
  assert.ok(buttons.includes('復元'));
  assert.ok(buttons.includes('JSONL'));
  assert.ok(buttons.includes('自動更新を停止'));
  assert.ok(panel.textContent?.includes('shared.jsonl'));
});
