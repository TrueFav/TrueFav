// Web版と使い方ガイドを、個人のブラウザや公開サイトを使わずに検査する。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { officialSite } from './web-metadata.mjs';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const output = resolve('test-results/guide');
const official = existsSync(resolve(root, 'sitemap.xml'));
const base = official ? 'https://example.invalid/' : 'https://example.invalid/sub/';
const prefix = new URL(base).pathname;
const guide = base + 'guide/';
const sections = [
  'save',
  'search',
  'chrome',
  'social',
  'files',
  'mobile',
  'cloud-mcp',
  'mcp',
  'sync',
  'profiles',
  'migration',
  'backup',
];
const viewport = (width) => ({ width, height: 900 });
const errors = [];

// 配布先から外れる参照は失敗として記録する。
async function serve(route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname.slice(prefix.length);
  if (request.method() === 'GET' && url.href.startsWith(base)) {
    const file = path === '' || path.endsWith('/') ? path + 'index.html' : path;
    if (
      file === 'about/android/ja.png' ||
      /^guide\/examples\/(travel|research|creative|ai|journal|bookmarks|reading)\.png$/.test(file) ||
      /^(?:(?:about|guide|assets|icons)\/|guide\/(?:en|ko|zh-CN|zh-TW)\/)?[\w-][\w.-]*$/.test(file)
    ) {
      try {
        return await route.fulfill({ path: resolve(root, file) });
      } catch {
        errors.push('配信物を読み込めません ' + file);
        return route.abort();
      }
    }
  }
  errors.push('配信対象外へのリクエスト ' + url.origin + url.pathname);
  return route.abort();
}

async function checkWidth(page, width) {
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    const nodes = document.querySelectorAll(
      'html, header, main, nav, section, article, #quick-videos li, #quick-videos figure, footer, .empty-state, .guide-link, .edition-table, .edition-table th, .edition-table td, #feedback',
    );
    return [...nodes]
      .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
      .map((node) => node.id || node.className || node.tagName);
  });
  assert.deepEqual(overflow, [], width + 'pxで画面からはみ出しています');
}

async function capture(page, name, width) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(1, 1);
  await page.screenshot({ path: resolve(output, name + '-' + width + '.png'), animations: 'disabled' });
}

async function checkExamples(page, url, lang) {
  const examples = page.locator('#use-cases');
  assert.equal(await examples.isVisible(), false);
  await page.locator('.guide-views a[href="#use-cases"]').click();
  await page.waitForURL(url + '#use-cases');
  // 紹介ページから直接開いた場合も、入門画面や詳細の目次に戻らない。
  await page.reload();
  await examples.waitFor();
  assert.equal(await page.locator('#start, .layout').filter({ visible: true }).count(), 0);
  assert.equal(await examples.locator('.style-choices a').count(), 7);
  await examples.locator('#use-cases-journal').waitFor();
  for (const width of [1280, 320]) {
    await page.setViewportSize(viewport(width));
    await checkWidth(page, width);
    if (lang === 'ja') await capture(page, 'examples', width);
  }
  for (const [id, hash] of [
    ['collection', '#social'],
    ['reading', '#board'],
    ['travel', '#card-detail-open'],
    ['ai', '#cloud-mcp'],
  ]) {
    const story = examples.locator('#use-cases-' + id);
    await examples.locator(`.style-choices a[href="#use-cases-${id}"]`).click();
    await story.locator(`.learn[href="${hash}"]`).click();
    await page.waitForURL(url + hash);
    await page.locator(hash).waitFor();
    assert.equal(await examples.isVisible(), false);
    await page.goBack();
    await story.waitFor();
    await page.goForward();
    await page.locator(hash).waitFor();
    await page.goBack();
    await story.waitFor();
  }
  await page.locator('.guide-views a[href="#start"]').click();
  await page.locator('#start').waitFor();
  // 選ぶ前に MP4 へアクセスすると上の配信許可リストで失敗する。
  await page.goto(url + '#quick-videos');
  await page.waitForURL(url + '#quick-videos');
  await page.reload();
  const videos = page.locator('#quick-videos');
  await videos.waitFor();
  assert.equal(await videos.locator('video').count(), 0);
  const posters = videos.locator('a.example-play img');
  assert.equal(await posters.count(), 7);
  const journal = videos.locator('#use-cases-journal');
  await journal.waitFor();
  // 各例の表紙は browser-styles-check で切り替えて検査する。
  await journal.locator('img').scrollIntoViewIfNeeded();
  await journal.locator('img').evaluate((img) => img.decode());
  // H.264 非対応の検証用ブラウザでも Enter から再生の要求までを調べる。
  await page.evaluate(() => {
    HTMLVideoElement.prototype.canPlayType = () => 'probably';
    HTMLVideoElement.prototype.play = async function () {
      this.dataset.requested = 'true';
      this.dispatchEvent(new Event('play'));
    };
    HTMLVideoElement.prototype.pause = function () {
      this.dataset.stopped = 'true';
    };
  });
  const first = journal.locator('a.example-play');
  const target = await first.evaluate((link) => link.href);
  await first.press('Enter');
  const player = videos.locator('video[controls][playsinline][preload=none][data-requested]');
  assert.equal(await player.getAttribute('src'), target);
  assert.equal(await player.getAttribute('autoplay'), null);
  await checkWidth(page, 320);
  await journal.locator('.learn').click();
  await videos.waitFor({ state: 'hidden' });
  await journal.locator('video[data-stopped]').waitFor({ state: 'attached' });
  await page.goto(url);
  await page.reload();
  await page.locator('#start').waitFor();
}

