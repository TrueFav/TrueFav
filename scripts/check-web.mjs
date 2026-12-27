// Exercise generated files in an isolated DOM with an in-memory IndexedDB.
import { tsImport } from 'tsx/esm/api';
import { Window } from 'happy-dom';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { localePath, officialSite, pageLocales, publicBase, withMetadata } from './web-metadata.mjs';
import { metricsOrigin } from './site-analytics.mjs';

const { phixivAvailable } = await tsImport('../src/lib/phixiv.ts', import.meta.url);
const read = (file) => readFileSync('web-dist/' + file, 'utf8');
const base = publicBase(process.env.TRUEFAV_WEB_PUBLIC_URL);
const verificationFile = 'googlee09f1a84d740f9a5.html';
const analyticsFiles = ['site-analytics.js', 'analytics-choice.css', 'site-metrics.html', 'site-metrics.js'];
const analytics = base === officialSite && existsSync('web-dist/site-analytics.js');
const withAnalytics = (page) => analytics && (page === 'about' || page === 'guide');
const locales = { ja: 'ja_JP', en: 'en_US', ko: 'ko_KR', 'zh-CN': 'zh_CN', 'zh-TW': 'zh_TW' };
const guideStories = [
  ['journal', 'journal', 'checklist'],
  ['collection', 'creative', 'social'],
  ['bookmarks', 'bookmarks', 'quick-search'],
  ['knowledge', 'research', 'note-links'],
  ['reading', 'reading', 'board'],
  ['travel', 'travel', 'card-detail-open'],
  ['ai', 'ai', 'cloud-mcp'],
];

// 公式サイト以外への混入や、同じ出力先を使い回した場合のファイルの残りを検出する。
for (const file of analyticsFiles) assert.equal(existsSync('web-dist/' + file), analytics, file);
if (analytics) {
  assert.notEqual(metricsOrigin, new URL(officialSite).origin);
  assert.equal(new URL(metricsOrigin).protocol, 'https:');
  assert.equal(read('analytics-choice.css'), readFileSync('web/analytics-choice.css', 'utf8'));
  for (const file of ['site-analytics.js', 'site-metrics.js']) new Script(read(file));
}

// 独立ページの削除漏れと、アプリ・ガイド・サイトマップからの古い導線を検出する。
assert.ok(!existsSync('web-dist/styles'));
for (const file of readdirSync('web-dist', { recursive: true })) {
  if (!/\.(?:html|js|xml)$/.test(file)) continue;
  const content = read(file);
  assert.ok(!content.includes('/styles/'), file);
  if (file !== 'site-metrics.js' && file !== 'site-metrics.html') {
    assert.doesNotMatch(content, /googletagmanager\.com\/gtag\/js/i, file);
    const framePolicy = 'frame-src ' + metricsOrigin + '/site-metrics.html';
    const isArticle = /^(about|guide)\/(?:[\w-]+\/)?index\.html$/.test(file.replaceAll('\\', '/'));
    const body = analytics && isArticle ? content.replace(framePolicy, '') : content;
    if (file !== 'site-analytics.js') assert.doesNotMatch(body, /site-metrics\.(js|html)/, file);
  }
  if (!withAnalytics(file.split(/[\\/]/)[0])) {
    assert.doesNotMatch(content, /site-analytics\.js|analytics-choice\.css/, file);
  }
}

function checkGuideStories(doc, lang, file) {
  const choices = doc.querySelectorAll('#use-cases nav.style-choices a');
  const stories = doc.querySelectorAll('#use-cases #quick-videos > article');
  assert.equal(choices.length, guideStories.length, file);
  assert.equal(stories.length, guideStories.length, file);
  assert.equal(
    doc.querySelector('.guide-examples, .example-videos, video, source, link[as="video"]'),
    null,
    file,
  );
  const ids = [...doc.querySelectorAll('[id]')].map((node) => node.id);
  assert.equal(new Set(ids).size, ids.length, file + ' 章と活用スタイルのIDが重複しています');
  for (const [index, [id, movie, chapter]] of guideStories.entries()) {
    const story = stories[index];
    assert.equal(story.id, 'use-cases-' + id);
    assert.equal(choices[index].getAttribute('href'), '#' + story.id);
    assert.ok(story.querySelector('.text h2')?.textContent.trim(), file);
    assert.equal(story.querySelectorAll('.text ol > li').length, 3);
    assert.equal(story.querySelector('.learn').getAttribute('href'), '#' + chapter);
    const demo = (lang === 'ja' ? '../' : '../../') + 'index.html?demo=1&style=' + id + '&lang=' + lang;
    assert.equal(story.querySelector('.cta').getAttribute('href'), demo);
    const next = guideStories[(index + 1) % guideStories.length][0];
    assert.equal(story.querySelector('.next').getAttribute('href'), '#use-cases-' + next);
    const stem = '/guide/examples/' + movie;
    const resolvePath = (path) => new URL(path, 'https://example.invalid/' + file).pathname;
    const play = story.querySelector('figure a.example-play');
    assert.equal(resolvePath(play.getAttribute('href')), stem + '.mp4');
    const poster = play.querySelector('img[loading="lazy"]');
    assert.equal(resolvePath(poster.getAttribute('src')), stem + '.png');
    const bytes = readFileSync('web-dist' + stem + '.png');
    assert.equal(Number(poster.width), bytes.readUInt32BE(16));
    assert.equal(Number(poster.height), bytes.readUInt32BE(20));
    assert.ok(story.querySelector('figcaption')?.textContent.trim(), file);
  }
}

