import { readFile, writeFile } from 'node:fs/promises';

// 保守方針とプライバシーポリシーで使う書式だけを変換する。
// 配信が止まってもこのページだけで読めるよう、外部のスクリプトやフォントに依存しない。
const escape = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function inline(line) {
  return escape(line)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
      const hash = new Map([
        ['privacy.md', '#privacy'],
        ['continuity.md', '#continuity'],
        ['../LICENSE.txt', '#license'],
        ['LICENSE.txt', '#mit'],
        ['../ASSETS.md', '#assets'],
      ]).get(url);

      // オフラインのページに入っていない資料は、見出しの文字だけを残す。
      return hash || url.startsWith('https://') ? '<a href="' + (hash ?? url) + '">' + label + '</a>' : label;
    })
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function render(text) {
  return text
    .trim()
    .replaceAll('\r\n', '\n')
    .split(/\n{2,}/)
    .map((block) => {
      const heading = block.match(/^(#{1,3}) (.+)$/);
      if (heading) {
        const tag = 'h' + heading[1].length;
        return '<' + tag + '>' + inline(heading[2]) + '</' + tag + '>';
      }

      const code = block.match(/^```\w*\n([\s\S]*)\n```$/);
      if (code) return '<pre><code>' + escape(code[1]) + '</code></pre>';

      if (/^(-|\d+\.) /.test(block)) {
        const tag = block.startsWith('-') ? 'ul' : 'ol';
        const items = block
          .split('\n')
          .map((line) => '<li>' + inline(line.replace(/^(-|\d+\.) /, '')) + '</li>');
        return '<' + tag + '>' + items.join('') + '</' + tag + '>';
      }

      return '<p>' + inline(block) + '</p>';
    })
    .join('\n');
}

export async function buildPolicies(version) {
  const [privacy, continuity, license, assets, notices, styles] = await Promise.all(
    [
      'docs/privacy.md',
      'docs/continuity.md',
      'LICENSE.txt',
      'ASSETS.md',
      'dist/THIRD_PARTY_LICENSES.txt',
      'scripts/policies.css',
    ].map((file) => readFile(file, 'utf8')),
  );

  for (const source of [privacy, continuity, license, assets]) {
    if (!source.includes('TrueFav ' + version)) throw new Error('Review policy documents for ' + version);
  }

  // 適用範囲は素材一覧で説明し、MITの原文は改行や引用符を変えずに表示する。
  const [mit, scope] = license.split(/\r?\n----\r?\n/);
  if (!scope || !mit.startsWith('MIT License') || !mit.includes('Copyright (c)'))
    throw new Error('LICENSE.txt のMIT原文と適用範囲を確認してください。');

  await writeFile('dist/LICENSE.txt', license);
  await writeFile('dist/ASSETS.md', assets);
  await writeFile(
    'dist/privacy.html',
    `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<link rel="icon" href="data:,">
<title>TrueFav | プライバシーポリシー・保守方針・ライセンス</title>
<style>
${styles}</style></head>
<body><header><nav aria-label="このページの目次"><b>TrueFav<span>.</span></b>
<a href="#privacy">プライバシー</a><a href="#continuity">保守・移行</a><a href="#license">ライセンス</a></nav></header>
<main>
<section id="privacy">${render(privacy)}</section>
<section id="continuity">${render(continuity)}</section>
<section id="license"><h1>ライセンス</h1>
<div id="assets">${render(assets)}</div>
<h2>MITライセンスの原文</h2><pre id="mit" lang="en">${escape(mit.trimEnd())}</pre>
<h2>同梱ソフトウェアのライセンス</h2><pre lang="en">${escape(notices)}</pre></section>
<footer>TrueFav ${escape(version)}　<a href="#privacy">先頭に戻る</a></footer>
</main></body></html>`,
  );
}
