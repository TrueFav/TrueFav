// node scripts/browser-extension-upgrade-check.mjs 展開した旧版 展開した新版 [公開鍵入りmanifest.json]
// ストアのZIPは変更せず、同じ公開鍵を付けた一時コピーを同じテスト用プロファイルで入れ替える。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const [oldDir, newDir, keyFile] = process.argv.slice(2).map((arg) => resolve(arg));
assert.ok(oldDir && newDir && oldDir !== newDir, '旧版と新版の異なるフォルダーを指定してください');
const id = 'fccbmenenimjnpoimmbdpjmdbelmikeo';
const url = 'https://walk.example/paths/spring';
const title = '木陰の散歩道';
const memo = '次は駅前の店で絵葉書を探す';
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));
const key = keyFile && (await readJSON(keyFile)).key;
const before = await readJSON(join(oldDir, 'manifest.json'));
const after = await readJSON(join(newDir, 'manifest.json'));
const versions = [
  '0.19.2',
  '0.19.4',
  '0.19.5',
  '0.19.6',
  '0.19.7',
  '0.19.8',
  '0.19.9',
  '0.20.0',
  '0.20.1',
  '0.20.2',
  '0.20.3',
  '0.20.4',
  '0.20.5',
  '0.20.6',
  '0.21.0',
  '0.21.1',
  '0.21.2',
  '0.21.3',
  '0.21.4',
  '0.21.5',
  '0.22.0',
  '0.22.1',
  '0.22.2',
  '0.22.3',
  '0.22.4',
  '0.23.0',
  '0.23.1',
  '0.23.2',
  '0.23.3',
  '0.24.0',
  '0.24.1',
  '0.25.0',
  '0.25.1',
  '0.25.2',
  '0.25.3',
  '0.25.4',
  '0.25.5',
  '0.25.6',
  '0.25.7',
  '0.25.8',
  '0.26.0',
  '0.26.1',
  '0.26.2',
  '0.27.0',
  '0.27.1',
  '0.27.2',
  '0.27.3',
  '0.28.0',
  '0.28.1',
  '0.28.2',
  '0.29.0',
];
const atLeast = (manifest, version) => versions.indexOf(manifest.version) >= versions.indexOf(version);
const hasPanel = atLeast(after, '0.19.9');
const hasPagePanel = atLeast(after, '0.20.1');
const hadStandardPanel = atLeast(before, '0.19.9') && !atLeast(before, '0.20.1');
const usesStandardPanel = hasPanel && !hasPagePanel;
const searchRequired = atLeast(after, '0.20.5');
assert.ok(
  versions.includes(before.version) && versions.indexOf(before.version) < versions.indexOf(after.version),
);
for (const manifest of [before, after]) {
  manifest.key ??= key;
  assert.ok(manifest.key, 'ストア版の公開鍵が必要です');
  const hash = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex');
  const actual = hash.slice(0, 32).replace(/./g, (hex) => String.fromCharCode(97 + parseInt(hex, 16)));
  assert.equal(actual, id);
}
// 標準パネルの権限は0.19.9・0.20.0のみ。更新だけでアイコンの権限は付かない。
assert.equal(before.permissions.includes('sidePanel'), hadStandardPanel);
if (usesStandardPanel) assert.deepEqual(after.side_panel, { default_path: 'side-panel.html' });
if (hasPagePanel) {
  assert.equal(after.side_panel, undefined);
  assert.deepEqual(
    after.optional_permissions,
    atLeast(after, '0.21.0')
      ? [
          'favicon',
          'tabs',
          'bookmarks',
          ...(atLeast(after, '0.25.5') ? ['webRequest'] : []),
          ...(atLeast(after, '0.26.2') ? ['history'] : []),
        ]
      : searchRequired
        ? ['favicon', 'tabs']
        : ['favicon', 'search', 'tabs'],
  );
} else {
  assert.deepEqual(after.optional_permissions, before.optional_permissions);
}
const expectedGrants = before.permissions.filter((key) => key !== 'sidePanel');
if (usesStandardPanel) expectedGrants.push('sidePanel');
if (searchRequired && !expectedGrants.includes('search')) expectedGrants.push('search');
if (atLeast(after, '0.25.5') && !expectedGrants.includes('declarativeNetRequestWithHostAccess'))
  expectedGrants.push('declarativeNetRequestWithHostAccess');
expectedGrants.sort();
assert.deepEqual([...after.permissions].sort(), expectedGrants);
for (const field of ['host_permissions', 'optional_host_permissions'])
  assert.deepEqual(after[field], before[field], field);

