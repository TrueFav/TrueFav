// 公開先や実データを開かず、全言語の活用例を検査する。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { styleIds, stylesPath, styleTitle } from '../src/lib/usage-styles.ts';
import { localePath, officialSite, pageLocales } from './web-metadata.mjs';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const output = resolve('test-results/styles');
const analytics = existsSync(resolve(root, 'site-analytics.js'));
const base = analytics ? 'https://example.invalid/' : 'https://example.invalid/sub/';
const url = (lang, id) => base + stylesPath(lang, id).slice(1);
const anchor = (id) => 'use-cases-' + id;
const choice = (id) => '.style-choices a[href="#' + anchor(id) + '"]';
const viewport = (width) => ({ width, height: 900 });
const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME || undefined });

// 再生を押す前の先読みや、意図しない外部アクセスは失敗とする。
async function serve(route, requested, allowed, errors) {
  const target = route.request().url();
  const file = target.slice(base.length);
  if (
    !target.startsWith(base) ||
    !/^(?:[\w-]+\/)*[\w.-]*$/.test(file) ||
    file.includes('..') ||
    file.startsWith('site-metrics.')
  ) {
    errors.push('Unexpected request: ' + target);
    return route.abort();
  }
  const path = resolve(root, file.endsWith('/') ? file + 'index.html' : file);
  try {
    if (!file.endsWith('.mp4')) return await route.fulfill({ path });
    requested.add(target);
    if (!allowed.has(target)) errors.push('Unrequested video: ' + file);
    const bytes = await readFile(path);
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? '');
    if (!range) return await route.fulfill({ path });
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
    return await route.fulfill({
      status: 206,
      headers: {
        'content-type': 'video/mp4',
        'accept-ranges': 'bytes',
        'content-range': 'bytes ' + start + '-' + end + '/' + bytes.length,
      },
      body: bytes.subarray(start, end + 1),
    });
  } catch (error) {
    errors.push(error.message);
    return route.abort();
  }
}

async function fits(page, lang, id, width) {
  await page.setViewportSize(viewport(width));
  const overflows = await page.evaluate(async () => {
    await document.fonts.ready;
    return [
      ...document.querySelectorAll(
        'html, header, nav, main, aside, article, figure, .actions, .text, .screen',
      ),
    ]
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
      .map((el) => el.id || el.className || el.tagName);
  });
  assert.deepEqual(overflows, [], [lang, id, width].join(' '));
}

async function selected(page, id) {
  await page.locator(choice(id) + '[aria-current="location"]').waitFor();
  assert.equal(await page.locator('.style-choices [aria-current]').count(), 1);
  assert.deepEqual(
    await page.locator('#quick-videos > article:visible').evaluateAll((nodes) => nodes.map((n) => n.id)),
    [anchor(id)],
  );
}

