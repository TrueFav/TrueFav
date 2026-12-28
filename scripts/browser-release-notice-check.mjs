// 一時プロファイルの更新フラグだけを変更し、実サイトに接続せずに5言語を試す。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const fixture = 'https://notice.invalid';
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 900,
});
const errors = [];
const version = '0.29.0';
const noticeKey = 'truefav:notice:' + version;
const previousChromeKey = 'truefav:notice:0.20.1';
const previousWebKey = 'truefav:notice:0.28.2';
const feedTerms = {
  ja: ['自動取り込み', 'マイタグ', 'サムネイル'],
  en: ['automatic imports', 'default tags', 'thumbnails'],
  ko: ['자동 가져오기', '기본 태그', '썸네일'],
  'zh-CN': ['自动导入', '默认标签', '缩略图'],
  'zh-TW': ['自動匯入', '預設標籤', '縮圖'],
};
const currentTerms = {
  ja: ['今日', 'あとで見る', '再表示'],
  en: ['Today', 'For later', 'reminders'],
  ko: ['오늘', '나중에 보기', '다시 보기'],
  'zh-CN': ['今天', '稍后查看', '提醒'],
  'zh-TW': ['今天', '稍後查看', '提醒'],
};
const syncHistory = {
  ja: ['照合', '個別ファイルだけを削除'],
  en: ['verifies grouped cards', 'individual files'],
  ko: ['대조', '개별 파일만 삭제'],
  'zh-CN': ['核对', '只删除'],
  'zh-TW': ['核對', '只刪除'],
};
const profiles = {
  ja: ['プロファイル', '暗号化', 'パスワード'],
  en: ['Profiles', 'encrypt', 'password'],
  ko: ['프로필', '암호화', '비밀번호'],
  'zh-CN': ['配置文件', '加密', '密码'],
  'zh-TW': ['設定檔', '加密', '密碼'],
};
const syncText = {
  ja: '全件照合中',
  en: 'startup check',
  ko: '변경되지 않은 카드',
  'zh-CN': '未更改的卡片',
  'zh-TW': '未變更的卡片',
};
const notice = '#release-notice';
const updates = 'dialog.release-page#updates';
const current = '.release-history > .release-details';
const titles = {
  ja: '更新履歴',
  en: 'Update history',
  ko: '업데이트 기록',
  'zh-CN': '更新记录',
  'zh-TW': '更新紀錄',
};
const advanced = {
  ja: '詳細設定',
  en: 'Advanced',
  ko: '고급 설정',
  'zh-CN': '高级设置',
  'zh-TW': '進階設定',
};
const search = {
  ja: 'クイック検索',
  en: 'Quick search',
  ko: '빠른 검색',
  'zh-CN': '快速搜索',
  'zh-TW': '快速搜尋',
};
const phrases = {
  en: [
    'Hatena',
    'Trash',
    'In-page sidebar',
    'Open the sidebar automatically on all sites',
    'Show site icons',
  ],
  ko: ['Notion', '휴지통', '페이지 내 사이드바', '모든 사이트에서 사이드바 자동 열기', '사이트 아이콘 표시'],
  'zh-CN': ['Notion', '回收站', '页内侧边栏', '在所有网站上自动打开侧边栏', '显示网站图标'],
  'zh-TW': ['Notion', '垃圾桶', '頁面內側邊欄', '在所有網站上自動開啟側邊欄', '顯示網站圖示'],
  ja: [
    'はてなブックマーク',
    'ゴミ箱',
    'ページ内サイドバー',
    '全サイトでサイドバーを自動で開く',
    'サイトのアイコンを表示',
  ],
};
async function prepareNotice(page, lang) {
  await page.evaluate(
    ([k, lang]) => {
      localStorage.removeItem(k);
      localStorage.setItem('truefav-language', lang);
    },
    [noticeKey, lang],
  );
  await page.reload();
  const panel = page.locator(notice);
  await panel.waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  assert.ok((await panel.locator('button.release-open').innerText()).includes(version));
  assert.equal(await panel.locator('button.release-close').count(), 1);
  assert.equal(await panel.locator('button').count(), 2);
  assert.equal(await panel.locator('.release-details,.release-history').count(), 0);
  assert.equal(await page.locator(updates).isVisible(), false);
  return panel;
}