async function checkGuideSearch(page, url, lang) {
  const field = page.locator('#guide-keyword');
  const results = page.locator('#guide-results a');
  const back = page.locator('.guide-reading button');
  const settings = page.locator('.guide-reading a');
  const [likes, sync] = {
    ja: ['いいねが保存されない', '同期'],
    en: ['likes not saving', 'sync'],
    ko: ['좋아요가 저장되지 않아요', '동기화'],
    'zh-CN': ['点赞未保存', '同步'],
    'zh-TW': ['按讚未儲存', '同步'],
  }[lang];

  // 閉じた説明の本文を直接開く。変換中の Enter では移動せず、入力は URL に含めない。
  await field.fill('--callback-port');
  await results.first().waitFor();
  assert.match(await results.first().innerText(), /--callback-port/);
  await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.equal(page.url(), url);
  await field.press('Enter');
  const target = page.locator('#cli[open] .guide-match');
  await target.waitFor();
  assert.match(await target.innerText(), /--callback-port/);
  const hash = await target.getAttribute('id');
  assert.equal(page.url(), url + '#' + hash);
  const bar = await page.locator('.guide-reading').boundingBox();
  const box = await target.boundingBox();
  assert.ok(box.y >= bar.y + bar.height && box.y < 900, lang + ' 検索結果が見えません');
  assert.equal(await settings.evaluate((a) => a.href), base + 'index.html#help-settings-ai');
  await checkWidth(page, 320);
  await back.click();
  await page.locator('#guide-keyword:focus').waitFor();
  assert.equal(await field.inputValue(), '--callback-port');
  await field.press('Escape');
  assert.equal(await results.count(), 0);
  await page.reload();
  await page.locator('#cli[open] #' + hash).waitFor();

  // 拡張専用の案内から、Web版の別の設定には誘導しない。
  await field.fill(likes);
  await field.press('ArrowDown');
  await page.locator('#guide-results a:focus').press('Enter');
  await page.locator('#capture-check[open]').waitFor();
  assert.equal(await settings.isVisible(), false);
  await page.goBack();
  await page.waitForURL(url + '#' + hash);
  await back.waitFor({ state: 'hidden' });

  await field.fill(sync);
  const more = page.locator('.guide-more');
  assert.equal(await results.count(), 6);
  await more.click();
  assert.ok((await results.count()) > 6);
  assert.equal(await more.isVisible(), false);
  for (const width of [320, 1280]) {
    await page.setViewportSize(viewport(width));
    await checkWidth(page, width);
    if (lang === 'ja') await capture(page, 'search', width);
  }
  await results.first().click();
  await settings.waitFor();
  assert.equal(await settings.evaluate((a) => a.href), base + 'index.html#help-settings-storage');
  await back.click();

  // 初期表示では隠れている活用スタイルに見出しから移れること。
  const example = page.locator('#use-cases-travel .text h2');
  await field.fill((await example.textContent()).trim());
  await field.press('Enter');
  await example.waitFor();
  await page.locator('.style-choices a[href="#use-cases-travel"][aria-current="location"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#guide-keyword:focus').waitFor();
  // 本文が一致する場合は、別のスタイルであっても該当段落を表示する。
  await field.fill('auto-fit');
  await page.locator('#guide-results a[href^="#use-cases-knowledge"]').click();
  const paragraph = page.locator('#use-cases-knowledge .guide-match');
  await paragraph.waitFor();
  assert.match(await paragraph.innerText(), /auto-fit/);
  await back.click();
  await field.fill('get_change_status');
  await field.press('Enter');
  await page.locator('#ai-change-status[open] .guide-match').waitFor();
  await back.click();
  await field.fill('no_such_help_topic_254');
  assert.equal(await results.count(), 0);
  assert.ok(await page.locator('#find-help [role="status"]').textContent());
  await page.locator('.guide-field button').click();
  assert.equal(await field.inputValue(), '');
  await page.setViewportSize(viewport(320));
}

