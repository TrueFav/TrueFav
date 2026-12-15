import { chromium } from 'playwright';

// The installed desktop Chrome and Playwright Chromium both support loading
// a test extension through CDP in an isolated, temporary browser profile.
export async function launchFixture(profile, extension, viewport) {
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    ...(process.env.TRUEFAV_CHROME
      ? { executablePath: process.env.TRUEFAV_CHROME }
      : { channel: 'chromium' }),
    locale: 'ja-JP',
    viewport,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--lang=ja', '--disable-gpu'],
  });
  try {
    const session = await context.browser().newBrowserCDPSession();
    await session.send('Extensions.loadUnpacked', { path: extension });
    context.setDefaultTimeout(15000);
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}
