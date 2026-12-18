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
  const image = new URL('about/preview.png', base).href;
  const alt = 'TrueFavで夕焼けのメモを検索。湖と山のイラストに旅のメモを添えたカード。';
  const openGraph = {
    type: 'website',
    site_name: 'TrueFav',
    locale: 'ja_JP',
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