async function checkStart(page, url, lang) {
  // 最初の画面では、必要な操作だけが見える。詳細は従来のブックマークからも直接開ける。
  await page.goto(url);
  await page.locator('#start').waitFor();
  if (official) {
    const canonical = await page.locator('link[rel=canonical]').getAttribute('href');
    assert.equal(canonical, officialSite + url.slice(base.length));
  }
  await checkGuideSearch(page, url, lang);
  await page.goto(url);
  await page.reload();
  await page.locator('#start').waitFor();
  assert.equal(await page.locator('.chapters').isVisible(), false);
  await checkExamples(page, url, lang);
  assert.deepEqual(
    await page.locator('.guide-steps li > a').evaluateAll((links) => links.map((a) => a.hash)),
    ['#save', '#search', '#sync'],
  );
  const feedback = page.locator('#feedback.guide-feedback');
  assert.match(await feedback.locator('.feedback-android').innerText(), /Android.*Google Play/s);
  for (const template of ['bug_report', 'feature_request']) {
    const href = 'https://github.com/TrueFav/TrueFav/issues/new?template=' + template + '.yml';
    const link = feedback.locator(`a[href="${href}"]`);
    assert.ok(await link.isVisible());
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  }
  for (const width of [1280, 320]) {
    await page.setViewportSize(viewport(width));
    await checkWidth(page, width);
    if (lang === 'ja') await capture(page, 'getting-started', width);
  }
  // 各版の違いは、狭い画面でも行と列の見出しごと読める。
  await page.locator('.intro a[href="#editions"]').click();
  await page.waitForURL(url + '#editions');
  const table = page.locator('#save table[aria-labelledby="editions"]');
  await table.waitFor();
  const headers = table.locator('th[scope=col]');
  assert.deepEqual((await headers.allInnerTexts()).slice(1), ['Web', 'Chrome', 'Android']);
  const rows = table.locator('tbody tr');
  assert.equal(await rows.locator('th[scope=row]').count(), 8);
  const availability = await rows.evaluateAll((items) =>
    items.map((row) =>
      [...row.querySelectorAll('td')]
        .map((cell) => (cell.classList.contains('unavailable') ? '0' : '1'))
        .join(''),
    ),
  );
  assert.deepEqual(availability, ['111', '111', '111', '010', '010', '010', '001', '001']);
  for (const width of [1280, 481, 390, 320]) {
    await page.setViewportSize(viewport(width));
    await checkWidth(page, width);
    const wrapped = await headers.evaluateAll((cells) =>
      cells
        .filter((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return range.getClientRects().length > 1;
        })
        .map((cell) => cell.textContent),
    );
    assert.deepEqual(wrapped, [], `${lang} at ${width}px: ${wrapped.join(', ')}`);
  }
  await page.goBack();
  await page.locator('#start').waitFor();
  await page.locator('.guide-steps a[href="#sync"]').click();
  await page.locator('#sync').waitFor();
  assert.equal(await page.locator('#start').isVisible(), false);
  await page.goBack();
  await page.locator('#start').waitFor();
  await page.goto(url + '#profiles');
  await page.reload();
  await page.locator('#profiles').waitFor();
  assert.ok(await page.locator('#profiles').evaluate((el) => el.getBoundingClientRect().top < innerHeight));
  await page.locator('.guide-views a[href="#start"]').click();
  await page.locator('#start').waitFor();
  await page.locator('.guide-views a[href="#contents"]').click();
  await page.locator('#contents').waitFor();
  assert.equal(await page.locator('#contents li a').count(), sections.length);
  assert.equal(await page.locator('#chrome #use-once strong').count(), 2);
  assert.ok(await page.locator('#backup #storage-restore').isVisible());
  assert.match(await page.locator('#split').innerText(), /240/);
}