// Play から開くポリシーは、アプリと同じ全文を接続やスクリプトなしで読める。
{
  const policy = JSON.parse(readFileSync('src/lib/android-privacy.json', 'utf8'));
  const win = new Window();
  try {
    const doc = new win.DOMParser().parseFromString(read('android-privacy.html'), 'text/html');
    assert.equal(doc.querySelectorAll('script, iframe, [src], link, form').length, 0);
    assert.deepEqual(Object.keys(policy.locales), Object.keys(locales));
    for (const lang of Object.keys(locales)) {
      const copy = policy.locales[lang];
      const item = doc.getElementById(lang);
      assert.equal(item.lang, lang);
      assert.equal(doc.querySelector('nav a[href="#' + lang + '"]').textContent, copy.name);
      assert.equal(item.querySelector('h2').textContent, copy.title);
      assert.equal(item.querySelector('a[href^="mailto:"]').getAttribute('href'), 'mailto:' + policy.contact);
      const id = lang === 'ja' ? 'delete' : 'delete-' + lang;
      const target = item.querySelector('h3#' + id);
      assert.equal(doc.querySelectorAll('#' + id).length, 1);
      assert.equal(item.querySelector('a[href="#' + id + '"]').textContent, target.textContent);
      assert.equal(target.textContent, copy.sections.find(([, , anchor]) => anchor === 'delete')[0]);
      assert.deepEqual(
        [...item.querySelectorAll('h3')].map((h) => [h.textContent, h.nextElementSibling.textContent]),
        copy.sections.map(([heading, text]) => [heading, text]),
      );
    }
  } finally {
    await win.happyDOM.close();
  }
}

// リダイレクトや共有のパラメーターを含むURLは索引に載せない。
async function checkSearchFiles() {
  if (base !== officialSite) {
    for (const file of ['robots.txt', 'sitemap.xml', verificationFile, 'about/' + verificationFile])
      assert.ok(!existsSync('web-dist/' + file), file);
    return;
  }
  assert.equal(read(verificationFile).trim(), 'google-site-verification: ' + verificationFile);
  assert.equal(read('about/' + verificationFile), read(verificationFile));
  assert.equal(read('robots.txt'), 'User-agent: *\nDisallow:\n\nSitemap: ' + base + 'sitemap.xml\n');
  const expected = [base, base + 'privacy.html'];
  for (const section of ['about/', 'guide/', 'migrate/', 'videos/'])
    for (const lang of Object.keys(locales)) expected.push(base + section + localePath(lang));
  const win = new Window();
  try {
    const xml = new win.DOMParser().parseFromString(read('sitemap.xml'), 'application/xml');
    assert.equal(xml.documentElement.localName, 'urlset');
    assert.equal(xml.documentElement.getAttribute('xmlns'), 'http://www.sitemaps.org/schemas/sitemap/0.9');
    assert.equal(xml.documentElement.getAttribute('xmlns:xhtml'), 'http://www.w3.org/1999/xhtml');
    const found = [];
    for (const entry of xml.getElementsByTagName('url')) {
      const href = entry.querySelector('loc').textContent;
      found.push(href);
      const links = [...entry.getElementsByTagName('xhtml:link')];
      const section = href.slice(base.length).split('/')[0];
      if (['about', 'guide', 'migrate', 'videos'].includes(section)) {
        const targets = [...Object.keys(locales), 'x-default'];
        assert.deepEqual(
          links.map((link) => link.getAttribute('hreflang')),
          targets,
        );
        for (const link of links) {
          const lang = link.getAttribute('hreflang');
          assert.equal(link.getAttribute('rel'), 'alternate');
          assert.equal(
            link.getAttribute('href'),
            base + section + '/' + localePath(lang === 'x-default' ? 'en' : lang),
          );
        }
      } else assert.equal(links.length, 0);
    }
    assert.deepEqual(found.sort(), expected.sort());
  } finally {
    await win.happyDOM.close();
  }
}
await checkSearchFiles();