const root = await mkdtemp(join(tmpdir(), 'truefav-extension-upgrade-'));
const profile = join(root, 'profile');
const extension = join(root, 'extension');

async function stage(dir, manifest, target) {
  await cp(dir, target, { recursive: true, force: false, errorOnExist: true });
  await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest));
}

let context;
const errors = [];
async function run(manifest, check) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);
  const running = await page.evaluate(() => ({
    id: chrome.runtime.id,
    version: chrome.runtime.getManifest().version,
  }));
  assert.deepEqual(running, { id, version: manifest.version });
  const result = await check(page, page.locator('.post-grid .bookmark-card'));
  assert.deepEqual(errors, []);
  return result;
}

// 架空の期限切れの接続を用意。更新用トークンを持たず、クラウドには接続しない。
async function snapshot(page, seed = false) {
  return page.evaluate(async (seed) => {
    const read = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const key = 'truefav:sync-credentials';
    const actions = 'truefav-actions:https://x.com';
    const db = await read(indexedDB.open('truefav'));
    try {
      if (seed) {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(
          {
            provider: 'dropbox',
            clientId: 'fixture-app',
            address: 'fixture@example.invalid',
            accountId: 'fixture-owner',
            token: 'fixture-only',
            expiresAt: Date.now() - 60_000,
          },
          key,
        );
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
        });
      }
      const tx = db.transaction(['posts', 'pending', 'meta']);
      const [posts, pending, sync, choices] = await Promise.all([
        read(tx.objectStore('posts').getAll()),
        read(tx.objectStore('pending').getAll()),
        read(tx.objectStore('meta').get(key)),
        read(tx.objectStore('meta').get(actions)),
      ]);
      const stored = await chrome.storage.local.get(actions);
      const search = await chrome.storage.local.get([
        'truefav:quick-search:web',
        'truefav:new-tab:suggestions',
        'truefav:quick-search:tabs',
        'truefav:quick-search:history',
      ]);
      const permissions = await chrome.permissions.getAll();
      const optional = await chrome.permissions.contains({ origins: ['https://www.youtube.com/*'] });
      if (sync?.sealedTokens) {
        const { version, iv, bytes } = sync.sealedTokens;
        if (
          'token' in sync ||
          'refreshToken' in sync ||
          version !== 1 ||
          !(iv instanceof Uint8Array) ||
          iv.length !== 12 ||
          !(bytes instanceof ArrayBuffer) ||
          bytes.byteLength <= 16
        )
          throw new Error('Invalid saved credential envelope');
        sync.sealedTokens = true;
      }
      return {
        posts,
        pending,
        sync,
        choices,
        saved: stored[actions],
        search,
        grants: permissions.permissions.sort(),
        origins: permissions.origins.sort(),
        optional,
      };
    } finally {
      db.close();
    }
  }, seed);
}

async function verifyCard(card) {
  await card.locator('.memo-text').waitFor();
  assert.equal(await card.count(), 1);
  assert.equal(await card.locator('.page-title').getAttribute('href'), url);
  assert.equal(await card.locator('.page-title').textContent(), title);
  assert.equal(await card.locator('.memo-text').textContent(), memo);
  const savedAt = await card.locator('.saved-date').getAttribute('datetime');
  assert.ok(savedAt);
  return savedAt;
}

async function openUpdates(page, source) {
  await source.locator('button.release-open').click();
  const updates = page.locator('dialog.release-page#updates');
  await updates.waitFor();
  await page.waitForURL((url) => url.hash === '#updates');
  assert.ok((await updates.locator('.release-history > h2').textContent()).includes(after.version));
  await updates.locator('.release-history > .release-details').waitFor();
  return updates;
}

