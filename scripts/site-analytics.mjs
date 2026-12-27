import { copyFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { officialSite } from './web-metadata.mjs';

const files = ['site-analytics.js', 'analytics-choice.css', 'site-metrics.html', 'site-metrics.js'];
export const metricsOrigin = 'https://truefav-site-metrics.truefav.workers.dev';

// Googleへの通信は、許可後に読み込むサンドボックス内だけに限定する。
const metricsPolicy = [
  "default-src 'none'",
  'script-src ' + officialSite + 'site-metrics.js https://www.googletagmanager.com/gtag/js',
  'connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com',
  'img-src https://*.google-analytics.com https://*.googletagmanager.com',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const metricsPage = [
  '<!doctype html>',
  '<html><head>',
  '<meta charset="utf-8">',
  '<meta name="referrer" content="no-referrer">',
  '<meta name="robots" content="noindex">',
  '<meta http-equiv="Content-Security-Policy" content="' + metricsPolicy + '">',
  '<title>TrueFav</title>',
  '<script defer src="' + officialSite + 'site-metrics.js"></script>',
  '</head><body></body></html>',
  '',
].join('\n');

export async function writeSiteAnalytics(out, site, measurementId) {
  const id = measurementId?.trim();
  if (site !== officialSite || !id) {
    // 公式用ビルドと同じ出力先を使い直しても計測用ファイルを残さない。
    for (const name of files) await rm(new URL(name, out), { force: true });
    return false;
  }
  if (!/^G-[A-Z0-9]{6,20}$/.test(id)) throw Error('公式サイトのGA4測定IDを確認してください。');

  for (const entry of ['site-analytics', 'site-metrics']) {
    await build({
      entryPoints: ['src/guide/' + entry + '.ts'],
      outfile: fileURLToPath(new URL(entry + '.js', out)),
      bundle: true,
      minify: true,
      target: 'es2022',
      define: {
        __TRUEFAV_METRICS_ORIGIN__: JSON.stringify(metricsOrigin),
        __TRUEFAV_GA4_ID__: JSON.stringify(id),
      },
    });
  }
  await copyFile('web/analytics-choice.css', new URL('analytics-choice.css', out));
  await writeFile(new URL('site-metrics.html', out), metricsPage);
  return true;
}

// 紹介とガイドから開ける枠を、アプリの保存領域と異なるサイトの専用ページに限定する。
export function withSiteAnalytics(html) {
  const policy = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]+)"/;
  if (!policy.test(html) || !html.includes('</head>'))
    throw Error('紹介・ガイドのヘッダーを確認してください。');
  return html
    .replace(policy, (_, start, rules) => {
      const script = rules.includes("script-src 'self'") ? '' : "; script-src 'self'";
      return start + rules + script + '; frame-src ' + metricsOrigin + '/site-metrics.html"';
    })
    .replace(
      '</head>',
      '  <link rel="stylesheet" href="/analytics-choice.css" />\n    <script defer src="/site-analytics.js"></script>\n  </head>',
    );
}
