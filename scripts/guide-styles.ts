import { styleIds, styleTitle, type StyleId } from '../src/lib/usage-styles.ts';
import { editions } from './style-stories.ts';
import type { Language } from '../src/lib/i18n';

// タグやURLに利用者の保存内容を渡さない。例は共通デモの明示的な入口から開く。
const resources: Record<StyleId, [string, string, string]> = {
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
const icon = (path: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const phone = icon('M7 3h10v18H7zM11 18h2');
const desktop = icon('M3 4h18v13H3zM12 17v4m-4 0h8');
const escape = (str: string) =>
  str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const arrow = '<span aria-hidden="true"> →</span>';

function chapter(id: StyleId, lang: Language, prefix: string) {
  const [movie, anchor] = resources[id];
  const book = editions[lang];
  const story = book.stories[id];
  const index = styleIds.indexOf(id);
  const next = styleIds[(index + 1) % styleIds.length];
  // 以前のガイド検索や動画目次からのリンクは、該当する活用例で開く。
  const old = ['collection', 'reading', 'travel'].indexOf(id) + 1;
  const legacy = old ? 'guide-use-cases-' + old : '';
  const steps = [story.phone, story.desktop, story.later].map(
    (body, i) =>
      `<li${legacy && i === 0 ? ' id="' + legacy + '"' : ''}>${i === 1 ? desktop : phone}<h3>${book.places[i]}</h3><p${legacy && i === 0 ? ' id="' + legacy + '-p1"' : ''}>${escape(body)}</p></li>`,
  );
  const file = prefix + 'guide/examples/' + movie;
  return `<article id="use-cases-${id}" tabindex="-1" aria-labelledby="title-${id}">
    <div class="text"><div class="label" id="topic-${movie}">${icon(resources[id][2])}${styleTitle(id, lang)}</div>
    <h2 id="title-${id}">${escape(story.title)}</h2>
    <ol>${steps.join('')}</ol>
    <div class="actions"><a class="cta" href="${prefix}index.html?demo=1&amp;style=${id}&amp;lang=${lang}">${book.demo}${arrow}</a>
    <a class="learn" href="#${anchor}">${book.learn}${arrow}</a></div></div>
    <figure><div class="screen">
      <a class="example-play" href="${file}.mp4" aria-labelledby="play-${movie} title-${id}">
      <img src="${file}.png" loading="lazy" alt="" width="270" height="480"/>
      <span aria-hidden="true">▶</span></a>
    </div><figcaption id="play-${movie}">${book.play}</figcaption></figure>
    <a class="next" href="#use-cases-${next}">${book.next} · ${styleTitle(next, lang)}${arrow}</a>
    </article>`;
}

// Web版と各アプリのヘルプ検索に同じ文章とリンク先を組み込む。
export function withGuideStyles(html: string, lang: Language) {
  const marker = '<!-- guide-styles -->';
  if (!html.includes(marker)) throw Error('Missing guide examples slot for ' + lang);
  const book = editions[lang];
  const prefix = lang === 'ja' ? '../' : '../../';
  const menu = styleIds.map(
    (id) => `<a href="#use-cases-${id}">${icon(resources[id][2])}${styleTitle(id, lang)}</a>`,
  );
  return html.replace(
    marker,
    () => `<h2 id="video-heading">${book.select}</h2>
  <p>${escape(book.intro)}</p>
  <nav class="style-choices" aria-labelledby="video-heading">${menu.join('')}</nav>
  <div id="quick-videos">${styleIds.map((id) => chapter(id, lang, prefix)).join('\n')}</div>
  <p class="style-sync">${escape(book.sync)} <a href="#sync">${book.syncLink}${arrow}</a></p>
  <p>${escape(book.note)}</p>`,
  );
}