async function checkWidth(page, element, lang, screenshot) {
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await element.evaluate((el) => {
        const { left, right, width, height } = el.getBoundingClientRect();
        return (
          left >= -1 &&
          right <= innerWidth + 1 &&
          (!el.matches('dialog') ||
            (width >= document.documentElement.clientWidth - 2 && height >= innerHeight - 2)) &&
          [el, ...el.querySelectorAll('button, .release-history, .release-details, summary')].every(
            (node) => !node.getClientRects().length || node.scrollWidth <= node.clientWidth + 1,
          )
        );
      }),
      lang + ' ' + width + 'px ' + screenshot,
    );
    if (process.env.TRUEFAV_NOTICE_SHOTS && lang === 'ja' && screenshot)
      await element.screenshot({
        path: 'test-results/' + screenshot + '-' + width + '.png',
        animations: 'disabled',
      });
  }
}

async function waitForUpdates(page) {
  const dialog = page.locator(updates);
  await dialog.waitFor();
  await page.waitForURL((url) => url.hash === '#updates');
  assert.equal(await dialog.evaluate((el) => el.open), true);
  assert.ok((await dialog.locator('.release-history > h2').innerText()).includes(version));
  await dialog.locator('.release-back').waitFor();
  return dialog;
}

async function leaveUpdates(page) {
  await page.locator(updates).waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !location.hash);
}

async function goBack(page, method, settings = false) {
  const previous = page.url().split('#')[0];
  if (method === 'Esc') await page.keyboard.press('Escape');
  else if (method === 'browser') await page.goBack();
  else await page.locator(updates + ' .release-back').click();
  await leaveUpdates(page);
  assert.equal(page.url(), previous);
  assert.equal(await page.locator('dialog.settings-dialog[open]').count(), settings ? 1 : 0);
  if (settings) await page.locator('#settings-tab-general[aria-selected=true]').waitFor();
  assert.equal(await page.locator(notice).count(), 0);
}

