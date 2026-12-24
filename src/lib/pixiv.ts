import { clipPost, pixivArtworkId, socialLink, socialOrigins } from './social';
import type { Bookmark } from './types';

// 作品ページにある情報は、利用者が付けたタイトルやタグとは別に持つ。
export interface PixivWork {
  title?: string;
  author?: string;
  authorId?: string;
  tags?: string[];
  /** 作品の1枚目の縮小画像または共有用の画像。画像ファイルは取り込まない。 */
  previewUrl?: string;
  /** 共有プレビューと別に確認できた同じ作品の1枚目。phixivの表紙またはMCPへの画像URL共有を有効にした場合に使う。 */
  coverSource?: string;
  /** 自分で表紙を外した作品には、再訪しても自動で付け直さない。 */
  coverCleared?: true;
}

// 手動で選んだ画像や、表紙を消した記録は、再保存・再訪のどちらでも優先する。
export function canRefreshPixivPreview(page: Pick<Bookmark, 'url' | 'pixiv'>, hasAttachments: boolean) {
  return !hasAttachments && !page.pixiv?.coverCleared && !!pixivArtworkId(page.url);
}

// ページのタイトルに作品名、タグ、作者名、サイト名がまとめて入っている場合がある。
// ハイフンやスラッシュ、# も作品名に使われるため、形式を判別できる部分だけを切り離す。
function pageLabel(value: string, author?: string, tags?: string[]) {
  const label = value.trim();
  const text = label.replace(/\s+[-|｜]\s*pixiv$/i, '').trim();
  const branded = text !== label;
  const ending =
    /(?:の(?:イラスト|マンガ|漫画|小説|うごイラ)|['’]s (?:illustrations?|manga|novels?|ugoira))$/i.exec(text);

  let title = text,
    byline = '';
  if (ending || (branded && author && text.endsWith(' ' + author))) {
    const pair = ending ? text.slice(0, ending.index) : text;
    const at =
      author && (pair.endsWith(' - ' + author) || pair.endsWith(' / ' + author))
        ? pair.length - author.length - 3
        : Math.max(pair.lastIndexOf(' - '), pair.lastIndexOf(' / '));
    if (at > 0 && /^ [-/] $/.test(pair.slice(at, at + 3))) {
      byline = pair.slice(at + 3).trim();
      title = pair.slice(0, at).trim();
    }
  }

  if (branded || byline) {
    // 表示言語によっては「タグ一覧 / 作品名 / 日付」の順に並ぶ。
    const dated =
      /^[^/]+ \/ (.+) \/ (?:[A-Za-z]+ \d{1,2}(?:st|nd|rd|th)?, \d{4}|\d{4}年\d{1,2}月\d{1,2}日)$/i.exec(
        title,
      );
    if (dated) title = dated[1].trim();
    else {
      // 章番号や、ハッシュタグだけで構成された作品名は残す。
      for (let i = 0; i < 10; i++) {
        const prefix = /^#(\S+)\s+(?=\S)/.exec(title);
        if (!prefix || /^\d+$/.test(prefix[1])) break;
        if (i && tags?.length && !tags.includes(prefix[1])) break;
        title = title.slice(prefix[0].length);
      }
    }
  }

  return { title, author: byline };
}

// 貼り付けた URL だけで、作品情報や連携履歴がまだない場合もある。
export function isPixivWorkBookmark(page: Pick<Bookmark, 'url' | 'pixiv' | 'social'>): boolean {
  if (page.pixiv || page.social?.network === 'pixiv' || pixivArtworkId(page.url)) return true;
  if (!page.url.includes('/novel/show.php')) return false;

  const url = page.url.replace(/^https?:\/\/(?:(?:www|m)\.)?pixiv\.net\//i, socialOrigins.pixiv + '/');
  return !!socialLink(socialOrigins.pixiv, url);
}

export function bookmarkCardTitle(page: Bookmark): string {
  const { pixiv, url, title } = page;
  return pixiv?.title || (title === new URL(url).hostname ? (clipPost(url)?.title ?? url) : title);
}

function masterImage(value: string) {
  const first =
    /^https:\/\/i\.pximg\.net\/(c\/\d+x\d+(?:_\d+)?(?:_webp)?\/)?img-master\/img\/([1-9]\d{3}(?:\/\d{2}){5})\/(\d+)_p0_master\d+\.(?:jpe?g|png|webp)$/.exec(
      value,
    );
  if (!first) return;
  const [y, m, d, h, min, s] = first[2].split('/');
  const iso = y + '-' + m + '-' + d + 'T' + h + ':' + min + ':' + s + '.000Z';
  const time = Date.parse(iso);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== iso) return;
  return { resized: !!first[1], time, id: first[3], datePath: first[2] };
}

// 公開日時まで検証できたものだけ、切り抜きやサイズの指定を外す。
export function pixivMasterPath(id: string, previewUrl?: string) {
  if (typeof previewUrl !== 'string' || previewUrl.length > 512 || !/^[1-9]\d{0,19}$/.test(id)) return;
  // 過去のカードやメタタグが正方形用のURLでも、同一作品の1枚目と日時を再検査する。
  // 変換は表紙の候補だけに限定し、プレビューの許可条件は広げない。
  const meta =
    masterImage(previewUrl) ??
    masterImage(
      previewUrl.replace(
        /^https:\/\/i\.pximg\.net\/(?:c\/[1-9]\d{0,3}x[1-9]\d{0,3}(?:_(?:[1-9]\d?|100))?(?:_a2)?(?:_webp)?\/)?(img-master\/img\/[1-9]\d{3}(?:\/\d{2}){5}\/\d+_p0)_square1200\.(?:jpe?g|png|webp)$/,
        'https://i.pximg.net/$1_master1200.jpg',
      ),
    );
  if (meta?.id === id) return 'img-master/img/' + meta.datePath + '/' + id + '_p0_master1200.jpg';
}

// 共有用のパスは作品ID、日時、1枚目の形式が正規化した結果と完全に一致する場合だけ使う。
export function validPixivMasterPath(id: string, path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length <= 96 &&
    pixivMasterPath(id, 'https://i.pximg.net/' + path) === path
  );
}

// 読み込み元は、ページ・同期・バックアップのどれでも同じ条件で確認する。
// 任意の外部サイトや、別作品・原寸画像・署名付きURLをカードから読み込ませない。
function previewForArtwork(id: string, value: unknown) {
  if (typeof value !== 'string' || value.length > 512 || !/^[1-9]\d{0,19}$/.test(id)) return;

  const shared = /^https:\/\/embed\.pixiv\.net\/(?:artwork|decorate)\.php\?illust_id=(\d+)$/.exec(value);
  if (shared?.[1] === id || masterImage(value)?.id === id) return value;
}

// 同一作品の検証済み候補を比較する。再描画中の共有画像や古い画像で新しい1枚目を失わない。
export function preferredPixivPreview(previous: string | undefined, next: string | undefined) {
  if (!previous || !next) return next ?? previous;
  const old = masterImage(previous);
  if (!old) return next;
  const incoming = masterImage(next);
  if (!incoming || old.id !== incoming.id || incoming.time < old.time) return previous;
  if (incoming.time === old.time && incoming.resized && !old.resized) return previous;
  return next;
}

// メタタグが記録されていない旧カードでも、作品を開き直さずプレビューを表示する。
export function pixivPreviewUrls(id: string, previewUrl?: string) {
  if (!/^[1-9]\d{0,19}$/.test(id)) return [];
  const primary = previewForArtwork(id, previewUrl);
  const fallback = 'https://embed.pixiv.net/artwork.php?illust_id=' + id;
  return primary && primary !== fallback ? [primary, fallback] : [fallback];
}

export function normalizePixivWork(
  url: string,
  value: unknown,
  legacyImage?: unknown,
): PixivWork | undefined {
  if (
    (!value || typeof value !== 'object') &&
    (typeof legacyImage !== 'string' || !legacyImage.startsWith('https://i.pximg.net/'))
  )
    return;

  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const id = pixivArtworkId(url);
  const coverCleared = raw.coverCleared === true && !!id;
  const previewUrl = id && previewForArtwork(id, raw.previewUrl);
  const coverSource =
    id &&
    !coverCleared &&
    !pixivMasterPath(id, previewUrl) &&
    [raw.coverSource, legacyImage].find(
      (src): src is string => typeof src === 'string' && !!pixivMasterPath(id, src),
    );

  // 旧形式の作品URLでも、手動で表紙を外した記録は保持する。
  if (!socialLink(socialOrigins.pixiv, url)) return coverCleared ? { coverCleared } : undefined;

  const clean = (s: unknown, limit: number) => (typeof s === 'string' && s.length <= limit ? s.trim() : '');
  const title = clean(raw.title, 2048),
    author = clean(raw.author, 300);
  const authorId =
    author && typeof raw.authorId === 'string' && /^[1-9]\d{0,19}$/.test(raw.authorId) ? raw.authorId : '';

  const tags = Array.isArray(raw.tags)
    ? [
        ...new Set(
          raw.tags
            .slice(0, 32)
            .map((tag) => clean(tag, 100))
            .filter(Boolean),
        ),
      ].slice(0, 10)
    : [];
  if (!title && !author && !tags.length && !previewUrl && !coverSource && !coverCleared) return;

  return {
    ...(title && { title }),
    ...(author && { author }),
    ...(authorId && { authorId }),
    ...(tags.length && { tags }),
    ...(previewUrl && { previewUrl }),
    ...(coverSource && { coverSource }),
    ...(coverCleared && { coverCleared: true as const }),
  };
}

interface PixivPage extends PixivWork {
  pageTitle?: string;
  previews?: string[];
  profiles?: { name: string; id: string; byline: boolean }[];
}

export function pixivWorkFromPage(url: string, page?: PixivPage): PixivWork | undefined {
  if (!page) return;
  const label = pageLabel(page.pageTitle ?? '', page.author, page.tags);
  const byline = page.author || label.author;

  // 名前が分かる場合は完全一致を求める。分からない場合は作者欄の明示的なリンクだけを使う。
  const matches = page.profiles?.filter((link) => (byline ? link.name === byline : link.byline)) ?? [];
  const ids = new Set(matches.map((link) => link.id));
  const names = new Set(matches.map((link) => link.name));
  const author = byline || (names.size === 1 ? matches[0].name : undefined);
  const authorId = page.authorId || (ids.size === 1 ? matches[0].id : undefined);
  const title = page.title ? pageLabel(page.title, author, page.tags).title : label.title;
  const id = pixivArtworkId(url);
  // 表示中の作品の縮小画像を、切り抜かれていることがある共有用画像より優先する。
  let previewUrl = id && previewForArtwork(id, page.previewUrl);
  let coverSource: string | undefined;
  if (id && !pixivMasterPath(id, previewUrl)) {
    // 共有画像に付く更新時刻は保存しない。別の引数や署名は取り除かず候補から外す。
    const decorated = 'https://embed.pixiv.net/decorate.php?illust_id=' + id;
    for (const src of page.previews?.slice(0, 12) ?? []) {
      if (typeof src !== 'string' || src.length > 512) continue;
      const candidate = src.replace(/&mdate=[1-9]\d{9}$/, '') === decorated ? decorated : src;
      // オフの端末では従来どおり先頭の有効なメタ画像を表示する。
      const checked = previewForArtwork(id, candidate);
      previewUrl ??= checked;
      if (pixivMasterPath(id, candidate)) {
        coverSource = candidate;
        if (previewUrl) break;
      }
    }
  }
  return normalizePixivWork(url, { title, author, authorId, tags: page.tags, previewUrl, coverSource });
}

// この関数は chrome.scripting で対象タブに渡すため、外部の関数や変数に依存させない。
// ページ内での移動に備えて作品を照合し、追加の通信やサイトのスクリプト実行は行わない。
export function readPixivWork(expected: string, doc: Document = document): PixivPage | undefined {
  const matches = (href: string) => {
    try {
      const u = new URL(href, doc.location.href);
      const path = u.pathname.replace(/^\/(?:en|ja|ko|zh|zh-tw|zh-cn)(?=\/)/i, '').replace(/\/$/, '');
      if (u.origin !== 'https://www.pixiv.net' || u.username || u.password) return false;
      if (/^\/artworks\/[1-9]\d{0,19}$/.test(path)) return u.origin + path === expected;

      const id = u.searchParams.get('id');
      return (
        path === '/novel/show.php' &&
        !!id &&
        /^[1-9]\d{0,19}$/.test(id) &&
        u.origin + path + '?id=' + id === expected
      );
    } catch {
      return false;
    }
  };

  if (!matches(doc.location.href)) return;
  const meta = (selector: string) => doc.head.querySelector<HTMLMetaElement>(selector)?.content.trim() || '';
  const canonical =
    doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href || meta('meta[property="og:url"]');

  const main = doc.querySelector('main');
  const excluded =
    'nav, [hidden], [aria-hidden="true"], [role="dialog"], #comments, [data-ga4-label*="comment"], [data-ga4-label*="recommend"], [data-ga4-label="work_card"], [data-ga4-label="works_list"]';
  const heading = main?.querySelector('figcaption h1') ?? main?.querySelector('h1');
  if (heading?.closest(excluded)) return;
  const id = expected.match(/\d+$/)?.[0];
  const owner = heading?.closest('[data-illust-id],[data-novel-id]');
  if (
    owner &&
    owner.getAttribute(expected.includes('/artworks/') ? 'data-illust-id' : 'data-novel-id') !== id
  )
    return;

  // ページ内で作品を切り替えると、head に前の作品の情報が残ることがある。
  const currentHead = !canonical || matches(canonical);
  if (!currentHead && !owner) return;

  // URLの解決で「../」などが消える前の文字列で判定する。原寸や正方形のURLは返さない。
  const artworkPreview = (src: string | null) => {
    if (!src || src.length > 512) return;
    const match =
      /^https:\/\/i\.pximg\.net\/(c\/[1-9]\d{0,3}x[1-9]\d{0,3}(?:_(?:[1-9]\d?|100))?(?:_a2)?(?:_webp)?\/)?(img-master|img-original)\/img\/([1-9]\d{3}(?:\/\d{2}){5})\/([1-9]\d{0,19})_p0(_master1200|_square1200)?\.(?:jpe?g|png|webp)$/.exec(
        src,
      );
    if (!match || match[4] !== id) return;
    const [, resize, kind, date, , suffix] = match;
    if (kind === 'img-original' ? resize || suffix : !suffix) return;

    // Date.parse は存在しない日を翌月に繰り越すことがあるので、日時を往復させる。
    const [y, m, d, h, min, s] = date.split('/');
    const iso = y + '-' + m + '-' + d + 'T' + h + ':' + min + ':' + s + '.000Z';
    const time = Date.parse(iso);
    if (!Number.isFinite(time) || new Date(time).toISOString() !== iso) return;
    if (!resize && suffix === '_master1200') return src;
    return 'https://i.pximg.net/img-master/img/' + date + '/' + id + '_p0_master1200.jpg';
  };

  let previewUrl: string | undefined;
  if (main && id && expected.includes('/artworks/')) {
    const unrelated =
      excluded +
      ', aside, header, footer, figcaption, blockquote, [inert], [itemprop="author"], [itemprop="description"], [rel~="author"], [data-user-id], [data-comment-id], .comment, .comments, .related, .recommend, [data-ga4-label*="related" i], [data-ga4-label*="user" i], [data-testid*="comment" i], [data-testid*="recommend" i]';
    const headingFigure = heading?.closest('figure');
    const scope = '[data-illust-id],[data-artwork-id],[data-novel-id]';
    for (const node of main.querySelectorAll('img, a[href^="https://i.pximg.net/"]')) {
      // 画像を包むリンクは、その画像の表示状態とURLも照合する。
      if (node.localName === 'a' && node.querySelector('img')) continue;
      const image = node.localName === 'img' ? (node as HTMLImageElement) : undefined;
      const link = node.closest('a[href]');
      const linked = artworkPreview(link?.getAttribute('href') ?? null);
      if (link && !linked) continue;
      // picture・srcset はブラウザが選んだ画像だけを使う。未表示の候補を探しに行かない。
      const src =
        image && image.currentSrc && image.currentSrc !== image.src
          ? image.currentSrc
          : image?.getAttribute('src');
      const shown = artworkPreview(src ?? null);
      if ((src && !shown) || (shown && linked && shown !== linked)) continue;
      const candidate = shown ?? linked;
      if (!candidate || node.closest(unrelated)) continue;
      if (node.checkVisibility?.({ checkVisibilityCSS: true, checkOpacity: true }) === false) continue;
      const figure = node.closest('figure');
      if (headingFigure && figure && figure !== headingFigure) continue;
      if (heading && node.closest('article') !== heading.closest('article')) continue;
      if (!figure && node.closest('li,[role="listitem"]')) continue;
      // 描き直し途中で内外の作品番号が食い違う場合、どちらの作品にも帰属させない。
      let container = node.closest(scope);
      if (!currentHead && !container) continue;
      while (container) {
        if (
          container.hasAttribute('data-novel-id') ||
          (container.getAttribute('data-illust-id') ?? id) !== id ||
          (container.getAttribute('data-artwork-id') ?? id) !== id
        )
          break;
        container = container.parentElement?.closest(scope) ?? null;
      }
      if (container) continue;
      previewUrl = candidate;
      break;
    }
  }

  const text = (el: Element | null | undefined) =>
    el && !el.closest(excluded) ? el.textContent?.trim() || '' : '';
  const caption = heading?.closest('figcaption') ?? heading?.closest('article') ?? heading?.closest('main');

  // 表示中の見出しを壊さずにボタンや読み仮名を除けるよう、コピーを使う。
  const name = heading?.cloneNode(true) as Element | undefined;
  name
    ?.querySelectorAll(
      'button, [role="button"], [hidden], [aria-hidden="true"], svg, time, rt, rp, a[href*="/users/"], a[href*="/tags/"], [rel~="author"], [rel~="tag"]',
    )
    .forEach((node) => node.remove());
  const title = text(name?.querySelector('[itemprop="name"], [data-ga4-label="work_title"]') ?? name);

  const tags = new Set<string>();
  const add = (label: string) => {
    const tag = label.trim();
    if (tag && tag.length <= 100 && tags.size < 10) tags.add(tag);
  };

  // タグ名はリンク先から読む。隣に表示される翻訳や件数、アイコンを混ぜない。
  const links = caption?.querySelectorAll<HTMLAnchorElement>(
    'figcaption a[href*="/tags/"], footer a[href*="/tags/"], ul a[href*="/tags/"], :scope > a[href*="/tags/"], a[rel~="tag"], a.gtm-new-work-tag-event-click, [data-ga4-label="tags"] a[href*="/tags/"]',
  );
  for (const a of links ?? []) {
    if (
      a.closest(excluded + ', aside, p, blockquote, [data-ga4-label="caption"]') ||
      a.origin !== doc.location.origin
    )
      continue;
    if (a.closest('article') !== heading?.closest('article')) continue;

    const part = /^\/(?:[a-z-]+\/)?tags\/([^/]+)(?:\/(?:artworks|illustrations|manga|novels))?\/?$/i.exec(
      a.pathname,
    )?.[1];
    if (part)
      try {
        add(decodeURIComponent(part));
      } catch {
        /* 壊れたタグ URL は読み飛ばす。 */
      }
    if (tags.size === 10) break;
  }

  // 同じ作品のページ情報から、画面上で見つからなかった作者名やタグを補う。
  let pageTitle = '';
  let author = '';
  const previews: string[] = [];
  if (currentHead) {
    const byline = meta('meta[name="author"]');
    if (!/^pixiv$/i.test(byline)) author = byline;

    if (!tags.size)
      for (const tag of doc.head.querySelectorAll<HTMLMetaElement>('meta[property="article:tag"]'))
        add(tag.content);

    const label =
      meta('meta[property="og:title"]') ||
      meta('meta[name="twitter:title"], meta[property="twitter:title"]') ||
      doc.title.trim();
    if (!/^pixiv$/i.test(label)) pageTitle = label.slice(0, 4096);

    // 画像は取得せず、共有用のURL候補だけを優先順に渡す。作品IDは拡張側で照合する。
    if (expected.includes('/artworks/')) {
      for (const name of [
        'og:image',
        'og:image:secure_url',
        'og:image:url',
        'twitter:image',
        'twitter:image:src',
        'image',
      ]) {
        const selector =
          name === 'image'
            ? 'meta[itemprop="image"]'
            : 'meta[property="' + name + '"],meta[name="' + name + '"]';
        for (const tag of doc.head.querySelectorAll<HTMLMetaElement>(selector)) {
          const src = tag.content.trim();
          if (previews.length >= 12) break;
          if (src.length <= 512 && /^https:\/\/(?:embed\.pixiv\.net|i\.pximg\.net)\//.test(src))
            previews.push(src);
        }
      }
    }
  }

  // アイコンと名前が別のリンクになっている場合があるため、先頭の1件で判断しない。
  // サイドバーの通常のリンクは、作品の作者名と照合できるものだけを候補にする。
  const profiles: NonNullable<PixivPage['profiles']> = [];
  const ignored =
    excluded +
    ', li, [role="listitem"], p, blockquote, [data-ga4-label*="caption"], [itemprop="description"]';
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href*="/users/"]')) {
    if (a.closest(ignored) || a.origin !== doc.location.origin || a.username || a.password) continue;
    const user = /^\/(?:(?:en|ja|ko|zh|zh-tw|zh-cn)\/)?users\/([1-9]\d{0,19})\/?$/i.exec(a.pathname);
    if (!user) continue;

    const inMain = a.closest('main');
    if (inMain && inMain !== main) continue;
    const article = a.closest('article');
    if (article && article !== heading?.closest('article')) continue;
    const owner = a.closest('[data-illust-id],[data-novel-id]');
    if (
      owner &&
      owner.getAttribute(expected.includes('/artworks/') ? 'data-illust-id' : 'data-novel-id') !== id
    )
      continue;
    if (!currentHead && !owner) continue;

    const marked = a.relList.contains('author') || !!a.closest('[itemprop="author"]');
    const byline =
      marked ||
      a.matches(
        'main > a, main header a, main h2 a, main figcaption a, main + aside h2 a, main + aside [aria-haspopup="true"] a',
      ) ||
      (!!a.closest('main + aside') && !!a.querySelector('h2'));
    if (!byline && !a.closest('aside, [role="complementary"], main, [role="main"]')) continue;

    // アイコンの説明文を作者名には使わない。名前と一致するときだけ照合に利用する。
    const visibleName = text(a.querySelector('h2, [itemprop="name"]') ?? a);
    const name = visibleName || a.getAttribute('aria-label')?.trim() || a.querySelector('img')?.alt.trim();
    if (!name || name.length > 300) continue;
    if (!byline && name !== author && !pageTitle.includes(name)) continue;

    // 大量の候補を途中で切ると、同名の別人を見落とす。曖昧な場合はリンクを付けない。
    if (profiles.length >= 32) {
      profiles.length = 0;
      break;
    }
    profiles.push({ name, id: user[1], byline: byline && !!visibleName });
  }

  if (!title && !author && !profiles.length && !tags.size && !pageTitle && !previewUrl && !previews.length)
    return;
  return {
    title: title.slice(0, 2048),
    author: author.slice(0, 300),
    ...(profiles.length && { profiles }),
    tags: [...tags],
    pageTitle,
    ...(previewUrl && { previewUrl }),
    ...(previews.length && { previews }),
  };
}