// 生成済み HTML の設定を、外部ファイルの読み込みやスクリプト実行をせずに調べる。
async function checkPageHead(file, expectedRules) {
  const win = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  try {
    const doc = new win.DOMParser().parseFromString(read(file), 'text/html');
    const head = [...doc.head.children];
    const firstResource = head.findIndex((node) => node.matches('link, script, style'));

    // 読み込み開始後の指定や、後から追加された別の指定も見逃さない。
    function policy(selector) {
      const entries = doc.querySelectorAll(selector);
      assert.equal(entries.length, 1, file + ' ' + selector);
      const position = head.indexOf(entries[0]);
      assert.ok(position >= 0 && position < firstResource, file + ' 設定の位置 ' + selector);
      return entries[0].content;
    }

    assert.equal(policy('meta[name="referrer" i]'), 'no-referrer', file + ' リファラー');
    const csp = policy('meta[http-equiv="Content-Security-Policy" i]');
    const rules = csp
      .split(';')
      .map((rule) => rule.trim())
      .filter(Boolean);
    assert.deepEqual(rules.sort(), expectedRules.sort(), file + ' CSP');

    if (file.endsWith('index.html')) {
      const directory = file.slice(0, -'index.html'.length);
      const canonical = doc.querySelectorAll('link[rel="canonical"]');
      if (base) {
        const url = base + directory;
        const image = base + 'about/' + localePath(doc.documentElement.lang) + 'preview.png';
        assert.equal(canonical.length, 1);
        assert.equal(canonical[0].getAttribute('href'), url);
        const fields = {
          'og:title': doc.title,
          'og:description': doc.querySelector('meta[name=description]').content,
          'og:type': 'website',
          'og:url': url,
          'og:image': image,
          'og:image:width': '1200',
          'og:image:height': '630',
          'og:image:type': 'image/png',
          'twitter:card': 'summary_large_image',
          'twitter:image': image,
          'twitter:title': doc.title,
          'twitter:description': doc.querySelector('meta[name=description]').content,
        };
        for (const [key, value] of Object.entries(fields)) {
          const entries = doc.querySelectorAll(
            'meta[' + (key.startsWith('og:') ? 'property' : 'name') + '="' + key + '"]',
          );
          assert.equal(entries.length, 1, key);
          assert.equal(entries[0].content, value, key);
        }
        const alt = doc.querySelector('meta[property="og:image:alt"]').content;
        assert.ok(alt);
        assert.equal(doc.querySelector('meta[name="twitter:image:alt"]').content, alt);
      } else {
        assert.equal(canonical.length, 0);
        assert.equal(doc.querySelector('meta[property^="og:"],meta[name^="twitter:"]'), null);
        assert.equal(doc.querySelector('link[hreflang],meta[name=robots]'), null);
      }
      if (directory) {
        const [page, language] = directory.split('/');
        const lang = language || 'ja';
        assert.equal(doc.querySelector('iframe, form, meta[name=truefav-google-client]'), null);
        const scripts = [...doc.querySelectorAll('script')];
        const expected = page === 'guide' ? [(language ? '../' : './') + 'search.js'] : [];
        if (withAnalytics(page)) expected.push('/site-analytics.js');
        assert.deepEqual(
          scripts.map((script) => script.getAttribute('src')),
          expected,
          file,
        );
        for (const script of scripts) {
          assert.ok(script.hasAttribute('defer') && !script.hasAttribute('async'), file);
          assert.equal(script.textContent.trim(), '', file);
        }
        assert.equal(
          doc.querySelectorAll('link[rel="stylesheet"][href="/analytics-choice.css"]').length,
          withAnalytics(page) ? 1 : 0,
          file,
        );
        if (page === 'guide') checkGuideStories(doc, lang, file);
        const shortcut = page === 'guide' && process.env.TRUEFAV_IOS_SHORTCUT_URL?.trim();
        const installs = doc.querySelectorAll('a[href^="https://www.icloud.com/shortcuts/"]');
        assert.equal(installs.length, shortcut ? 1 : 0, file + ' shortcut');
        if (shortcut) {
          assert.equal(base, 'https://truefav.github.io/');
          assert.equal(installs[0].href, shortcut);
          assert.equal(installs[0].rel, 'noopener noreferrer');
          assert.ok(installs[0].matches('#mobile .install-shortcut'));
          assert.equal(installs[0].closest('details'), null);
          assert.ok(installs[0].matches('#iphone .install-shortcut'));
          assert.equal(doc.querySelector('#iphone ol, #iphone summary'), null);
        }
        if (page === 'migrate' || page === 'videos') {
          assert.equal(doc.documentElement.lang, lang);
          assert.equal(doc.querySelectorAll('header .languages a').length, 5);
          if (page === 'migrate') {
            const registry = JSON.parse(readFileSync('src/integrations/migrations/catalog.json', 'utf8'));
            assert.equal(doc.querySelectorAll('article').length, registry.length);
            for (const { id } of registry)
              assert.ok(
                doc
                  .getElementById(id)
                  .querySelector('.cta')
                  .getAttribute('href')
                  .endsWith('#migrate=' + id),
              );
          } else {
            assert.equal(doc.querySelectorAll('video[preload="none"][controls]').length, 8);
            for (const el of doc.querySelectorAll('video,track')) {
              for (const key of el.tagName === 'VIDEO' ? ['src', 'poster'] : ['src']) {
                const path = el.getAttribute(key).replace(/^(?:\.\.\/)+/, '');
                assert.match(path, /^videos\/[1-4]-(ja|en|ko|zh-CN|zh-TW)\.(png|mp4|vtt)$/);
                assert.ok(readFileSync('web/' + path).equals(readFileSync('web-dist/' + path)));
              }
            }
          }
          return;
        }
        const storeURL =
          'https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=' +
          lang +
          '&utm_source=truefav_' +
          page +
          '&utm_medium=referral&utm_campaign=chrome_extension';
        const install = doc.querySelector(
          (page === 'about' ? '.hero' : '#chrome') + ' a[href="' + storeURL + '"]',
        );
        assert.ok(install?.textContent.trim(), file + ' needs a localized Chrome Web Store link');
        assert.equal(install.target, '_blank');
        assert.equal(install.rel, 'noopener noreferrer');
        const prefix = language ? '../../' : '../';
        if (page === 'about') {
          // グループへの参加、Playでの参加登録、インストールの順序を全言語でそろえる。
          assert.ok(doc.querySelector('.hero a[href="#android-test"]'), file);
          const steps = [...doc.querySelectorAll('#android-test ol li a')];
          assert.deepEqual(
            steps.map((a) => a.href),
            [
              'https://groups.google.com/g/truefav-android-testers',
              'https://play.google.com/apps/testing/io.github.truefav.mobile',
              'https://play.google.com/store/apps/details?id=io.github.truefav.mobile',
            ],
            file,
          );
          for (const step of steps) {
            assert.equal(step.rel, 'noopener noreferrer');
            assert.equal(step.target, '_blank');
          }
          const video = doc.querySelector(
            '#android-test video[controls][playsinline][preload="none"]:not([autoplay])',
          );
          const media = (language ? '../' : './') + 'android/';
          const clip = media + (lang === 'ja' ? 'ja' : 'en');
          assert.equal(video?.getAttribute('src'), clip + '.mp4', file);
          assert.equal(video.getAttribute('poster'), clip + '.png');
          const captions = video.querySelector('track[kind="captions"]');
          assert.equal(captions.getAttribute('src'), media + lang + '.vtt');
          assert.equal(captions.getAttribute('srclang'), lang);
          assert.equal(captions.hasAttribute('default'), !['ja', 'en'].includes(lang));
          const note = doc.querySelector('.hero .privacy-note');
          const title = note?.querySelector('#privacy-promise')?.textContent.trim();
          assert.ok(title && !note.querySelector('details #privacy-promise'), file);
          assert.equal(note.querySelectorAll('ul > li').length, 3, file);
          const backup = prefix + 'guide/' + (language ? lang + '/' : '') + '#backup';
          assert.equal(note.querySelector('ul a').getAttribute('href'), backup, file);
          assert.ok(note.querySelector('ul a[href="#developers"]'), file);
          assert.match(doc.querySelector('#developers').textContent, /MIT/, file);
          assert.match(doc.querySelector('#continuity').textContent, /JSONL/, file);
          assert.equal(doc.querySelector('#continuity a').getAttribute('href'), backup, file);
          assert.ok(note.querySelector('details summary').textContent.trim());
          const policy = note.querySelector('details a');
          assert.equal(
            policy.getAttribute('href'),
            prefix + 'privacy.html#privacy' + (language ? '-' + lang : ''),
          );
          assert.equal(policy.hreflang, lang);
          assert.ok(note.querySelector('details').textContent.includes('AI'));
        }
        assert.equal(doc.documentElement.lang, lang);
        assert.ok(doc.querySelector('a[href="' + prefix + '"]'));
        assert.ok(doc.querySelector('a[href^="' + prefix + 'index.html?demo=1"]'));
        assert.ok(doc.querySelector('link[href="' + prefix + 'languages.css"]'));
        for (const target of pageLocales) {
          const href = (language ? '../' : './') + localePath(target);
          const link = doc.querySelector('header .languages a[hreflang="' + target + '"]');
          assert.equal(link.getAttribute('href'), href);
          assert.equal(link.hasAttribute('aria-current'), lang === target);
          if (base)
            assert.equal(
              doc.querySelector('link[hreflang="' + target + '"]').href,
              base + page + '/' + localePath(target),
            );
        }
        if (base) {
          assert.equal(doc.querySelector('link[hreflang="x-default"]').href, base + page + '/en/');
          assert.equal(doc.querySelectorAll('link[rel=alternate]').length, 6);
          assert.equal(doc.querySelector('meta[name=robots]').content, 'max-image-preview:large');
          assert.equal(doc.querySelector('meta[property="og:locale"]').content, locales[lang]);
          assert.deepEqual(
            [...doc.querySelectorAll('meta[property="og:locale:alternate"]')]
              .map((node) => node.content)
              .sort(),
            Object.values(locales)
              .filter((value) => value !== locales[lang])
              .sort(),
          );
        }
        for (const link of doc.querySelectorAll('a[href^="#"]'))
          assert.ok(doc.getElementById(link.getAttribute('href').slice(1)), link.textContent);
        if (language) {
          assert.ok(
            doc.querySelector('a[href="../../' + (page === 'about' ? 'guide' : 'about') + '/' + lang + '/"]'),
          );
          assert.ok(doc.querySelector(page === 'about' ? '#mcp-terms' : '#cloud-mcp'));
          assert.ok(doc.querySelector('a[href="../../privacy.html#privacy-' + lang + '"]'));
          for (const link of doc.querySelectorAll('a[href*="?demo=1"]'))
            assert.ok(link.getAttribute('href').endsWith('lang=' + lang));
          for (const img of doc.querySelectorAll('main img')) {
            // 言語共通の動画の表紙は上で別に確認する。
            if (page === 'guide' && img.closest('#quick-videos .example-play')) continue;
            const src = new URL(img.getAttribute('src'), 'https://example.org/' + directory).pathname;
            assert.ok(src.includes('/' + lang + '/'), src);
            const bytes = readFileSync('web-dist' + src);
            assert.ok(img.alt);
            assert.equal(Number(img.width), bytes.readUInt32BE(16));
            assert.equal(Number(img.height), bytes.readUInt32BE(20));
          }
        } else if (directory === 'about/') {
          const gallery = doc.querySelector('#features img[src="./gallery.png"]');
          const bytes = readFileSync('web-dist/about/gallery.png');
          assert.ok(gallery?.alt);
          assert.equal(Number(gallery.width), bytes.readUInt32BE(16));
          assert.equal(Number(gallery.height), bytes.readUInt32BE(20));
          assert.ok(doc.querySelector('.hero a[href="../guide/#chrome"]'));
          assert.ok(doc.querySelector('#developers'));
          assert.ok(doc.querySelector('#support a[href="https://github.com/sponsors/TrueFav"]'));
          assert.ok(doc.querySelector('footer a[href="#support"]'));
          assert.ok(doc.querySelector('header a[href="../guide/"]'));
          // Googleのアプリ情報からも参照するため、公開済みのリンクと移動先を維持する。
          assert.ok(doc.querySelector('#truefav-mcp a[href="#mcp-terms"]'));
          assert.ok(doc.querySelector('#truefav-mcp a[href="../privacy.html#privacy"]'));
        } else {
          assert.ok(doc.querySelector('a[href="../about/"]'));
          for (const name of ['save', 'search', 'sync']) {
            const img = doc.querySelector('img[src="./' + name + '.png"]');
            const data = readFileSync('web-dist/guide/' + name + '.png');
            assert.ok(img?.alt);
            assert.equal(Number(img.getAttribute('width')), data.readUInt32BE(16));
            assert.equal(Number(img.getAttribute('height')), data.readUInt32BE(20));
          }
        }
      }
    }

    if (file === 'handoff.html') {
      assert.equal(policy('meta[name=robots]'), 'noindex');
      assert.equal(
        doc.querySelector('link[rel=canonical],link[hreflang],meta[property^="og:"],meta[name^="twitter:"]'),
        null,
      );
      assert.equal(doc.querySelector('link[rel=manifest]'), null);
      return doc.querySelector('script[type=module][src]')?.getAttribute('src');
    }

    // Web 用 ID を指定したビルドでは、配信用 HTML への入れ忘れや取り違えも検出する。
    if (file === 'index.html') {
      const client = policy('meta[name="truefav-google-client"]');
      const expected = process.env.TRUEFAV_WEB_GOOGLE_CLIENT_ID?.trim();
      if (expected) assert.ok(client === expected, '指定した Google Web 用 ID と配信ファイルが一致しません');
      if (client) assert.match(client, /^[-\w]+\.apps\.googleusercontent\.com$/);
      return client;
    }

    // キャッシュに入る方針ページにも、配布用と同じ原文と素材の案内が必要。
    if (file === 'privacy.html') {
      assert.equal(doc.querySelectorAll('.policy').length, 5);
      for (const lang of pageLocales) {
        const id = lang === 'ja' ? 'privacy' : 'privacy-' + lang;
        const section = doc.getElementById(id);
        assert.equal(section.lang, lang);
        assert.match(section.textContent, /TrueFav MCP/);
        assert.equal(section.querySelectorAll('nav a').length, 5);
        assert.equal(section.querySelector('nav [aria-current]').getAttribute('href'), '#' + id);
        for (const link of section.querySelectorAll('a[href^="#"]'))
          assert.ok(doc.getElementById(link.getAttribute('href').slice(1)));
      }
      const license = readFileSync('LICENSE.txt', 'utf8').replaceAll('\r\n', '\n');
      const assets = readFileSync('ASSETS.md', 'utf8');
      assert.equal(read('LICENSE.txt').replaceAll('\r\n', '\n'), license);
      assert.equal(read('ASSETS.md'), assets);
      assert.equal(doc.querySelector('#mit').textContent, license.split('\n----\n')[0].trim());
      assert.ok(doc.querySelector('#continuity a[href="#assets"]'));
      assert.ok(doc.querySelector('#assets a[href="#mit"]'));
      const terms = doc.querySelector('#assets').textContent;
      assert.match(terms, /ロゴ画像自体にもMITライセンスは適用しません/);
      assert.match(terms, /make-demo-video\.py/);
    }
  } finally {
    await win.happyDOM.close();
  }
}