async function checkNotice(page, lang, extension) {
  const panel = await prepareNotice(page, lang);
  if (extension) assert.equal(await page.locator('#social-start').count(), 0);
  const original = await page.title();
  const query = page.locator('input[type=search]').first();
  if (!extension && lang === 'en') await query.fill('共有の試験');
  await checkWidth(page, panel, lang, extension ? 'notice' : '');
  await panel.locator('.release-open').click();
  const dialog = await waitForUpdates(page);
  await panel.waitFor({ state: 'detached' });
  assert.equal(await dialog.locator('h1').innerText(), titles[lang]);
  assert.ok((await page.title()).includes(titles[lang]));
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), noticeKey), '1');
  const latest = dialog.locator(current);
  const guidance = await latest.innerText();
  const memory = { ja: 'メモリ', en: 'memory', ko: '메모리', 'zh-CN': '内存', 'zh-TW': '記憶體' };
  const reading = {
    ja: ['続きから', '最近開いたカード'],
    en: ['Continue', 'Recently opened cards'],
    ko: ['이어 보기', '최근에 열어 본 카드'],
    'zh-CN': ['继续查看', '最近打开的卡片'],
    'zh-TW': ['繼續查看', '最近開啟的卡片'],
  };
  const checklist = {
    ja: ['チェックの付け外し', '受付番号', '最終更新日時'],
    en: ['check or uncheck', 'receipt ID', 'last updated'],
    ko: ['체크하거나 해제', '접수 번호', '마지막 업데이트 시각'],
    'zh-CN': ['取消勾选', '回执编号', '上次更新时间'],
    'zh-TW': ['取消勾選', '收件編號', '上次更新時間'],
  };
  const grants = {
    ja: ['1件ずつ解除', 'カード名', '読書位置'],
    en: ['disconnect one AI app', 'card name', 'reading position'],
    ko: ['하나씩 해제', '카드 이름', '읽던 위치'],
    'zh-CN': ['单独断开', '卡片名称', '阅读位置'],
    'zh-TW': ['單獨中斷', '卡片名稱', '閱讀位置'],
  };
  const [sources, beforeSites] = guidance.split('0.28.2');
  assert.ok(sources.includes('URL') && sources.includes('New Tab'));
  const [newest, beforeGrants] = beforeSites.split('0.28.1');
  for (const word of [...grants[lang], 'MCP']) assert.ok(newest.includes(word), lang + ' ' + word);
  const [checklistUpdate, previousEntries] = beforeGrants.split('0.28.0');
  for (const word of [...checklist[lang], 'MCP'])
    assert.ok(checklistUpdate.includes(word), lang + ' ' + word);
  const [readingUpdate, earlierReleases] = previousEntries.split('0.27.3');
  for (const word of [...reading[lang], 'TikTok', '30'])
    assert.ok(readingUpdate.includes(word), lang + ' ' + word);
  const [memoryUpdate, older] = earlierReleases.split('0.27.2');
  assert.ok(older.includes('0.27.1'));
  for (const word of [memory[lang], 'MCP']) assert.ok(memoryUpdate.includes(word), lang + ' ' + word);
  const shortLink = {
    ja: '短縮リンク',
    en: 'short link',
    ko: '단축 링크',
    'zh-CN': '短链接',
    'zh-TW': '短連結',
  };
  assert.ok(guidance.includes('0.25.5'));
  const [android, previousUpdates] = guidance.split('0.25.4');
  assert.ok(previousUpdates?.includes('0.25.3'));
  for (const word of ['TikTok', 'Android', 'YouTube', shortLink[lang]])
    assert.ok(android.includes(word), lang + ' ' + word);
  const board = { ja: 'ボード', en: 'Board', ko: '보드', 'zh-CN': '看板', 'zh-TW': '看板' };
  const [ai, earlier] = guidance.split('0.25.1');
  for (const word of ['AI', 'Markdown', 'Google Drive', 'Dropbox', 'MCP'])
    assert.ok(ai.includes(word), lang + ' ' + word);
  const changes = earlier.split('0.25.0')[0];
  for (const word of [board[lang], 'TikTok', 'Instagram'])
    assert.ok(changes.includes(word), lang + ' ' + word);
  const [social, history] = guidance.split('0.24.1');
  for (const word of [
    'Bluesky',
    'Mastodon',
    'Misskey',
    'Google Takeout',
    'Android',
    '0.14.0',
    ...feedTerms[lang],
  ])
    assert.ok(social.includes(word), lang + ' ' + word);
  assert.equal(await latest.locator('.release-feeds').count(), 1);
  const [nameChange, recent] = history.split('0.24.0');
  const messages = JSON.parse(
    await readFile('public/_locales/' + lang.replace('-', '_') + '/messages.json', 'utf8'),
  );
  assert.ok(nameChange.includes(messages.appName.message), lang);
  assert.ok(original.includes(messages.appName.message), lang);
  const [mostRecent, olderUpdates] = recent.split('0.23.3');
  assert.ok(olderUpdates?.includes('0.23.2'));
  for (const word of [...currentTerms[lang], ...(extension ? ['New Tab 1.2.0'] : [])])
    assert.ok(mostRecent.includes(word), lang + ' ' + word);
  const syncUpdate = guidance.split('0.21.2').at(-1);
  assert.equal(guidance.match(/0\.21\.2/g)?.length, 1);
  for (const word of ['Google Drive', 'Dropbox', ...syncHistory[lang]])
    assert.ok(syncUpdate.includes(word), lang + ' ' + word);
  assert.doesNotMatch(syncUpdate, /JSONL|0\.21\.5/);
  assert.equal(await latest.locator('.release-data').count(), 1);
  assert.equal(await latest.locator('.release-storage').count(), 1);
  const noteLinks = dialog.locator('.release-note-links');
  assert.match(await noteLinks.textContent(), /0\.21\.1.*Markdown/s);
  const description = await dialog.locator('.release-profiles').textContent();
  for (const word of ['Google Drive', 'Dropbox', '12', ...profiles[lang]])
    assert.ok(description.includes(word), lang + ' ' + word);
  assert.equal(await noteLinks.locator('.release-general').count(), 1);
  assert.match(await dialog.locator('.release-markdown').textContent(), /0\.20\.6.*Markdown.*Obsidian/s);
  const webSearch = dialog.locator('.release-web-search');
  const text = await webSearch.textContent();
  assert.ok(text.includes('0.20.5'));
  const prior = await dialog.locator('.release-sync').textContent();
  for (const term of ['0.20.2', 'Google Drive', 'Dropbox', syncText[lang]])
    assert.ok(prior.includes(term), lang + ' ' + term);
  const progress = { ja: '受信', en: 'receiving', ko: '수신', 'zh-CN': '接收', 'zh-TW': '接收' };
  const progressText = await dialog.locator('.release-progress').textContent();
  assert.ok(progressText.includes('0.20.3') && progressText.includes(progress[lang]), lang + ' progress');
  assert.ok(text.includes('TrueFav New Tab'));
  const migration = dialog.locator('.release-migration');
  assert.match(await migration.textContent(), /0\.20\.4.*Google Keep.*phixiv/s);
  assert.equal(await migration.locator('.release-search').count(), extension ? 1 : 0);
  assert.equal(await webSearch.locator('.release-search').count(), extension ? 1 : 0);
  if (extension) {
    assert.ok(text.toLowerCase().includes(search[lang].toLowerCase()));
    assert.ok(text.includes('Shift+Enter'));
  }
  assert.equal(await migration.locator('.release-storage').count(), 1);
  assert.equal(await migration.locator('.release-data').count(), 1);
  assert.equal(await latest.locator('.release-advanced,.release-social').count(), 0);
  const [site, trash, sidebar, allSites, icons] = phrases[lang];
  const shared = await dialog.locator('.release-shared').textContent();
  for (const term of ['0.20.0', 'Notion', 'Markdown', 'CSV', 'YouTube', site, trash])
    assert.ok(shared.includes(term), lang + ' ' + term);
  const previous = dialog.locator('.release-sidebar');
  assert.equal(await previous.count(), extension ? 1 : 0);
  if (extension) {
    const old = await previous.textContent();
    for (const term of [
      '0.20.1',
      sidebar,
      allSites,
      icons,
      advanced[lang],
      'Alt+Shift+F',
      'tf',
      'TrueFav New Tab 1.1.0',
    ])
      assert.ok(old.includes(term), lang + ' ' + term);
    assert.ok(old.toLowerCase().includes(search[lang].toLowerCase()));
  }
  await checkWidth(page, dialog, lang, extension ? 'updates' : '');
  // 最後の日本語だけ開いたままにして、一覧から設定への遷移も確認する。
  if (lang !== 'ja') {
    await goBack(page, lang === 'en' ? 'browser' : lang === 'ko' ? 'Esc' : 'button');
    assert.equal(await page.title(), original);
    if (!extension && lang === 'en') assert.equal(await query.inputValue(), '共有の試験');
  }
}

