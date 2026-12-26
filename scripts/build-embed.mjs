import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// 親ページには外部スクリプトを許可しない。専用の子ページには外部への任意のURLを渡さない。
const scripts =
  'https://www.threads.com/embed.js https://embed.reddit.com/widgets.js https://embed.nicovideo.jp/watch/';
const frames = 'https://www.threads.com https://embed.reddit.com https://embed.nicovideo.jp';
export const widgetSandbox =
  "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; script-src 'unsafe-inline' " +
  scripts +
  "; object-src 'none'; base-uri 'none'";
export async function buildEmbed(build, out) {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('../src/integrations/embeds/widget.ts', import.meta.url))],
    bundle: true,
    // URL判定が返すタイトルはこの画面には出さない。アプリの翻訳辞書や拡張APIを持ち込まない。
    plugins: [
      {
        name: 'embed-url-only',
        setup(builder) {
          builder.onLoad({ filter: /[\\/]src[\\/]lib[\\/]i18n\.ts$/ }, () => ({
            loader: 'js',
            contents: 'export const uiText = (_ja, en) => en;',
          }));
        },
      },
    ],
    minify: true,
    target: 'es2020',
    format: 'iife',
    write: false,
    supported: { 'inline-script': false },
  });
  const js = result.outputFiles[0].text;
  const hash = createHash('sha256').update(js).digest('base64');
  const csp =
    "default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; script-src 'sha256-" +
    hash +
    "' " +
    scripts +
    '; frame-src ' +
    frames +
    "; style-src 'unsafe-inline'; img-src data: https:; connect-src " +
    frames;
  await writeFile(
    out,
    '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
      csp +
      '"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>TrueFav</title><style>body{margin:0}main{margin:auto;max-width:640px}iframe,blockquote{display:block;margin:0;max-width:100%}</style>' +
      '</head><body><main></main><script>' +
      js +
      '</script></body></html>',
  );
}