const appRules = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "img-src 'self' https: data: blob:",
  "frame-src https://www.instagram.com https://www.tiktok.com/player/v1/ 'self' https://www.youtube-nocookie.com/embed/ https://misskey.io/embed/notes/ https://mastodon.social https://embed.bsky.app/embed/ https://platform.twitter.com/embed/Tweet.html",
  "connect-src 'self' https:",
  "style-src 'self' 'unsafe-inline'",
  "media-src 'self' blob: https:",
];
const webClient = await checkPageHead('index.html', appRules);
const handoffScript = await checkPageHead('handoff.html', appRules);
for (const lang of pageLocales)
  for (const page of ['about', 'guide', 'migrate', 'videos'])
    await checkPageHead(page + '/' + localePath(lang) + 'index.html', [
      "default-src 'none'",
      "img-src 'self'",
      "style-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      ...(page === 'videos' || page === 'about' || page === 'guide' ? ["media-src 'self'"] : []),
      ...(page === 'guide' || withAnalytics(page) ? ["script-src 'self'"] : []),
      ...(withAnalytics(page) ? ['frame-src ' + metricsOrigin + '/site-metrics.html'] : []),
    ]);
for (const path of [
  ...pageLocales.map((lang) => 'about/android/' + lang + '.vtt'),
  ...['ja', 'en'].flatMap((lang) => ['about/android/' + lang + '.png', 'about/android/' + lang + '.mp4']),
  'about/style.css',
  'about/preview.png',
  'about/gallery.png',
  'languages.css',
  ...pageLocales
    .filter((lang) => lang !== 'ja')
    .flatMap((lang) => [
      'about/' + lang + '/preview.png',
      'about/' + lang + '/gallery.png',
      'guide/' + lang + '/search.png',
    ]),
  'guide/style.css',
  ...guideStories.flatMap(([, name]) => [
    'guide/examples/' + name + '.mp4',
    'guide/examples/' + name + '.png',
  ]),
  'guide/save.png',
  'guide/search.png',
  'guide/sync.png',
])
  assert.deepEqual(readFileSync('web-dist/' + path), readFileSync('web/' + path));