async function checkSidebarLink(page, section) {
  await page.locator(section + ' .release-advanced').click();
  await leaveUpdates(page);
  await page.locator('#settings-tab-advanced[aria-selected=true]').waitFor();
  await page.locator('details.side-panel-preferences[open]:focus').waitFor();
  await page.locator('.side-panel-preferences select[name=mode]').waitFor();
}

async function checkSearchLink(page) {
  const key = 'truefav:quick-search:web';
  const getWeb = () => page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
  const before = await getWeb();
  await page.locator('.release-web-search summary').click();
  await page.locator('.release-web-search .release-search').click();
  await leaveUpdates(page);
  await page.locator('#settings-tab-advanced[aria-selected=true]').waitFor();
  await page.locator('details.quick-search-settings[open]:focus #quick-search-web:enabled').waitFor();
  assert.equal(await getWeb(), before, '案内から移動してもWeb検索は有効にしない');
}

async function checkCoverLink(page) {
  const previous = page.locator('.release-previous');
  await previous.locator('summary').click();
  assert.match(await previous.textContent(), /詳細設定.*phixiv/s);
  const getChoice = () => page.evaluate(() => localStorage.getItem('truefav-phixiv-covers'));
  const before = await getChoice();
  await previous.locator('.release-advanced').click();
  await leaveUpdates(page);
  await page.locator('#settings-tab-advanced[aria-selected=true]').waitFor();
  await page.locator('#phixiv-covers:focus').waitFor();
  assert.equal(await getChoice(), before, '履歴から移動するだけでは表紙の設定を変えない');
}

