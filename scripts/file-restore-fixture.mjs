import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// 呼び出し元の一覧と絞り込みを保つため、書き出しと復元を同じ試験用タブで行う。
export async function checkFileRestore(page, name, expectedCloudUrl) {
  const url = new URL(page.url());
  assert.ok(url.protocol === 'chrome-extension:' || url.origin === 'https://file-cards.invalid');
  assert.equal(url.pathname, '/index.html');
  const prefix = 'file-restore-' + randomUUID() + '-';
  const backup = prefix + 'fixture.jsonl';
  const tab = await page.context().newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.name));

  async function openData() {
    await tab.locator('.settings-button').click();
    await tab.locator('#settings-tab-data').click();
  }

  const title = tab.locator('a.page-title').and(tab.getByRole('link', { name, exact: true }));
  const card = tab.locator('.post-grid .post-card').filter({ has: title });
  async function checkLink(container) {
    const link = container.locator('a.page-title');
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), expectedCloudUrl);
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  }

  try {
    await tab.addInitScript(
      ({ prefix, backup }) => {
        // 実際のファイル選択を開かず、一時プロファイルの OPFS にだけ書き込む。
        window.showSaveFilePicker = async () => {
          const directory = await navigator.storage.getDirectory();
          return directory.getFileHandle(backup, { create: true });
        };
        if (new URL(location.href).searchParams.get('restore') !== prefix) return;

        // 他端末を模擬する。復元先の変更通知も元の一覧へ送らない。
        const open = indexedDB.open.bind(indexedDB);
        indexedDB.open = (name, ...args) => open(prefix + name, ...args);
        window.BroadcastChannel = class extends BroadcastChannel {
          constructor(name) {
            super(prefix + name);
          }
        };
      },
      { prefix, backup },
    );

    await tab.goto(url.href);
    await title.waitFor();
    await openData();
    await tab.getByRole('button', { name: '本文を含めてバックアップ', exact: true }).click();
    await tab
      .locator('#transfer-export-status[data-state="done"]')
      .filter({ hasText: '件を書き出しました' })
      .waitFor();

    url.searchParams.set('restore', prefix);
    await tab.goto(url.href);
    await tab.locator('.empty-state').waitFor();
    await openData();
    let confirmed = false;
    tab.on('dialog', async (dialog) => {
      if (
        confirmed ||
        dialog.type() !== 'confirm' ||
        !dialog.message().includes('既存のデータを残して取り込みますか')
      ) {
        errors.push('Unexpected dialog');
        return dialog.dismiss();
      }
      confirmed = true;
      await dialog.accept();
    });
    await tab.locator('.upload-area input').evaluate(async (input, backup) => {
      const directory = await navigator.storage.getDirectory();
      const file = await (await directory.getFileHandle(backup)).getFile();
      const data = new DataTransfer();
      data.items.add(file);
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, backup);
    const status = tab.locator('#transfer-import-status[data-state="done"]');
    await status.waitFor();
    assert.equal(confirmed, true);
    assert.match(await status.innerText(), /追加 [1-9][\d,]*件、本文復元 [\d,]+件、スキップ 0件/);
    await tab.keyboard.press('Escape');
    await tab.locator('dialog[open]').waitFor({ state: 'hidden' });

    await checkLink(card);
    await card.locator('.file-data-open').click();
    const modal = tab.locator('dialog[open]');
    await modal.locator('.file-choice').first().waitFor();
    assert.equal(await modal.locator('.file-details').count(), 0);
    await tab.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    await card.waitFor();
    assert.equal(await card.locator('.pdf-thumbnail img').count(), 0);

    // 表紙の描画待ちによる誤判定を避け、復元先DBにコピー、参照、端末専用の検索情報がないことを確かめる。
    const stored = await tab.evaluate(async () => {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const meta = database.transaction('meta').objectStore('meta');
        const count = await new Promise((resolve, reject) => {
          const request = meta.getAllKeys();
          request.onsuccess = () =>
            resolve(request.result.filter((k) => /^(?:local-file:|file-cache[:\-])/.test(k)).length);
          request.onerror = () => reject(request.error);
        });
        return { database: database.name, count };
      } finally {
        database.close();
      }
    });
    assert.deepEqual(stored, { database: prefix + 'truefav', count: 0 });
    assert.deepEqual(errors, []);
  } finally {
    await tab.close();
    await page.bringToFront();
  }
}