// 検索コードそのものは、公式ビルドでも通信や保存を行わない。
const guideScript = read('guide/search.js');
assert.ok(guideScript.includes('find-help') && guideScript.includes('guide-match'));
assert.doesNotMatch(
  guideScript,
  /\b(fetch|sendBeacon|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/,
);
for (const invalid of [
  'http://site.test/',
  'https://a:b@site.test/',
  'https://site.test/app',
  'https://site.test/?id=1/',
  'https://site.test/../',
  'https://site.test/"bad/',
])
  assert.throws(() => publicBase(invalid));
const aboutSource = readFileSync('web/about/index.html', 'utf8');
assert.equal(withMetadata(aboutSource, publicBase(''), 'about/'), aboutSource);
assert.ok(
  withMetadata(aboutSource, publicBase('https://site.test/sub/'), 'about/').includes(
    'href="https://site.test/sub/about/"',
  ),
);
await checkPageHead('privacy.html', [
  "default-src 'none'",
  'img-src data:',
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
]);

const html = read('index.html');
const script = html.match(/<script [^>]*src="\.\/(assets\/[\w.-]+\.js)"/)?.[1];
assert.ok(script);
assert.equal(handoffScript, './' + script);
const code = read(script);
const scopes = code.match(/https:\/\/www\.googleapis\.com\/auth\/[\w./-]+/g);
assert.deepEqual([...new Set(scopes)], ['https://www.googleapis.com/auth/drive.file'], 'Google の認証範囲');

const worker = read('sw.js');
new Script(worker);
assert.ok(worker.includes(script));
assert.ok(!worker.includes('about/'));
assert.ok(!worker.includes('guide/'));
assert.ok(!worker.includes('handoff.html'));
for (const file of ['sitemap.xml', 'robots.txt', 'preview.png', verificationFile, ...analyticsFiles])
  assert.ok(!worker.includes(file), file);
for (const asset of ['assets/pdf-reader.js', 'assets/pdf-worker.js']) {
  assert.ok(worker.includes(asset));
  assert.equal(read(asset), readFileSync('dist/' + asset, 'utf8'));
}
assert.ok(!worker.includes('__REVISION__'));
const manifest = JSON.parse(read('manifest.webmanifest'));
// OS から共有された URL と本文は、アプリ内の受け口へ POST で渡す。
assert.equal(manifest.scope, './');
assert.equal(manifest.id, './');
assert.equal(manifest.start_url, './index.html');
assert.deepEqual(manifest.share_target, {
  action: './share-target',
  method: 'POST',
  enctype: 'application/x-www-form-urlencoded',
  params: { title: 'title', text: 'text', url: 'url' },
});

for (const { src, sizes } of manifest.icons) {
  const data = readFileSync('web-dist/' + src);
  assert.equal(sizes, data.readUInt32BE(16) + 'x' + data.readUInt32BE(20));
}
for (const file of [
  'manifest.json',
  'background.js',
  'content.js',
  'side-panel.html',
  'side-panel.js',
  'side-panel.css',
  'page-panel.html',
  'page-panel.js',
  'page-rail.js',
  'quick-search.html',
  'quick-search.js',
  'quick-search.css',
  'truefav.config.json',
]) {
  assert.ok(!existsSync('web-dist/' + file));
}

const db = new IDBFactory();

async function until(check) {
  for (let i = 0; i < 90; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw Error('Timed out waiting for ' + check);
}

async function open(fragment, inspect, language = 'ja') {
  const win = new Window({
    url: 'https://fixture.example/test/index.html' + fragment,
    settings: {
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      disableComputedStyleRendering: true,
    },
  });
  try {
    const doc = win.document;
    doc.body.innerHTML = '<div id="app"></div>';
    // 認証先には通信せず、配信ファイルと同じ設定で接続ボタンを確認する。
    const client = doc.createElement('meta');
    client.name = 'truefav-google-client';
    client.content = webClient;
    doc.head.append(client);

    for (const [key, value] of Object.entries({
      indexedDB: db,
      IDBKeyRange,
      BroadcastChannel: undefined,
      crypto: globalThis.crypto,
      CompressionStream,
      DecompressionStream,
      TextEncoder,
      TextDecoder,
      TextDecoderStream,
      Blob,
      structuredClone,
      fetch: async () => {
        throw Error('offline');
      },
    }))
      Object.defineProperty(win, key, { value, configurable: true });
    Object.defineProperty(win.navigator, 'locks', {
      value: {
        // 1画面だけの試験。取得成功時は実際のWeb Locksと同じくロックを渡す。
        async request(name, optionsOrCallback, callback) {
          return (callback ?? optionsOrCallback)({
            name,
            mode: optionsOrCallback.mode || 'exclusive',
          });
        },
      },
    });
    if (language) win.localStorage.setItem('truefav-language', language);
    win.eval(code);
    await until(() => doc.querySelector('.post-card,.empty-state'));
    await inspect(doc, win);
  } finally {
    await win.happyDOM.close();
  }
}

const target = 'https://example.org/read?one=a%20b&two=2#title';
const share = '#' + new URLSearchParams({ share: target, title: '読む本', text: '読書リスト' });
await open(share, async (doc, win) => {
  assert.equal(win.location.hash, '');
  for (const container of ['.empty-state', '.sidebar-bottom']) {
    const link = doc.querySelector(container + ' .guide-link');
    assert.equal(link.getAttribute('href'), './guide/');
    assert.equal(link.hreflang, 'ja');
    assert.ok(link.relList.contains('noopener'));
  }
  assert.equal(doc.querySelectorAll('.post-card').length, 0);
  const form = doc.querySelector('#bookmark-form');
  assert.equal(form.querySelector('input[type=url]').value, target);
  assert.equal(form.querySelector('[name=text]').value, '読書リスト');
  doc.querySelector('dialog').close();
});
await open(share, async (doc, win) => {
  assert.equal(doc.querySelectorAll('.post-card').length, 0);
  const form = doc.querySelector('#bookmark-form');
  form.querySelector('textarea[name=memo]').value = 'テスト用メモ';
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => doc.querySelector('.post-card'));
  assert.ok(doc.querySelector('.post-card').textContent.includes('読む本'));
});
await open('', async (doc, win) => {
  assert.equal(doc.querySelectorAll('.post-card').length, 1);
  const input = doc.querySelector('[type=search]');
  input.value = 'unfindable';
  input.dispatchEvent(new win.Event('input'));
  await until(() => doc.querySelector('.search-empty'));
  input.value = 'テスト用メモ';
  input.dispatchEvent(new win.Event('input'));
  await until(() => doc.querySelector('.post-card'));
  doc.querySelector('.heading-actions button[aria-label="スマホから保存"]').click();
  await until(() => doc.querySelector('#settings-tab-social'));
  assert.equal(doc.querySelector('#settings-tab-social').getAttribute('aria-selected'), 'true');
  assert.deepEqual(
    [...doc.querySelectorAll('.settings-tabs [role=tab]')].map((tab) => tab.textContent.trim()),
    ['基本設定', '詳細設定', 'スマホから保存', '保存先と同期', 'AI連携', 'バックアップとデータ管理'],
  );
  assert.equal(doc.querySelector('.social-site'), null);
  assert.equal(
    doc.querySelector('.sharing-guide input').value,
    'https://fixture.example/test/index.html#share=&text=',
  );
  doc.querySelector('#settings-tab-general').click();
  assert.ok(doc.querySelector('#truefav-language'));
  assert.equal(doc.querySelector('#phixiv-covers, .side-panel-preferences, .domain-backfill'), null);
  assert.doesNotMatch(doc.querySelector('#settings-panel').textContent, /保存元サイトを自動で記録/);
  doc.querySelector('#settings-tab-advanced').click();
  assert.equal(!!doc.querySelector('#phixiv-covers'), phixivAvailable);
  assert.match(doc.querySelector('#settings-panel').textContent, /保存元サイトを自動で記録/);
  assert.equal(doc.querySelector('#truefav-language, .side-panel-preferences'), null);
  doc.querySelector('#settings-tab-storage').click();
  // 一覧の描画直後は、接続先を確認中のため全ボタンが一時的に無効なことがある。
  await until(() =>
    doc.querySelector('.connection-status')?.textContent.includes('現在はこの端末だけに保存'),
  );
  doc.querySelector('#provider-tab-googledrive').click();
  assert.equal(doc.querySelector('#provider-panel button[type=submit]').disabled, !webClient);
  assert.doesNotMatch(
    doc.querySelector('#provider-panel').textContent,
    /認証期限|リダイレクト|クライアントID|https?:/,
  );
  if (webClient) assert.match(doc.querySelector('#provider-panel').textContent, /TrueFavが作成したファイル/);
  else
    assert.match(doc.querySelector('#provider-panel').textContent, /この版ではGoogle Driveに接続できません/);
  doc.querySelector('#provider-tab-dropbox').click();
  const dropbox = doc.querySelector('#provider-panel');
  assert.doesNotMatch(dropbox.textContent, /登録|準備が必要|アプリキー|リダイレクト|https?:/);
  if (dropbox.querySelector('button[type=submit]').disabled)
    assert.match(dropbox.textContent, /この版ではDropboxに接続できません/);
});
await open('?demo=1', async (doc) => {
  assert.equal(doc.querySelectorAll('.post-card').length, 24);
  assert.equal(doc.querySelector('.guide-link'), null);
  doc.querySelector('.settings-button').click();
  doc.querySelector('#settings-tab-advanced').click();
  assert.equal(doc.querySelector('#phixiv-covers, .side-panel-preferences'), null);
  assert.match(doc.querySelector('#settings-panel').textContent, /保存元サイトを自動で記録/);
  doc.querySelector('#settings-tab-ai').click();
  assert.match(doc.querySelector('#settings-panel').textContent, /自分のライブラリでAI連携/);
  assert.equal(doc.querySelector('.ai-setup, .mcp-remote, .mcp-export, .mcp-inbox'), null);
});
await open(
  '',
  async (doc, win) => {
    assert.equal(doc.documentElement.lang, 'en');
    assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
    doc.querySelector('.settings-button').click();
    await until(() => doc.querySelector('#truefav-language'));
    assert.equal(doc.querySelector('#truefav-language').value, 'en');
    assert.equal(doc.querySelector('#settings-tab-general').textContent.trim(), 'General');
    assert.equal(doc.querySelector('#settings-tab-advanced').textContent.trim(), 'Advanced');
    assert.equal(doc.querySelector('#settings-tab-social').textContent.trim(), 'Save from phone');
    assert.equal(doc.querySelector('#settings-tab-ai').textContent.trim(), 'AI integration');
    assert.equal(doc.querySelector('#settings-tab-data').textContent.trim(), 'Backups & data');
    assert.equal(
      doc.querySelector('.policy-links a[href="./about/#support"]').textContent.trim(),
      'Support development (Japanese)',
    );
    doc.querySelector('dialog[open]').close();
    const remove = doc.querySelector('.post-card [aria-label="Move bookmark to trash"]');
    remove.click();
    await until(() => doc.querySelector('dialog[open] .button.danger'));
    doc.querySelector('dialog[open] .button.danger').click();
    await until(() => !doc.querySelector('.post-card'));
    doc.querySelector('.trash-nav').click();
    await until(() => doc.querySelector('.trash-row'));
    assert.match(doc.querySelector('.trash-row').textContent, /読む本/);
    win.confirm = () => false;
    doc.querySelector('.trash-controls button:last-child').click();
    assert.ok(doc.querySelector('.trash-row'));
    doc.querySelector('.trash-controls button').click();
    await until(() => doc.querySelector('.post-card') && !doc.querySelector('.trash-row'));
    assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
  },
  'en',
);
await open('', async (doc) => {
  assert.equal(doc.documentElement.lang, 'ja');
  assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
  assert.match(doc.querySelector('.trash-nav').textContent, /ゴミ箱/);
});
await open('?demo=1&lang=en', async (doc) => {
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(doc.querySelectorAll('.post-card').length, 24);
});
for (const [language, trash, advancedTab, aiTab, dataTab] of [
  ['ko', '휴지통', '고급 설정', 'AI 연동', '백업 및 데이터 관리'],
  ['zh-CN', '回收站', '高级设置', 'AI 连接', '备份与数据管理'],
  ['zh-TW', '資源回收筒', '進階設定', 'AI 連線', '備份與資料管理'],
]) {
  await open(
    '',
    async (doc) => {
      assert.equal(doc.documentElement.lang, language);
      assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
      assert.ok(doc.querySelector('.trash-nav').textContent.includes(trash));
      doc.querySelector('.settings-button').click();
      await until(() => doc.querySelector('#settings-tab-data'));
      assert.equal(doc.querySelector('#truefav-language').options.length, 5);
      assert.equal(doc.querySelector('#truefav-language').value, language);
      assert.equal(doc.querySelector('#settings-tab-advanced').textContent.trim(), advancedTab);
      assert.equal(doc.querySelector('#settings-tab-ai').textContent.trim(), aiTab);
      assert.equal(doc.querySelector('#settings-tab-data').textContent.trim(), dataTab);
      const support = doc.querySelector('.policy-links a[href="./about/#support"]').textContent;
      assert.doesNotMatch(support, /Support development|開発を支援/);
    },
    language,
  );
}
await open('', async (doc, win) => {
  doc.querySelector('.settings-button').click();
  await until(() => doc.querySelector('#settings-tab-data'));
  doc.querySelector('#settings-tab-data').click();
  await until(() => doc.querySelector('#automatic-backups'));
  assert.equal(doc.querySelector('#automatic-backups').checked, false);
  doc.querySelector('#automatic-backups').click();
  await until(() => doc.querySelector('.recovery-point,.recovery-error'));
  assert.ok(!doc.querySelector('.recovery-error'), doc.querySelector('.recovery-panel').textContent);
  assert.equal(doc.querySelectorAll('.recovery-point').length, 1);
  win.confirm = () => true;
  doc.querySelector('.recovery-panel .danger-quiet').click();
  await until(
    () => !doc.querySelector('.recovery-point') && !doc.querySelector('#automatic-backups').checked,
  );
});
// チャンネル単独で登録し、再読み込み後の表示名の変更とリンクの解除を確認する。
const video = 'https://youtu.be/sample00001';
const channel = 'https://www.youtube.com/@sample';
await open('#' + new URLSearchParams({ share: video, title: '動画の確認' }), async (doc, win) => {
  const form = doc.querySelector('#bookmark-form');
  const field = form.querySelector('[name=youtubeChannel]');
  const check = form.querySelector('.tf-channel-confirm input');
  const url = form.querySelector('input[type=url]');
  assert.equal(field.disabled, false);
  field.value = channel + '?si=private';
  field.dispatchEvent(new win.Event('input'));
  check.click();
  url.value = 'https://example.net/';
  url.dispatchEvent(new win.Event('input'));
  assert.equal(field.disabled, true);
  url.value = video;
  url.dispatchEvent(new win.Event('input'));
  assert.equal(field.value, '');
  assert.equal(check.checked, false);
  field.value = channel + '?si=private';
  field.dispatchEvent(new win.Event('input'));
  assert.equal(check.required, true);
  check.click();
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => doc.querySelector('.author-profile')?.href === channel);
  assert.equal(doc.querySelector('.author-profile').textContent, '@sample');
});
await open('', async (doc, win) => {
  const card = () => doc.querySelector('a.original-link[href="' + video + '"]')?.closest('.post-card');
  const edit = () => card().querySelector('[aria-label="ブックマークを編集"]').click();
  const submit = () =>
    doc
      .querySelector('#bookmark-form')
      .dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(card().querySelector('.author-profile').href, channel);
  edit();
  assert.equal(doc.querySelector('[name=youtubeChannel]').value, channel);
  doc.querySelector('[name=author]').value = '木の棚';
  submit();
  await until(() => card()?.querySelector('.author-profile')?.textContent === '木の棚');
  edit();
  const field = doc.querySelector('[name=youtubeChannel]');
  field.value = '';
  field.dispatchEvent(new win.Event('input'));
  submit();
  await until(() => card()?.querySelector('strong.author-name')?.textContent === '木の棚');
  assert.equal(card().querySelector('.author-profile'), null);
});
console.log(
  'Web build OK: referrer, CSP, Drive scopes, worker, icons, share, cancel, save, reopen, search, settings, demo, five languages, trash, restore, automatic backups and YouTube channel edits',
);