// 取り込み前の共有案内と、通知を閉じた後の対処法を各言語の目次から探せること。
async function checkImportGuides(browser) {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    viewport: viewport(320),
  });
  context.setDefaultTimeout(8000);
  await context.route('**/*', serve);
  context.on('weberror', (error) => errors.push(error.error().message));
  const page = await context.newPage();
  for (const [lang, importLabel, manualSave, check, review, notion, hatena, undo, siteIcons] of [
    [
      'ja',
      'Markdownを取り込む',
      'URLを追加',
      '状態を再確認',
      '投稿を確認',
      'NotionのCSVを取り込む',
      'はてなブックマーク',
      '今回の取り込みを取り消す',
      'サイトのアイコンを表示',
    ],
    [
      'en',
      'Import Markdown',
      'Add URL',
      'Check status again',
      'Review post',
      'Import Notion CSV',
      'Hatena Bookmark',
      'Undo last import',
      'Show site icons',
    ],
    [
      'ko',
      'Markdown 가져오기',
      'URL 추가',
      '상태 다시 확인',
      '게시물 확인',
      'Notion CSV 가져오기',
      '하테나 북마크',
      '마지막 가져오기 실행 취소',
      '사이트 아이콘 표시',
    ],
    [
      'zh-CN',
      '导入 Markdown',
      '添加网址',
      '重新检查状态',
      '查看帖子',
      '导入 Notion CSV',
      'Hatena Bookmark',
      '撤销上次导入',
      '显示网站图标',
    ],
    [
      'zh-TW',
      '匯入 Markdown',
      '新增網址',
      '重新檢查狀態',
      '檢視貼文',
      '匯入 Notion CSV',
      'Hatena Bookmark',
      '復原上次匯入',
      '顯示網站圖示',
    ],
  ]) {
    const localePath = lang === 'ja' ? '' : lang + '/';
    const url = guide + localePath;
    await page.setViewportSize(viewport(320));
    await checkStart(page, url, lang);
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    const tagAdvice = page.locator('#search details#tag-advice');
    assert.match(await tagAdvice.locator('summary').textContent(), /AI/);
    assert.match(await tagAdvice.locator('p').last().textContent(), /TrueFav\s+MCP.*10/s);
    const automatic = page.locator('#cloud-mcp #ai-auto-apply');
    const autoTitle = {
      ja: 'AIの変更を自動で反映',
      en: 'Apply AI changes automatically',
      ko: 'AI 변경 사항 자동 반영',
      'zh-CN': '自动应用 AI 更改',
      'zh-TW': '自動套用 AI 變更',
    }[lang];
    assert.ok((await automatic.locator('strong').textContent()).includes(autoTitle), lang);
    assert.match(await automatic.textContent(), /Markdown/);
    assert.match(await automatic.textContent(), /0\.25\.6/);
    assert.match(await automatic.textContent(), /100/);
    const androidTest = page.locator('#mobile a[href$="#android-test"]');
    assert.ok(await androidTest.isVisible(), lang);
    assert.equal(await androidTest.evaluate((a) => a.href), base + 'about/' + localePath + '#android-test');
    await page.locator('#contents a[href="#migration"]').click();
    await page.waitForURL(url + '#migration');
    const migration = page.locator('#migration');
    assert.match(await migration.locator('aside').innerText(), /AI/);
    const visible = (await migration.innerText()).replace(/\s+/g, ' ');
    for (const text of [
      importLabel,
      notion,
      hatena,
      undo,
      'Evernote',
      'ENEX',
      'Obsidian',
      '.md',
      '.markdown',
      'UTF-8',
      '50 MB',
    ])
      assert.ok(visible.includes(text), lang + ' ' + text);
    await migration.locator('summary').click();
    await page.locator('#contents a[href="#social"]').click();
    await page.waitForURL(url + '#social');
    const warning = page.locator('#capture-warning');
    await warning.waitFor();
    assert.ok((await page.locator('#capture-warning + p').innerText()).includes(manualSave));
    assert.ok((await page.locator('#capture-warning + p').innerText()).includes(review));
    const sidebar = await page.locator('#side-panel + ol').innerText();
    for (const value of ['112', '180', '400', '300', 'Esc'])
      assert.ok(sidebar.includes(value), lang + ' ' + value);
    assert.ok(
      (await page.locator('#side-panel ~ p').filter({ hasText: siteIcons }).count()) > 0,
      lang + ' ' + siteIcons,
    );
    assert.ok((await page.locator('#advanced').textContent()).includes('URL'));
    assert.ok((await page.locator('#update-history + p').textContent()).includes('Android'));
    assert.ok((await page.locator('#new-tab-suggestions p').first().textContent()).includes('TrueFav'));
    await page.locator('#capture-warning + p + details summary').click();
    const details = (await page.locator('#capture-warning + p + details').innerText()).replace(/\s+/g, ' ');
    assert.ok(details.includes(check) && details.includes('10'), lang);
    const [history, links, recover, sync, backup] = {
      ja: ['変更履歴', 'メモのリンク', '選んだ版で同期を再開', '前回の同期の詳細', '何日たったか'],
      en: [
        'Note history',
        'Note links',
        'Resume sync with selected copies',
        'Last sync details',
        'days since',
      ],
      ko: [
        '메모 변경 기록',
        '메모 링크 관리',
        '선택한 버전으로 동기화 재개',
        '지난 동기화 세부 정보',
        '며칠이 지났는지',
      ],
      'zh-CN': ['笔记历史', '笔记链接', '使用所选版本继续同步', '上次同步详情', '距上次备份的天数'],
      'zh-TW': ['筆記歷程', '筆記連結', '使用所選版本繼續同步', '上次同步詳細資訊', '距上次備份的天數'],
    }[lang];
    for (const [id, label] of [
      ['note-history', history],
      ['note-links', links],
      ['sync-recovery', recover],
    ]) {
      const entry = page.locator('#' + id);
      await entry.locator('summary').click();
      assert.ok((await entry.innerText()).replace(/\s+/g, ' ').includes(label), lang + ' ' + id);
    }
    assert.ok((await page.locator('#sync').innerText()).includes(sync), lang);
    assert.ok((await page.locator('#backup').innerText()).replace(/\s+/g, ' ').includes(backup), lang);
    assert.match(await page.locator('#profiles').innerText(), /0\.21\.4/);
    assert.match(await page.locator('#note-history').innerText(), /20/);
    const cardLinks = page.locator('.chapters a[href="#card-detail-open"]');
    assert.equal(await cardLinks.count(), 2, lang);
    assert.match(await cardLinks.last().locator('..').innerText(), /Alt\+Enter/);
    await cardLinks.last().click();
    await page.locator('#card-detail[open]').waitFor();
    const copyLink = {
      ja: '内部リンクをコピー',
      en: 'Copy internal link',
      ko: '내부 링크 복사',
      'zh-CN': '复制内部链接',
      'zh-TW': '複製內部連結',
    }[lang];
    assert.ok((await page.locator('#card-detail').innerText()).replace(/\s+/g, ' ').includes(copyLink), lang);
    for (const width of [320, 1280]) {
      await page.setViewportSize(viewport(width));
      await checkWidth(page, width);
    }
  }
  await context.close();
  assert.deepEqual(errors, []);
}