async function returnToHistory(page) {
  await page.locator('#settings-tab-general').click();
  await page.locator('#settings-panel button.release-open').click();
  await waitForUpdates(page);
}
async function checkSocialImportLink(page) {
  await page.locator(current + ' .release-feeds').click();
  await leaveUpdates(page);
  await page.locator('#settings-tab-social[aria-selected=true]').waitFor();
  await page.locator('#settings-panel details.social-feeds[open] select:visible').first().waitFor();
  await returnToHistory(page);
}
try {
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin === fixture && route.request().method() === 'GET') {
      if (pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: html });
      if (/^\/(?:assets|icons)\/[\w-]+\.(?:js|css|png)$/.test(pathname))
        return route.fulfill({ path: resolve(root, pathname.slice(1)) });
    }
    errors.push(origin);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const index = new URL('index.html', worker.url()).href;
  const web = await context.newPage();
  await web.goto(fixture + '/index.html');
  await web.locator('.empty-state').waitFor();
  await web.waitForFunction((k) => localStorage.getItem(k) === '1', noticeKey);
  assert.equal(await web.locator(notice).count(), 0);
  // 初めての起動がスマホの共有メニュー経由だった場合も更新扱いにしない。
  await web.evaluate((k) => localStorage.removeItem(k), noticeKey);
  await web.goto('about:blank');
  const share = new URLSearchParams({ share: 'https://example.invalid/new', title: '共有の試験' });
  await web.goto(fixture + '/index.html#' + share);
  await web.waitForFunction((k) => localStorage.getItem(k) === '1', noticeKey);
  await web.locator('#bookmark-form').evaluate((form) => form.requestSubmit());
  await web.locator('.post-card').first().waitFor();
  await web.reload();
  await web.locator('.post-card').first().waitFor();
  assert.equal(await web.locator(notice).count(), 0);
  // 旧版のお知らせだけ既読の端末。
  await web.evaluate(
    ([k, previous]) => {
      localStorage.removeItem(k);
      localStorage.setItem('truefav:notice:0.20.4', '1');
      localStorage.setItem('truefav:notice:0.20.6', '1');
      localStorage.setItem('truefav:notice:0.21.0', '1');
      localStorage.setItem('truefav:notice:0.21.1', '1');
      localStorage.setItem('truefav:notice:0.21.2', '1');
      localStorage.setItem('truefav:notice:0.21.3', '1');
      localStorage.setItem('truefav:notice:0.21.4', '1');
      localStorage.setItem('truefav:notice:0.21.5', '1');
      localStorage.setItem('truefav:notice:0.22.0', '1');
      localStorage.setItem('truefav:notice:0.22.1', '1');
      localStorage.setItem('truefav:notice:0.22.2', '1');
      localStorage.setItem('truefav:notice:0.23.1', '1');
      localStorage.setItem('truefav:notice:0.23.2', '1');
      localStorage.setItem('truefav:notice:0.23.3', '1');
      localStorage.setItem('truefav:notice:0.24.0', '1');
      localStorage.setItem('truefav:notice:0.24.1', '1');
      localStorage.setItem('truefav:notice:0.25.3', '1');
      localStorage.setItem('truefav:notice:0.25.5', '1');
      localStorage.setItem(previous, '1');
    },
    [noticeKey, previousWebKey],
  );
  await web.goto(fixture + '/index.html');
  for (const lang of Object.keys(phrases)) await checkNotice(web, lang, false);
  await checkSocialImportLink(web);
  await web.locator(current + ' .release-storage').click();
  await leaveUpdates(web);
  await web.locator('#settings-tab-storage[aria-selected=true]').waitFor();
  await returnToHistory(web);
  await web.locator(current + ' .release-data').click();
  await leaveUpdates(web);
  await web.locator('#settings-tab-data[aria-selected=true]').waitFor();
  await web.locator('#protection-count').waitFor();
  assert.match(await web.locator('.upload-area input').getAttribute('accept'), /\.csv/);
  await web.locator('#migration-source').selectOption('markdown');
  await web.locator('#import-markdown').waitFor();
  assert.equal(await web.evaluate((k) => localStorage.getItem(k), previousWebKey), '1');
  await returnToHistory(web);
  const webDetails = web.locator('.release-shared');
  assert.match(await webDetails.textContent(), /保存済み.*Notion.*Markdown.*ゴミ箱/s);
  assert.doesNotMatch(await webDetails.textContent(), /サイドパネル|サイドバー|SNS連携|再び開いた/);
  assert.equal(await webDetails.locator('.release-advanced,.release-social').count(), 0);
  await checkCoverLink(web);
  assert.equal(await web.evaluate((k) => localStorage.getItem(k), previousChromeKey), null);
  await web.reload();
  await web.locator('.post-card').first().waitFor();
  assert.equal(await web.locator(notice).count(), 0);
  // 外部からの直リンクで現れた更新ページでは、戻るボタンでアプリの外に出ない。
  await web.goto('about:blank');
  await web.goto(fixture + '/index.html#updates');
  await waitForUpdates(web);
  await goBack(web, 'button');
  await web.locator('.post-card').first().waitFor();
  await web.close();
  const page = await context.newPage();
  await page.goto(index);
  await page.locator('.empty-state').waitFor();
  await page.waitForFunction((k) => localStorage.getItem(k) === '1', noticeKey);
  assert.equal(await page.locator(notice).count(), 0);
  await page.evaluate(
    async ([v, k]) => {
      localStorage.setItem(k, '1');
      await chrome.storage.local.remove('truefav-social-start');
      await chrome.storage.local.set({ 'truefav-updated-to': v });
    },
    [version, previousChromeKey],
  );
  for (const lang of Object.keys(phrases)) await checkNotice(page, lang, true);
  await checkSocialImportLink(page);
  await page.locator('.release-sidebar summary').click();
  await checkSidebarLink(page, '.release-sidebar');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), previousChromeKey), '1');

  // 詳細を読んだときも、×で閉じただけのときも、別タブの案内が消える。
  await prepareNotice(page, 'ja');
  const second = await context.newPage();
  await second.goto(index);
  await second.locator(notice).waitFor();
  await second.locator(notice + ' .release-open').click();
  await waitForUpdates(second);
  await page.locator(notice).waitFor({ state: 'detached' });
  assert.equal(await page.locator(updates).count(), 0);
  await goBack(second, 'Esc');
  await prepareNotice(page, 'ja');
  await second.reload();
  await second.locator(notice + ' .release-close').click();
  await page.locator(notice).waitFor({ state: 'detached' });
  assert.equal(second.url(), index);
  assert.equal(await second.locator(updates).isVisible(), false);
  await second.close();
  await page.bringToFront();
  await page.reload();
  await page.locator('.empty-state').waitFor();
  assert.equal(await page.locator(notice).count(), 0);
  await page.locator('.settings-button').click();
  for (const method of ['button', 'Esc', 'browser']) {
    await returnToHistory(page);
    await goBack(page, method, true);
  }
  // ブラウザの「進む」から再度開いた場合も元の設定画面を使う。
  await page.goForward();
  await waitForUpdates(page);
  assert.match(
    await page.locator('.release-sidebar').textContent(),
    /ページ内サイドバー.*詳細設定.*サイトのアイコンを表示.*左端をドラッグ.*全サイトでサイドバーを自動で開く.*アクセス許可.*記事本文.*pixiv/s,
  );
  assert.match(
    await page.locator('.release-shared').textContent(),
    /0\.20\.0.*サイドパネル.*保存済み.*Notion.*Markdown.*ゴミ箱.*自動保存/s,
  );
  assert.match(
    await page.locator('.release-panel').textContent(),
    /0\.19\.9.*サイドパネル.*Raindrop\.io.*Pocket.*YouTube.*ニコニコ動画.*サムネイル/s,
  );
  await checkSearchLink(page);
  await returnToHistory(page);
  await page.locator('.release-panel summary').click();
  await checkSidebarLink(page, '.release-panel');
  await returnToHistory(page);
  assert.ok((await page.locator('.release-previous summary').textContent()).includes('0.19.8'));
  assert.match(
    await page.locator('.release-previous').textContent(),
    /フォルダー別.*タグ別.*Markdown.*添付ファイル.*phixiv.*AI連携.*作品ID.*既存の接続設定.*自動保存.*URLを追加/s,
  );
  await checkCoverLink(page);
  await returnToHistory(page);
  await page.locator('.release-import summary').click();
  assert.match(
    await page.locator('.release-import').textContent(),
    /0\.19\.7.*ENEX.*フォルダー名.*暗号化.*HTML.*復元.*Xの「いいね」/s,
  );
  await page.locator('.release-older summary').click();
  assert.match(await page.locator('.release-older').textContent(), /0\.19\.6.*検索条件.*ピン留め.*再同期/s);
  await page.locator('.release-earlier summary').click();
  assert.match(await page.locator('.release-earlier').textContent(), /両方を0\.19\.5以降/);
  await page.locator('.release-shared summary').click();
  await page.locator('.release-shared .release-social').click();
  await leaveUpdates(page);
  await page.locator('#settings-tab-social[aria-selected=true]').waitFor();
  assert.equal(await page.locator('.settings-dialog[open]').count(), 1);
  await page.goto('about:blank');
  await page.goto(index + '#updates');
  await waitForUpdates(page);
  await goBack(page, 'button');
  await page.locator('.empty-state').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS 更新案内と専用ページ、5言語、320/1280px、初回非表示、別タブ既読、戻る・Esc・直リンク、同期・検索と旧版の設定へ移動',
  );
} finally {
  await context.close();
}
