export const pageLanguages = {
  ja: ['日本語', 'ja_JP', 'TrueFavで夕焼けのメモを検索。湖と山のイラストに旅のメモを添えたカード。'],
  en: ['English', 'en_US', 'Searching TrueFav for a note about a sunset by a mountain lake.'],
  ko: ['한국어', 'ko_KR', 'TrueFav에서 산과 호수의 노을을 그린 그림과 여행 메모를 검색한 화면.'],
  'zh-CN': ['简体中文', 'zh_CN', '在 TrueFav 中搜索晚霞，找到一张带有湖光山色插画和旅行笔记的卡片。'],
  'zh-TW': ['繁體中文', 'zh_TW', '在 TrueFav 搜尋晚霞，找到一張附有湖光山色插畫和旅行筆記的卡片。'],
};
export const pageLocales = Object.keys(pageLanguages);
export const localePath = (lang) => (lang === 'ja' ? '' : lang + '/');
export const officialSite = 'https://truefav.github.io/';
export const verificationFile = 'googlee09f1a84d740f9a5.html';

// 未対応言語ではアプリと同じ英語の案内へ。HTMLとサイトマップの対応をそろえる。
function alternatePages(base, section) {
  const root = new URL(section + '/', base).href;
  return [...pageLocales, 'x-default'].map((lang) => {
    const href = root + localePath(lang === 'x-default' ? 'en' : lang);
    return `rel="alternate" hreflang="${lang}" href="${href}"`;
  });
}

// 認証の戻り先やデモのクエリなどを拾わないよう、公開する静的URLだけを列挙する。
export function officialSearchFiles() {
  const urls = [`  <url><loc>${officialSite}</loc></url>`];
  for (const section of ['about', 'guide', 'migrate', 'videos']) {
    const links = alternatePages(officialSite, section).map((attrs) => `    <xhtml:link ${attrs} />`);
    for (const lang of pageLocales) {
      const address = officialSite + section + '/' + localePath(lang);
      urls.push('  <url>', `    <loc>${address}</loc>`, ...links, '  </url>');
    }
  }
  // 5言語のポリシーは同じファイルのため、フラグメントを除いた1件だけを掲載する。
  urls.push(`  <url><loc>${officialSite}privacy.html</loc></url>`);
  return {
    [verificationFile]: 'google-site-verification: ' + verificationFile,
    ['about/' + verificationFile]: 'google-site-verification: ' + verificationFile,
    'robots.txt': `User-agent: *\nDisallow:\n\nSitemap: ${officialSite}sitemap.xml\n`,
    'sitemap.xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      ...urls,
      '</urlset>',
      '',
    ].join('\n'),
  };
}

export function languageLinks(active, href) {
  return pageLocales
    .map((lang) => {
      const current = active === lang ? ' aria-current="page"' : '';
      return `<a href="${href(lang)}" lang="${lang}" hreflang="${lang}"${current}>${pageLanguages[lang][0]}</a>`;
    })
    .join('\n');
}

// 原稿だけ開いても日英を行き来できる。ビルド時は全言語を静的リンクで選べるようにする。
export function withLanguages(html, lang) {
  const marker = /<a class="language"[^>]*>[^<]+<\/a\s*>/;
  if (!marker.test(html)) throw Error('言語切替リンクがありません ' + lang);
  const prefix = lang === 'ja' ? './' : '../';
  const links = languageLinks(lang, (target) => prefix + localePath(target));
  return html
    .replace(
      '</head>',
      `  <link rel="stylesheet" href="${lang === 'ja' ? '../' : '../../'}languages.css" />\n  </head>`,
    )
    .replace(
      marker,
      `<details class="languages"><summary>${pageLanguages[lang][0]}</summary><div>${links}</div></details>`,
    );
}

// 独自ホストや手元のデモから公式サイトを正規URLとして指定しない。
export function publicBase(value) {
  const base = value?.trim();
  if (!base) return '';
  if (!/^https:\/\/[a-z0-9.-]+\/(?:[a-z0-9._~-]+\/)*$/i.test(base) || new URL(base).href !== base)
    throw Error('公開先には末尾が / のHTTPSのディレクトリURLを指定してください。');
  return base;
}

export function withMetadata(html, base, path) {
  if (!base) return html;
  // 静的な原稿から取る。検索語、ログイン情報、現在のURLは使わない。
  const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
  const description = /<meta\s+name="description"\s+content="([^"]+)"/.exec(html)?.[1];
  if (!title || !description) throw Error('タイトルと説明が必要です。');
  const canonical = new URL(path, base).href;
  const [section, language] = path.split('/');
  const lang = language || 'ja';
  const image = new URL('about/' + localePath(lang) + 'preview.png', base).href;
  const [, locale, alt] = pageLanguages[lang];
  const openGraph = {
    type: 'website',
    site_name: 'TrueFav',
    locale,
    title,
    description,
    url: canonical,
    image,
    'image:type': 'image/png',
    'image:width': '1200',
    'image:height': '630',
    'image:alt': alt,
  };
  const twitter = { card: 'summary_large_image', title, description, image, 'image:alt': alt };
  const lines = ['<link rel="canonical" href="' + canonical + '" />'];
  if (section) {
    lines.push('<meta name="robots" content="max-image-preview:large" />');
    for (const attrs of alternatePages(base, section)) lines.push(`<link ${attrs} />`);
    for (const other of pageLocales) {
      if (other !== lang)
        lines.push(`<meta property="og:locale:alternate" content="${pageLanguages[other][1]}" />`);
    }
  }
  for (const [prefix, attr, fields] of [
    ['og', 'property', openGraph],
    ['twitter', 'name', twitter],
  ]) {
    for (const [key, value] of Object.entries(fields)) {
      lines.push(
        '<meta ' +
          attr +
          '="' +
          prefix +
          ':' +
          key +
          '" content="' +
          value.replaceAll('"', '&quot;') +
          '" />',
      );
    }
  }
  return html.replace('</title>', () => '</title>\n    ' + lines.join('\n    '));
}
