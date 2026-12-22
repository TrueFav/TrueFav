// 公開時と同じ階層で、案内からアプリまでの操作と動画・字幕を検査する。外部への接続は遮断する。
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pageLocales, localePath } from './web-metadata.mjs';

const base = 'https://truefav.invalid/';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const sources = JSON.parse(await readFile('src/integrations/migrations/catalog.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  for (const [index, language] of pageLocales.entries()) {
    const page = await browser.newPage({
      locale: language,
      viewport: { width: 320, height: 740 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(7500);
    const failures = [];
    const videos = [];
    page.on('pageerror', (err) => failures.push(err.message));
    page.on('filechooser', () => failures.push('Unexpected file selection'));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const path = resolve(root, url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : ''));
      if (url.origin !== 'https://truefav.invalid' || !path.startsWith(root + sep)) {
        failures.push('Unexpected origin or path');
        return route.abort();
      }
      if (path.endsWith('.mp4')) videos.push(path);
      try {
        await route.fulfill({ path });
      } catch {
        failures.push(url.pathname);
        await route.abort();
      }
    });
    const suffix = localePath(language);
    const target = index === 0 ? 'keep' : sources[index - 1].id;
    for (const section of ['videos', 'migrate']) {
      await page.goto(base + section + '/' + suffix);
      assert.equal(await page.locator('html').getAttribute('lang'), language);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          section + ' ' + language + ' ' + width,
        );
      }
      if (process.env.OUT && language === 'ja')
        await page.screenshot({ path: resolve(process.env.OUT, section + '.png') });
      await page.setViewportSize({ width: 390, height: 800 });
      if (section === 'videos') {
        assert.equal(videos.length, 0, 'No movie should load before playback');
        const movie = page.locator('#episode-3 > video');
        const decoder = await movie.evaluate((v) =>
          v.canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"'),
        );
        if (decoder) {
          await movie.evaluate(async (v) => {
            v.muted = true;
            await v.play();
          });
          await page.waitForFunction(() => document.querySelector('#episode-3 > video').currentTime > 0.08);
          await movie.evaluate((v) => v.pause());
        }
        const lang = await movie.evaluate((v) => v.lang);
        assert.equal(lang, language === 'ja' ? 'ja' : 'en');
        const track = movie.locator('track[srclang="' + language + '"]');
        await track.evaluate((t) => (t.track.mode = 'showing'));
        await page.waitForFunction(() =>
          [...document.querySelectorAll('#episode-3 > video track')].some(
            (t) => t.track.mode === 'showing' && t.track.cues?.length === 6,
          ),
        );
        await page.locator('#episode-3 summary').click();
        assert.equal(await page.locator('#episode-3 details video').isVisible(), true);
        await page.locator('#episode-3 .cta').click();
        assert.equal(page.url(), base + 'migrate/' + suffix);
        console.log(language, decoder ? 'playback OK' : 'no system H.264 decoder', 'captions OK');
      } else {
        assert.equal(await page.locator('article').count(), sources.length);
        await page.locator('#' + target + ' .cta').click();
        const selector = page.locator('#migration-source');
        await selector.waitFor();
        assert.equal(await selector.inputValue(), target);
        assert.equal(await page.locator('html').getAttribute('lang'), language);
      }
    }
    assert.deepEqual(failures, []);
    await page.close();
    console.log(language, '320/390/1280, migration →', target);
  }
} finally {
  await browser.close();
}
