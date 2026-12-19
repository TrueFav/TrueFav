import { chromium } from 'playwright';

// The installed desktop Chrome and Playwright Chromium both support loading
// a test extension through CDP in an isolated, temporary browser profile.
export async function launchFixture(profile, extension, viewport, { testDiscard = false } = {}) {
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    ...(process.env.TRUEFAV_CHROME
      ? { executablePath: process.env.TRUEFAV_CHROME }
      : { channel: 'chromium' }),
    locale: 'ja-JP',
    viewport,
    // Chrome for Testing 151 は Playwright の強制設定下で休止タブの置き換え時に終了する。
    // 休止試験だけ、ブラウザ本来の機能設定を使う。
    ignoreDefaultArgs: ['--disable-extensions', ...(testDiscard ? ['--disable-field-trial-config'] : [])],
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