async function check(page, lang) {
  const errors = [];
  const requested = new Set();
  const allowed = new Set();
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(7000);
  await page.route('**/*', (route) => serve(route, requested, allowed, errors));
  const guide = 'guide/' + localePath(lang);
  const html = await readFile(resolve(root, guide, 'index.html'), 'utf8');
  const anchors = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  function guideTarget(href) {
    const [path, anchor] = href.split('#');
    assert.equal(path, base + guide);
    assert.ok(anchors.has(anchor), 'Missing guide target ' + href);
  }

  assert.equal(url(lang), base + guide + '#use-cases');
  await page.goto(url(lang));
  await selected(page, styleIds[0]);
  if (analytics) {
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), officialSite + guide);
  }
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  assert.equal(await page.locator('#use-cases nav.style-choices a').count(), 7);
  assert.equal(await page.locator('#quick-videos > article').count(), 7);
  assert.equal(await page.locator('video').count(), 0);
  guideTarget(await page.locator('#use-cases a[href="#sync"]').evaluate((a) => a.href));
  for (const width of [1366, 390]) {
    await fits(page, lang, 'start', width);
    await page.screenshot({
      path: resolve(output, lang + '-start-' + width + '.png'),
      animations: 'disabled',
    });
  }
  // 初期ロードの他に、全章を切り替えても動画本体を先読みしないことを確認する。
  const clips = new Map();
  for (const id of styleIds) {
    const link = page.locator(choice(id));
    assert.equal((await link.textContent()).trim(), styleTitle(id, lang));
    assert.equal(await link.evaluate((a) => a.href), url(lang, id));
    await link.press('Enter');
    await selected(page, id);
    assert.equal(page.url(), url(lang, id));
    const story = page.locator('article#' + anchor(id));
    assert.equal(await story.locator('.text ol > li').count(), 3);
    const demo = new URL(await story.locator('.cta').evaluate((a) => a.href));
    assert.equal(demo.origin + demo.pathname, base + 'index.html');
    assert.deepEqual(Object.fromEntries(demo.searchParams), { demo: '1', style: id, lang });
    guideTarget(await story.locator('.learn').evaluate((a) => a.href));
    const movie = await story.locator('.example-play').evaluate((a) => a.href);
    assert.ok(movie.startsWith(base + 'guide/examples/') && movie.endsWith('.mp4'));
    assert.ok((await stat(resolve(root, movie.slice(base.length)))).size > 0);
    clips.set(id, movie);
    const poster = story.locator('.example-play img');
    await poster.scrollIntoViewIfNeeded();
    await poster.evaluate((img) => img.decode());
    for (const width of [320, 390, 768, 1366]) {
      await fits(page, lang, id, width);
      if (lang === 'ja' && [390, 1366].includes(width)) {
        await page.locator('.style-choices').evaluate((menu) => menu.scrollIntoView());
        await page.screenshot({
          path: resolve(output, lang + '-' + id + '-' + width + '.png'),
          animations: 'disabled',
        });
      }
    }
  }
  assert.equal(new Set(clips.values()).size, 7);
  assert.equal(requested.size, 0);
  await page.goBack();
  await selected(page, styleIds.at(-2));
  await page.goForward();
  await selected(page, styleIds.at(-1));

  // 一部のテスト用ChromiumにH.264デコーダーがない。非対応なら再生・停止の呼び出しまでを検査。
  const native = await page.evaluate(() => {
    if (document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"')) return true;
    HTMLVideoElement.prototype.canPlayType = () => 'probably';
    HTMLVideoElement.prototype.play = async function () {
      this.dataset.playing = 'true';
      this.dispatchEvent(new Event('play'));
    };
    HTMLVideoElement.prototype.pause = function () {
      this.dataset.playing = 'false';
    };
    return false;
  });
  await page.locator(choice(styleIds[0])).click();
  for (const [index, id] of styleIds.entries()) {
    await selected(page, id);
    const story = page.locator('article#' + anchor(id));
    allowed.add(clips.get(id));
    const play = story.locator('.example-play');
    if (index === 0) await play.press('Enter');
    else await play.click();
    const player = story.locator('video[controls][playsinline]');
    assert.equal(await player.getAttribute('src'), clips.get(id));
    await page.waitForFunction(
      ({ id, native }) => {
        const video = document.getElementById(id).querySelector('video');
        return video && (native ? !video.paused && video.currentTime > 0 : video.dataset.playing === 'true');
      },
      { id: anchor(id), native },
    );
    await story.locator('.next').click();
    await selected(page, styleIds[(index + 1) % styleIds.length]);
    assert.ok(
      await player.evaluate(
        (video, useNative) => (useNative ? video.paused : video.dataset.playing === 'false'),
        native,
      ),
    );
  }
  if (native) assert.deepEqual(requested, allowed);

  await page.goto(url(lang, 'travel'));
  await page.reload();
  await selected(page, 'travel');
  const other = lang === 'en' ? 'ja' : 'en';
  await page.locator('.languages summary').click();
  for (const target of pageLocales) {
    const link = page.locator('.languages a[hreflang="' + target + '"]');
    assert.equal(await link.evaluate((a) => a.href), url(target, 'travel'));
  }
  await page.locator('.languages a[hreflang="' + other + '"]').click();
  await page.waitForURL(url(other, 'travel'));
  await selected(page, 'travel');
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    lang,
    '7 styles, guide/demo URLs, phone/PC, lazy videos, language and deep links',
    native ? 'H.264 playback' : 'play and pause events only',
  );
}

try {
  await mkdir(output, { recursive: true });
  for (const lang of pageLocales) {
    const page = await browser.newPage({
      locale: lang,
      viewport: viewport(1366),
      offline: true,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    });
    try {
      await check(page, lang);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
