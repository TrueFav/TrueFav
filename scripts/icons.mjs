import { chromium } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.TRUEFAV_CHROME ? { executablePath: process.env.TRUEFAV_CHROME } : {}),
});
try {
  const page = await browser.newPage();
  const svg = await readFile('public/icon.svg', 'utf8');
  await mkdir('public/icons', { recursive: true });
  for (const size of [16, 48, 128]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>body{margin:0}svg{width:100%;height:100%}</style>${svg}`);
    await page.screenshot({ path: `public/icons/${size}.png`, omitBackground: true });
  }
} finally {
  await browser.close();
}