// 遅延読み込みの画像もスクロールして検査する。リンク切れや代替テキストだけの表示を見逃さない。
async function checkGuide(page, width) {
  await page.locator('h1').waitFor();
  await page.locator('.guide-views a[href="#contents"]').click();
  await page.locator('#contents').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja');
  const saving = await page.locator('#save').innerText();
  assert.match(saving, /保存.*検索.*カードやメモ.*検索語.*開発者に送りません/);
  assert.match(saving, /リンク先に直接アクセス/);
  assert.match(await page.locator('#sync').innerText(), /保存先に直接送り.*公式サーバーは経由しません/);
  const cloud = await page.locator('#cloud-mcp').innerText();
  assert.match(cloud, /一時的に読み取り.*カードやメモの内容は公式サーバーに保存しません.*認証情報.*保管/);
  assert.match(cloud, /検索結果はAIの会話履歴に残る/);
  assert.equal(await page.locator('#split > summary').innerText(), '検索用データを分割保存する');
  assert.match(await page.locator('#mcp').innerText(), /公式サーバーを経由しません.*外部のAIサービス/);
  for (const size of width === 390 ? [390, 320] : [1280, 768, 1024, 1440]) {
    await page.setViewportSize(viewport(size));
    await checkWidth(page, size);
    // 非表示の「目的別」の動画ポスターは checkExamples で確認する。
    for (const image of await page.locator('img:not(.example-play img)').all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate((img) => img.decode());
      const box = await image.boundingBox();
      assert.ok(
        box && box.x >= -1 && box.x + box.width <= size + 1,
        size + 'pxで画像の表示を確認してください',
      );
    }
    if (size === width) await capture(page, 'guide', width);
  }
  await page.setViewportSize(viewport(width));
  for (const name of ['save', 'search', 'sync']) {
    const image = page.locator(`img[src="./${name}.png"]`);
    assert.ok(await image.evaluate((img) => img.naturalWidth > 0 && img.alt.trim().length > 0));
  }

  const links = await page
    .locator('a[href]')
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
  for (const href of links) {
    assert.ok(href && new URL(href, guide).protocol === 'https:', '無効なリンク ' + href);
    if (href.startsWith('#')) {
      assert.ok(await page.evaluate((hash) => !!document.getElementById(hash.slice(1)), href), href);
    }
  }
  for (const id of sections) {
    const hash = '#' + id;
    const target = page.locator(hash);
    assert.equal(await target.count(), 1, hash);
    await page.locator(`a[href="${hash}"]:visible`).first().click();
    await page.waitForURL(guide + hash);
    await page.waitForFunction((id) => {
      const box = document.getElementById(id).getBoundingClientRect();
      return box.top >= -1 && box.top < innerHeight && box.height > 0;
    }, id);
  }
  // 同梱ポリシーでも開発者への送信、サーバーでの処理と保管を区別していること。
  await page.goto(base + 'privacy.html#privacy');
  const policy = await page.locator('#privacy').innerText();
  assert.match(policy, /検索語をTrueFavの開発者に送りません/);
  assert.match(policy, /カードやメモの内容は公式サーバーに保存しません.*認証情報.*保管/);

  // 遷移先のURLに加え、通常版とデモで異なる内容が表示されることも確かめる。
  for (const [href, selector] of [
    ['../index.html?demo=1', '.post-grid .post-card'],
    ['../', '.empty-state'],
    ['../about/', 'header a[href="../guide/"]'],
  ]) {
    await page.goto(guide);
    const link = page.locator(`a[href="${href}"]:visible`).first();
    const blank = (await link.getAttribute('target')) === '_blank';
    const nextPage = blank ? page.context().waitForEvent('page') : Promise.resolve(page);
    await link.click();
    const next = await nextPage;
    await next.waitForURL(new URL(href, guide).href);
    await next.locator(selector).last().waitFor();
    if (href.includes('demo=1')) {
      await next.locator(selector).nth(23).waitFor();
      assert.equal(await next.locator(selector).count(), 24);
    }
    if (blank) await next.close();
  }
}

