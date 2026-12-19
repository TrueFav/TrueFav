import { readFile, writeFile } from 'node:fs/promises';
import { languageLinks, pageLocales } from './web-metadata.mjs';

// 原文を更新した時に見出し・箇条書きや共有上限、リンクなどの訳し忘れを検出する。
function policyOutline(markdown) {
  return markdown
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const normalized = line
        .replace(/(\d+)\s*[万萬만]/g, (_, n) => String(Number(n) * 10000))
        .replace(/(\d),(?=\d{3})/g, '$1');
      // 英語では単数を冠詞で示す場合や、同じ年月を日付ごとに書く場合がある。
      const quantities = (normalized.match(/\d+(?:\.\d+)*|MiB|KiB/g) ?? []).filter((n) => n !== '1');
      return JSON.stringify([
        line.match(/^(?:#+|\d+\.|-) /)?.[0] ?? Boolean(line),
        line.match(/\*\*/g)?.length,
        line.match(/`[^`]+`|\]\([^)]+\)/g)?.sort(),
        [...new Set(quantities)].sort(),
      ]);
    });
}

const policyId = (lang) => (lang === 'ja' ? 'privacy' : 'privacy-' + lang);
const labels = {
  ja: ['言語', 'このページの目次', 'プライバシー', '保守・移行', 'ライセンス', '先頭に戻る'],
  en: ['Language', 'Contents', 'Privacy', 'Migration (JA)', 'Licenses (JA)', 'Back to top'],
  ko: ['언어', '목차', '개인정보', '이전 (일본어)', '라이선스 (일본어)', '맨 위로'],
  'zh-CN': ['语言', '目录', '隐私政策', '迁移（日语）', '许可（日语）', '返回顶部'],
  'zh-TW': ['語言', '目錄', '隱私權政策', '移轉（日文）', '授權（日文）', '回到頁首'],
};

function policyNav(lang) {
  const [, contents, privacy, migration, license] = labels[lang];
  return `<nav lang="${lang}" aria-label="${contents}"><b>TrueFav<span>.</span></b>
<a href="#${policyId(lang)}">${privacy}</a><a href="#continuity" hreflang="ja">${migration}</a><a href="#license" hreflang="ja">${license}</a></nav>`;
}

function policySection(lang, source) {
  const links = languageLinks(lang, (target) => '#' + policyId(target));
  return `<section class="policy" id="${policyId(lang)}" lang="${lang}">
<nav aria-label="${labels[lang][0]}">${links}</nav>
${render(source)}
<a href="#${policyId(lang)}">${labels[lang][5]} ↑</a></section>`;
}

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
  const original = policyOutline(privacy);
  const translations = await Promise.all(
    pageLocales
      .filter((lang) => lang !== 'ja')
      .map(async (lang) => {
        const filename = 'docs/privacy.' + lang + '.md';
        const source = await readFile(filename, 'utf8');
        const translated = policyOutline(source);
        const mismatch = original.findIndex((line, i) => line !== translated[i]);
        if (mismatch !== -1 || translated.length !== original.length)
          throw Error(
            filename +
              ' と原文を照合してください。行 ' +
              (mismatch === -1 ? original.length + 1 : mismatch + 1),
          );
        return policySection(lang, source);
      }),
  );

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
<title>TrueFav | Privacy Policy・プライバシーポリシー・保守方針・ライセンス</title>
<style>
${styles}
${pageLocales
  .filter((lang) => lang !== 'ja')
  .map((lang) => `body:has(#${policyId(lang)}:target) header nav[lang="${lang}"] {display:flex}`)
  .join('\n')}
</style></head>
<body><header>${pageLocales.map(policyNav).join('\n')}</header>
<main>
${translations.join('\n')}
${policySection('ja', privacy)}
<section id="continuity">${render(continuity)}</section>
<section id="license"><h1>ライセンス</h1>
<div id="assets">${render(assets)}</div>
<h2>MITライセンスの原文</h2><pre id="mit" lang="en">${escape(mit.trimEnd())}</pre>
<h2>同梱ソフトウェアのライセンス</h2><pre lang="en">${escape(notices)}</pre></section>
<footer>TrueFav ${escape(version)}　<a href="#privacy">先頭に戻る</a></footer>
</main></body></html>`,
  );
}
