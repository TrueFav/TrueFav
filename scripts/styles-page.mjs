import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { styleIds, styleTitle, stylesPath } from '../src/lib/usage-styles.ts';
import { editions } from './style-stories.ts';
import { devices } from './styles-illustration.mjs';
import { localePath, pageLocales, withLanguages, withMetadata } from './web-metadata.mjs';

// タグやURLに利用者の保存内容を渡さない。例は共通デモの明示的な入口から開く。
const resources = {
  journal: [
    'journal',
    'checklist',
    'M6 3h12a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2M9 3v18M12 12l2 2 3-4',
  ],
  collection: ['creative', 'social', 'M12 21 3 12C-3 5 7 0 12 6 17 0 27 5 21 12Z'],
  bookmarks: ['bookmarks', 'quick-search', 'M5 21V5a2 2 0 012-2h10a2 2 0 012 2v16l-7-5Z'],
  knowledge: ['research', 'note-links', 'M2 4q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1ZM12 5v15'],
  reading: ['reading', 'board', 'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 7v5l4 2'],
  travel: [
    'travel',
    'card-detail-open',
    'M12 22S4 14 4 10a8 8 0 1116 0c0 4-8 12-8 12ZM15 10a3 3 0 11-6 0 3 3 0 016 0',
  ],
  ai: ['ai', 'cloud-mcp', 'M10 4Q10 13 2 13q8 0 8 9 0-9 8-9-8 0-8-9ZM19 2v7m-3.5-3.5h7'],
};
export const exampleMovies = styleIds.map((id) => resources[id][0]);
const icon = (path) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const phone = icon('M7 3h10v18H7zM11 18h2');
const desktop = icon('M3 4h18v13H3zM12 17v4m-4 0h8');
const escape = (str) => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const arrow = '<span aria-hidden="true"> →</span>';

function chapter(id, lang, prefix) {
  const [movie, anchor] = resources[id];
  const book = editions[lang];
  const story = book.stories[id];
  const index = styleIds.indexOf(id);
  const next = styleIds[(index + 1) % styleIds.length];
  const steps = [story.phone, story.desktop, story.later].map(
    (body, i) => `<li>${i === 1 ? desktop : phone}<h3>${book.places[i]}</h3><p>${escape(body)}</p></li>`,
  );
  const file = prefix + 'guide/examples/' + movie;
  return `<article id="${id}" tabindex="-1" aria-labelledby="title-${id}">
    <div class="text"><div class="label">${icon(resources[id][2])}${styleTitle(id, lang)}</div>
    <h2 id="title-${id}">${escape(story.title)}</h2>
    <ol>${steps.join('')}</ol>
    <div class="actions"><a class="cta" href="${prefix}index.html?demo=1&amp;style=${id}&amp;lang=${lang}">${book.demo}${arrow}</a>
    <a class="learn" href="${prefix}guide/${localePath(lang)}#${anchor}">${book.learn}${arrow}</a></div></div>
    <figure><div class="screen">
      <a class="example-play" href="${file}.mp4" aria-labelledby="play-${id} title-${id}">
      <img src="${file}.png" loading="lazy" alt="" width="270" height="480"/>
      <span aria-hidden="true">▶</span></a>
    </div><figcaption id="play-${id}">${book.play}</figcaption></figure>
    <a class="next" href="#${next}">${book.next} · ${styleTitle(next, lang)}${arrow}</a>
    </article>`;
}

function page(lang) {
  const book = editions[lang];
  const prefix = lang === 'ja' ? '../' : '../../';
  const guide = prefix + 'guide/' + localePath(lang);
  const menu = styleIds.map((id) => `<a href="#${id}">${icon(resources[id][2])}${styleTitle(id, lang)}</a>`);
  return `<!doctype html>
  <html lang="${lang}"><head>
  <meta charset="utf-8"/>
  <meta name="referrer" content="no-referrer"/>
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <meta name="description" content="${escape(book.intro)}"/>
  <title>${book.title} | ${book.select}</title>
  <link rel="icon" href="${prefix}icons/192.png"/>
  <link rel="stylesheet" href="${prefix}styles/style.css"/>
  <script src="${prefix}styles/stories.js" defer></script>
  </head><body>
  <header><a class="brand" href="${prefix}about/${localePath(lang)}"><img alt="" src="${prefix}icons/192.png" width="33" height="33"/>TrueFav<span>.</span></a>
  <nav><a href="${guide}">${book.guide}</a><a class="language" href="./en/">English</a><a class="open" href="${prefix}index.html?lang=${lang}">${book.open} ↗</a></nav></header>
  <main>
  <section class="intro"><div><p class="label">${book.title}</p>
  <h1>${book.headline[0]}<br><em>${book.headline[1]}</em></h1>
  <p>${escape(book.intro)}</p></div>${devices}</section>
  <aside>${icon('M3 10A9 9 0 0118 6l3 3m0-6v6h-6M21 14A9 9 0 016 18l-3-3m0 6v-6h6')}<p>${escape(book.sync)} <a href="${guide}#sync">${book.syncLink}${arrow}</a></p></aside>
  <nav class="chapters" aria-label="${book.select}">${menu.join('')}</nav>
  <div id="quick-videos">${styleIds.map((id) => chapter(id, lang, prefix)).join('\n')}</div>
  <footer>${escape(book.note)}</footer>
  </main></body></html>`;
}

export async function writeStylePages(out, site) {
  for (const lang of pageLocales) {
    const path = stylesPath(lang).slice(1);
    await mkdir(new URL(path, out), { recursive: true });
    await writeFile(
      new URL(path + 'index.html', out),
      withMetadata(withLanguages(page(lang), lang), site, path),
    );
  }
  await writeFile(new URL('styles/style.css', out), await readFile('web/styles.css'));
  await build({
    entryPoints: ['src/guide/stories.ts'],
    outfile: 'web-dist/styles/stories.js',
    bundle: true,
    minify: true,
    target: 'es2022',
  });
}