async function openGuide(page, selector) {
  const link = page.locator(selector + ' .guide-link');
  assert.equal(await link.getAttribute('href'), './guide/');
  assert.equal(await link.getAttribute('target'), '_blank');
  const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
  await tab.waitForURL(guide);
  await tab.locator('h1').waitFor();
  assert.equal(page.url(), base);
  assert.ok(await tab.evaluate(() => window.opener === null));
  return tab;
}

async function checkSidebar(page, mobile) {
  if (mobile) {
    await page.getByRole('button', { name: 'メニューを開く', exact: true }).click();
    await page.locator('.sidebar.open').waitFor();
  }
  const tab = await openGuide(page, '.sidebar-bottom');
  await tab.close();
  if (mobile) {
    await page.keyboard.press('Escape');
    await page.locator('.sidebar').waitFor({ state: 'hidden' });
  }
}

// Shortcuts自体は実行しない。共有する値、シートを閉じた場合と利用できない場合を模擬する。
async function checkPhoneSetup(browser, width) {
  const context = await browser.newContext({
    viewport: viewport(width),
    locale: 'ja-JP',
    isMobile: true,
    hasTouch: true,
    offline: true,
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(8000);
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route('**/*', serve);
  await context.addInitScript((ipad) => {
    if (ipad) Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
    else Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone)' });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    window.shares = [];
    Object.defineProperty(navigator, 'share', {
      value: async (data) => {
        window.shares.push(data);
        throw new DOMException('', window.shares.length === 1 ? 'AbortError' : 'NotAllowedError');
      },
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new DOMException('', 'NotAllowedError');
        },
      },
    });
  }, width > 600);
  const page = await context.newPage();
  await page.goto(guide + '#mobile');
  if (await page.locator('#iphone .install-shortcut').count()) {
    assert.equal(await page.locator('#iphone ol').count(), 0);
    assert.ok(await page.locator('#iphone .install-shortcut').isVisible());
  } else await page.locator('#iphone summary').click();
  await page.locator('#iphone a[href="../index.html#phone-setup"]').click();
  const android = page.locator('dialog[open] .sharing-guide a.android-test');
  await android.waitFor();
  assert.equal(await android.evaluate((a) => a.href), base + 'about/#android-test');
  assert.ok(await android.evaluate((a) => a.getBoundingClientRect().right <= innerWidth));
  const ios = page.locator('dialog[open] .shortcut-guide');
  await ios.waitFor();
  assert.equal(page.url(), base + 'index.html');
  assert.ok(
    await page
      .locator('.sharing-guide')
      .first()
      .evaluate((el) => el.matches('.shortcut-guide')),
  );
  assert.equal(await ios.locator('a').getAttribute('href'), 'shortcuts://create-shortcut');
  assert.equal(await ios.locator('input').inputValue(), base + 'index.html#share=&text=');
  assert.ok(await ios.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await capture(page, 'iphone', width);
  await ios.getByRole('button', { name: '設定用URLをコピー' }).click();
  assert.ok(
    await ios
      .locator('input')
      .evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length),
  );
  const test = ios.getByRole('button', { name: '共有メニューで試す' });
  assert.deepEqual(await page.evaluate(() => window.shares), []);
  await test.click();
  assert.deepEqual(await page.evaluate(() => window.shares), [
    { url: 'https://truefav.github.io/guide/#mobile' },
  ]);
  assert.ok(await test.isVisible());
  await test.click();
  await test.waitFor({ state: 'detached' });
  assert.match(await ios.locator('.shortcut-test').innerText(), /ブラウザで開いたページ/);
  await page.reload();
  await page.locator('.empty-state').waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await context.close();
  assert.deepEqual(errors, []);
}