async function checkSocial(page, setup = false) {
  await page.getByRole('button', { name: '設定とデータ管理', exact: true }).click();
  if (!setup && after.version !== '0.19.4') {
    const tab = atLeast(after, '0.19.7') ? 'data' : 'storage';
    if (hasPagePanel) {
      // 既読後も基本設定から履歴を開き、旧版の案内からデータ管理へ移れる。
      const settings = page.locator('#settings-panel');
      const updates = await openUpdates(page, settings);
      await page.keyboard.press('Escape');
      await updates.waitFor({ state: 'hidden' });
      await page.waitForURL((url) => url.hash !== '#updates');
      await page.locator('#settings-tab-general[aria-selected=true]').waitFor();
      await openUpdates(page, settings);
      await updates.locator('.release-shared > summary').click();
      await updates.locator('.release-shared > .release-details .release-data').click();
      await updates.waitFor({ state: 'hidden' });
    } else {
      await page.locator('.release-history > summary').click();
      await page.locator('.release-history > .release-details .release-' + tab).click();
    }
    await page.locator('#settings-tab-' + tab + '[aria-selected=true]').waitFor();
    if (hasPanel) assert.match(await page.locator('.upload-area input').getAttribute('accept'), /\.csv/);
  }
  await page.getByRole('tab', { name: 'SNS連携', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.social-site .switch:enabled').length === 9);
  const like = page.getByLabel('Xのいいね', { exact: true });
  const bookmark = page.getByLabel('Xのブックマーク', { exact: true });
  if (setup) {
    await bookmark.check();
    await like.uncheck();
    await page.waitForFunction(async () => {
      const key = 'truefav-actions:https://x.com';
      return (await chrome.storage.local.get(key))[key]?.join() === 'bookmark';
    });
  }
  assert.equal(await bookmark.isChecked(), true);
  assert.equal(await like.isChecked(), false);
  assert.equal(await page.getByLabel('Xと連携', { exact: true }).isChecked(), true);
  assert.equal(await page.getByLabel('YouTubeと連携').isChecked(), false);
  await page.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();
}

try {
  const incoming = join(root, 'new');
  await stage(oldDir, before, extension);
  await stage(newDir, after, incoming);
  context = await launchFixture(profile, extension, { width: 1366, height: 920 });
  await context.setOffline(true);
  await context.route(/^https?:/i, (route) => route.abort('blockedbyclient'));
  context.on('weberror', (event) => errors.push(event.error().message));
  const initial = await run(before, async (page, card) => {
    await page.locator('.empty-state').waitFor();
    // 空の一覧より後に初回案内が表示される。案内の予約がある場合は完了まで待つ。
    const firstRun = 'truefav-social-start';
    if (before.version !== '0.19.2') {
      await page.waitForFunction(
        async (key) => (await chrome.storage.local.get(key))[key] === true,
        firstRun,
      );
      await page.reload();
      await page.locator('#social-start-later').click();
      await page.waitForFunction(
        async (key) => (await chrome.storage.local.get(key))[key] !== true,
        firstRun,
      );
    }
    if (atLeast(before, '0.26.0')) {
      const welcome = page.locator('.empty-state .onboarding-welcome');
      await welcome.locator('.onboarding-skip').click();
      await welcome.locator('.onboarding-goals').waitFor({ state: 'hidden' });
      await page.locator('.empty-state .first-url').click();
    } else await page.getByRole('button', { name: 'URLを追加' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('URL', { exact: true }).fill(url);
    await dialog.getByLabel('タイトル', { exact: true }).fill(title);
    await dialog.getByLabel('自分のメモ', { exact: true }).fill(memo);
    await dialog.getByRole('button', { name: '保存する' }).click();
    await dialog.waitFor({ state: 'hidden' });
    const savedAt = await verifyCard(card);
    await checkSocial(page, true);
    if (hasPagePanel && hadStandardPanel) {
      // 旧版の標準パネルやコンパクト表示の設定が残っていても、新しい表示を選べる。
      await page.evaluate(() =>
        chrome.storage.local.set({
          'truefav:side-panel:action': true,
          'truefav:side-panel:compact': true,
        }),
      );
    }
    assert.notEqual(
      await page.evaluate(async (key) => (await chrome.storage.local.get(key))[key], firstRun),
      true,
    );
    const data = await snapshot(page, true);
    if (searchRequired)
      assert.deepEqual(
        data.search,
        atLeast(before, '0.20.5')
          ? {
              'truefav:quick-search:web': true,
              'truefav:new-tab:suggestions': true,
              ...(atLeast(before, '0.26.2') ? { 'truefav:quick-search:history': false } : {}),
            }
          : {},
        '新規導入時の検索設定は更新前の版に従う',
      );
    assert.equal(data.posts.length, 1);
    assert.equal(data.pending.length, 1);
    assert.equal(data.sync.provider, 'dropbox');
    assert.deepEqual(data.choices, ['bookmark']);
    assert.deepEqual(data.saved, data.choices);
    assert.deepEqual(data.grants, [...before.permissions].sort());
    assert.deepEqual(data.origins, ['https://twitter.com/*', 'https://x.com/*']);
    assert.equal(data.optional, false);
    return { data, savedAt, page };
  });

  // ブラウザの再起動を挟むと開発用拡張が新規インストールとして扱われることがある。
  // 同じブラウザとプロファイルで登録を維持したまま、差し替えたファイルを読み込む。
  await initial.page.close();
  await rename(extension, join(root, 'previous'));
  await rename(incoming, extension);
  const browser = await context.browser().newBrowserCDPSession();
  await browser.send('Extensions.loadUnpacked', { path: extension });
  const expected = { ...initial.data, grants: expectedGrants };
  if (atLeast(after, '0.21.0')) {
    const { token, ...metadata } = expected.sync;
    assert.equal(token, 'fixture-only');
    expected.sync = { ...metadata, sealedTokens: true };
  }
  await run(after, async (page, card) => {
    assert.equal(await verifyCard(card), initial.savedAt);
    // 再インストールで同じIDが割り当てられただけの場合を合格にしない。
    await page.waitForFunction(async (version) => {
      const flags = await chrome.storage.local.get(['truefav-social-start', 'truefav-updated-to']);
      return (
        !flags['truefav-social-start'] && (version === '0.19.4' || flags['truefav-updated-to'] === version)
      );
    }, after.version);
    if (searchRequired) {
      const current = await snapshot(page);
      assert.deepEqual(current.search, initial.data.search, '更新で検索設定を初期オンに変更しない');
      assert.ok(current.grants.includes('search'));
    }
    const notice = page.locator('#release-notice');
    if (after.version !== '0.19.4') {
      const tab = hasPagePanel
        ? 'advanced'
        : hasPanel
          ? 'general'
          : after.version === '0.19.5'
            ? 'social'
            : 'data';
      let details = notice;
      if (hasPagePanel) {
        await notice.locator('button.release-close').waitFor();
        assert.equal(await notice.locator('button').count(), 2);
        assert.ok((await notice.locator('button.release-open').textContent()).includes(after.version));
        assert.equal(await notice.locator('.release-details').count(), 0);
        const updates = await openUpdates(page, notice);
        await notice.waitFor({ state: 'hidden' });
        assert.equal(
          await page.evaluate((v) => localStorage.getItem('truefav:notice:' + v), after.version),
          '1',
        );
        details = updates.locator('.release-history > .release-details');
        if (atLeast(after, '0.25.0')) {
          await details.locator('.release-feeds').waitFor();
          assert.match(await details.innerText(), /Bluesky.*Mastodon.*Misskey.*Google Takeout/s);
        }
        if (atLeast(after, '0.20.2')) {
          if (atLeast(after, '0.20.3')) {
            if (atLeast(after, '0.20.4')) {
              if (searchRequired) {
                if (atLeast(after, '0.21.0')) {
                  if (atLeast(after, '0.21.1')) {
                    if (atLeast(after, '0.21.2')) {
                      assert.match(await details.innerText(), /Google Drive.*Dropbox.*削除/s);
                      assert.match(
                        await updates.locator('.release-note-links').textContent(),
                        /Markdown.*検索/s,
                      );
                    } else assert.match(await details.innerText(), /プロファイル.*Markdown.*検索/s);
                    assert.match(
                      await updates.locator('.release-profiles').textContent(),
                      /0\.21\.0.*Google Drive.*Dropbox.*暗号化/s,
                    );
                  } else
                    assert.match(await details.innerText(), /プロファイル.*Google Drive.*Dropbox.*暗号化/s);
                  assert.match(
                    await updates.locator('.release-markdown').textContent(),
                    /0\.20\.6.*Markdown.*Obsidian/s,
                  );
                  assert.equal(await page.locator('.topbar .profile-menu').count(), 1);
                } else if (atLeast(after, '0.20.6'))
                  assert.match(await details.innerText(), /Markdown.*Obsidian/s);
                const latest = atLeast(after, '0.20.6')
                  ? await updates.locator('.release-web-search').textContent()
                  : await details.innerText();
                for (const label of ['クイック検索', 'TrueFav New Tab', 'Shift+Enter']) {
                  assert.ok(latest.includes(label), label);
                }
              }
              const migration = searchRequired ? updates.locator('.release-migration') : details;
              assert.match(await migration.textContent(), /Google Keep.*phixiv.*クイック検索/s);
              assert.match(
                await updates.locator('.release-progress').textContent(),
                /0\.20\.3.*照合.*受信.*送信.*クイック検索/s,
              );
            } else assert.match(await details.innerText(), /照合.*受信.*送信.*クイック検索/s);
            assert.match(await updates.locator('.release-sync').textContent(), /0\.20\.2.*全件照合中/s);
          } else assert.match(await details.innerText(), /Google Drive.*Dropbox.*全件照合中/s);
          await updates.locator('.release-sidebar > summary').click();
          details = updates.locator('.release-sidebar > .release-details');
        }
      } else {
        assert.ok((await notice.locator('h2').textContent()).includes(after.version));
      }
      await details.locator('.release-' + tab).waitFor();
      if (tab === 'data' && after.version !== '0.19.8') assert.match(await notice.textContent(), /HTML/);
      if (hasPagePanel) {
        assert.match(
          await details.textContent(),
          /ページ内サイドバー.*詳細設定.*左端をドラッグ.*全サイトでサイドバーを自動で開く.*アクセス許可/s,
        );
      } else if (hasPanel) {
        assert.match(
          await notice.textContent(),
          after.version === '0.20.0'
            ? /サイドパネル.*保存済み.*Notion.*CSV/s
            : /サイドパネル.*CSV.*Raindrop\.io.*Pocket.*YouTube.*ニコニコ動画/s,
        );
        await notice.locator('.release-data').waitFor();
      } else if (after.version === '0.19.8') {
        assert.match(await notice.textContent(), /Markdown/);
        await notice.locator('.release-social').waitFor();
      } else if (after.version === '0.19.7') {
        assert.match(await notice.textContent(), /ENEX.*HTML.*復元.*Xの「いいね」/s);
        await notice.locator('.release-social').waitFor();
      } else await notice.locator('.release-storage').waitFor();
      if (hasPanel || before.version !== '0.19.4') {
        await details.locator('.release-' + tab).click();
        if (hasPagePanel) {
          await page.locator('dialog.release-page#updates').waitFor({ state: 'hidden' });
          await page.waitForURL((url) => url.hash !== '#updates');
        }
        await page.locator('#settings-tab-' + tab + '[aria-selected=true]').waitFor();
        if (hasPanel) {
          const prefs = page.locator('.side-panel-preferences');
          await prefs.locator('select[name=mode]:enabled').waitFor();
          assert.equal(await prefs.locator('select[name=mode]').inputValue(), 'bookmarks');
          if (hasPagePanel) {
            assert.equal(await prefs.evaluate((el) => el.open && document.activeElement === el), true);
            await page.locator('#phixiv-covers').waitFor();
            assert.ok(await prefs.locator('.panel-placement input[value=page]').isChecked());
            assert.equal(await prefs.locator('.panel-placement input[value=library]').isChecked(), false);
            assert.equal(await prefs.locator('.panel-placement input[value=standard]').count(), 0);
            const icons = atLeast(after, '0.21.1')
              ? page.locator('#settings-panel > [data-setting=siteIcons] input:enabled')
              : prefs.locator('input[name="truefav:side-panel:favicon"]');
            assert.equal(await icons.isChecked(), false);
            assert.equal(await prefs.locator('input[name="truefav:side-panel:action"]').count(), 0);
            assert.equal(await prefs.locator('input[name="truefav:side-panel:compact"]').count(), 0);
          } else {
            assert.equal(await prefs.locator('input[name="truefav:side-panel:action"]').isChecked(), false);
          }
        }
        await page.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();
      } else await notice.locator('.release-close').click();
      await notice.waitFor({ state: 'hidden' });
      await page.reload();
      assert.equal(await verifyCard(card), initial.savedAt);
    }
    await checkSocial(page);
    assert.equal(await notice.isVisible(), false);
    assert.equal(await page.locator('#social-start').isVisible(), false);
    assert.deepEqual(await snapshot(page), expected);
    const search = page.getByRole('searchbox');
    await search.fill('該当しない文字列');
    await card.waitFor({ state: 'hidden' });
    await search.fill('絵葉書');
    await card.locator('.memo-text mark').filter({ hasText: '絵葉書' }).waitFor();
    assert.equal(await verifyCard(card), initial.savedAt);

    if (before.version !== '0.19.2') {
      // 初回のSNS選択を終えずに更新した状態も、同じ架空データで再現する。
      await page.evaluate(async (version) => {
        localStorage.removeItem('truefav:notice:' + version);
        await chrome.storage.local.set({ 'truefav-social-start': true });
      }, after.version);
      await page.reload();
      await page.locator('#social-start-later').waitFor();
      assert.equal(await notice.isVisible(), false);
      await page.locator('#social-start-later').click();
      await page.locator('#social-start').waitFor({ state: 'hidden' });
      await page.reload();
      assert.equal(await verifyCard(card), initial.savedAt);
      assert.deepEqual(await snapshot(page), expected);
      assert.equal(await notice.isVisible(), false);
      assert.equal(await page.locator('#social-start').isVisible(), false);
    }
  });
  console.log(
    `PASS ${before.version} → ${after.version}　カード、メモ検索、同期待ち、接続設定、SNS設定、権限、更新案内`,
  );
} finally {
  await context?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