async function checkApp(browser, width) {
  const mobile = width === 390;
  const context = await browser.newContext({
    viewport: viewport(width),
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    offline: true,
  });
  context.setDefaultTimeout(8000);
  context.on('weberror', (error) => errors.push(error.error().message));
  context.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await context.route('**/*', serve);
  const page = await context.newPage();
  await page.goto(base);
  const empty = page.locator('.empty-state');
  await empty.waitFor();
  await checkWidth(page, width);
  await capture(page, 'app', width);
  await empty.locator('.empty-restore > summary').click();
  await empty.getByRole('button', { name: '保存先と同期', exact: true }).click();
  await page.locator('dialog [role=tab][aria-selected=true]').filter({ hasText: '保存先と同期' }).waitFor();
  const edition = 'Web版 · ' + JSON.parse(await readFile('package.json', 'utf8')).version;
  assert.equal(await page.locator('.brand-caption').textContent(), edition);
  assert.equal(await page.locator('.settings-dialog > .dialog-heading p').innerText(), edition);
  // 保存先の説明はプライバシーに限定し、支援は基本設定から別タブで案内する。
  const support = page.locator('.policy-links a[href="./about/#support"]');
  assert.equal(await support.count(), 0);
  await page.locator('#settings-tab-general').click();
  assert.equal(await support.innerText(), '開発を支援する');
  assert.equal(await support.getAttribute('rel'), 'noopener noreferrer');
  await support.scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, 'settings-' + width + '.png') });
  const [about] = await Promise.all([context.waitForEvent('page'), support.click()]);
  await about.waitForURL(base + 'about/#support');
  await about.locator('#support h2').waitFor();
  assert.ok(await about.evaluate(() => window.opener === null && !document.referrer));
  assert.ok(await about.locator('#support h2').evaluate((h) => h.getBoundingClientRect().top < innerHeight));
  assert.equal(page.url(), base);
  await about.close();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
  await empty.locator('.empty-help > summary').click();
  const tab = await openGuide(page, '.empty-state');
  await checkGuide(tab, width);
  await tab.close();
  await checkSidebar(page, mobile);

  await empty.getByRole('button', { name: 'URLを貼り付ける' }).click();
  const form = page.locator('#bookmark-form');
  await form.locator('input[type=url]').fill('https://example.com/');
  await form.getByLabel('タイトル', { exact: true }).fill('週末の喫茶店めぐり');
  await page.getByRole('button', { name: '保存する', exact: true }).click();
  const card = page.locator('.post-card').filter({ hasText: '週末の喫茶店めぐり' });
  await card.waitFor();
  await empty.waitFor({ state: 'hidden' });
  await checkSidebar(page, mobile);
  await card.waitFor();

  await page.goto(base + 'about/');
  await page.locator('.hero a[href="../guide/#chrome"]').click();
  await page.waitForURL(guide + '#chrome');
  await page.locator('#chrome a[href="#backup"]').click();
  await page.waitForURL(guide + '#backup');
  await page.goto(base + 'about/');
  await page.locator('.hero a[href="#mcp"]').click();
  await page.locator('#mcp a[href="../guide/#mcp"]').click();
  await page.waitForURL(guide + '#mcp');
  await page.locator('#mcp a[href="https://github.com/TrueFav/TrueFav/blob/main/mcp/README.md"]').waitFor();
  await page.goto(base + 'about/#truefav-mcp');
  await page.locator('#truefav-mcp a[href="../guide/#cloud-mcp"]').click();
  await page.waitForURL(guide + '#cloud-mcp');
  const cloud = page.locator('#cloud-mcp');
  const setup = await cloud.locator('ol.steps').first().innerText();
  assert.match(setup, /AI連携.*AIでカードを検索.*会話をメモに保存/);
  assert.match(setup, /クラウド接続用のワンタイムコード.*次へ/);
  assert.match(setup, /検索できる期間.*7日/);
  assert.match(await page.locator('#mcp').innerText(), /AI連携.*このPCだけで連携/);
  await cloud.locator('a[href="https://chatgpt.com/plugins"]').waitFor();
  await cloud.locator('a[href="#claude"]').click();
  await page.waitForURL(guide + '#claude');
  await cloud.locator('a[href="https://claude.ai/customize/connectors"]').waitFor();
  assert.match(await cloud.innerText(), /自動登録（DCR）/);
  await cloud.locator('#cli summary').click();
  const cli = await cloud.locator('#cli').innerText();
  assert.match(cli, /--callback-port 47821/);
  assert.match(cli, /http:\/\/127\.0\.0\.1:47822\/callback/);
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1));
  await cloud.locator('a[href="#mcp"]').click();
  await page.waitForURL(guide + '#mcp');
  await page.locator('#mcp a[href="#cloud-mcp"]').click();
  await page.waitForURL(guide + '#cloud-mcp');
  await page.goto(base + 'about/');
  await page.locator('header a[href="../guide/"]').click();
  await page.waitForURL(guide);
  await page.locator('h1').waitFor();
  await context.close();
  assert.deepEqual(errors, []);
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  await checkImportGuides(browser);
  console.log(
    'PASS: local guide search, aliases, hidden paragraphs, IME, return and settings in five languages.',
  );
  console.log('PASS: examples, direct links, return navigation and board help in five languages.');
  console.log('PASS: sync recovery, profile search, backup age, note history and links in five languages.');
  console.log('PASS: import guidance and auto-save warnings in five languages at 320/1280px.');
  for (const width of [320, 390, 768]) await checkPhoneSetup(browser, width);
  console.log('PASS: phone shortcut setup, manual copy, share cancellation and fallback at 320/390/768px.');
  for (const width of [1280, 390]) await checkApp(browser, width);
  console.log(
    `PASS: guide links, mobile menu, first save, cloud and local MCP, ${sections.length} sections, images and layouts at 320–1440px.`,
  );
} finally {
  await browser.close();
}
