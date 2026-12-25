import type { Bookmark, BookmarkDraft, Favorite } from './types';
import { normalizeBookmark, normalizeTags } from './validation';
import { fileLink } from './file-links';
import { clipPost } from './social';
import { isNoteUrl } from './note-url';

interface PageMetadata extends BookmarkDraft {
  publicationDates?: string[];
  seigaThumbnails?: string[];
}

// この関数は chrome.scripting で対象タブに渡す。呼び出し元の変数や関数には依存させない。
export function readPageMetadata(
  source: Document | null = null,
  datesOnly = false,
  includeNicoTags = false,
  includeNicoAuthor = includeNicoTags,
  includeSeigaThumbnail = false,
): PageMetadata {
  const doc = source ?? document;

  // クリック後にタブが移動することもあるため、手動保存専用のサイトかどうかをここでも確認する。
  if (
    /(^|\.)(?:(?:facebook|instagram|reddit)\.com|redd\.it|instagr\.am|threads\.(?:com|net)|fb\.(?:com|me|watch))\.?$/i.test(
      doc.location.hostname,
    )
  ) {
    return { url: doc.location.href, title: '', text: '' };
  }

  const meta = (selector: string) => doc.querySelector<HTMLMetaElement>(selector)?.content.trim() ?? '';
  const dates = new Set<string>();
  const uploads = new Set<string>();
  const add = (value: unknown, dest = dates) => {
    if (typeof value === 'string' && value.trim() && value.length <= 100) dest.add(value.trim());
  };

  const { hostname, pathname, href } = doc.location;
  const youtube = /^(?:www\.|m\.|music\.)?youtube\.com$/.test(hostname);
  const pixiv = /^(?:www\.)?pixiv\.net$/.test(hostname);
  const nico = /^(?:www\.|seiga\.|sp\.)?nicovideo\.jp$/.test(hostname);
  const social =
    youtube ||
    pixiv ||
    nico ||
    /^(?:(?:www\.)?tiktok\.com|bsky\.app)$/.test(hostname) ||
    /^\/(?:notes\/[\w-]+|@[^/]+\/\d+)\/?$/.test(pathname);

  // 同じページの関連記事やコメントには別の公開日時が付いていることがある。
  // 取得した情報が開いている記事のものかどうか、投稿や作品を識別できる形に URL をそろえて照合する。
  const pageKey = (value: unknown) => {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value, doc.baseURI);
      if (
        nico &&
        hostname !== 'seiga.nicovideo.jp' &&
        /^(?:www\.|sp\.)?nicovideo\.jp$/.test(url.hostname) &&
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password
      )
        return url.pathname.replace(/\/$/, '');

      if (!social || url.origin !== doc.location.origin) return url.href.split('#')[0];
      const path = url.pathname.replace(/\/$/, '');
      if (youtube) {
        const id =
          path === '/watch' ? url.searchParams.get('v') : /^\/(?:shorts|live)\/([\w-]+)$/.exec(path)?.[1];
        if (id) return '/watch?v=' + id;
      }

      if (pixiv) {
        const work = path.replace(/^\/(?:en|ja|ko|zh|zh-tw|zh-cn)(?=\/)/i, '');
        return work === '/novel/show.php' ? work + '?id=' + url.searchParams.get('id') : work;
      }
      return path;
    } catch {
      return '';
    }
  };

  const page = pageKey(href);
  const canonical = pageKey(doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href);
  const og = pageKey(meta('meta[property="og:url" i]'));
  const videoId = youtube ? meta('meta[itemprop="videoId" i]') : '';

  // ページ内で移動した直後は、head に前の投稿の情報が残ることがある。
  const currentHead =
    !social ||
    ((!canonical || canonical === page) &&
      (!og || og === page) &&
      (!videoId || page === '/watch?v=' + videoId));

  if (currentHead) {
    for (const key of [
      'article:published_time',
      'og:published_time',
      'video:release_date',
      'og:video:release_date',
      'music:release_date',
      'datePublished',
      'pubdate',
      'publishdate',
      'parsely-pub-date',
      'dc.date.issued',
      'citation_publication_date',
    ]) {
      add(meta('meta[property="' + key + '" i], meta[name="' + key + '" i]'));
    }
    add(meta('meta[property="uploadDate" i],meta[name="uploadDate" i]'), uploads);
  }

  // ニコニコのタグと投稿者は、対象の動画・静画を個別に開いている場合だけ読む。
  const workPage =
    currentHead &&
    nico &&
    (hostname === 'seiga.nicovideo.jp'
      ? /^\/seiga\/im[1-9]\d{0,19}$/.test(page)
      : /^\/watch\/(?:sm|so|nm)?[1-9]\d{0,19}$/.test(page));
  const readTags = includeNicoTags && workPage;
  const readAuthor = includeNicoAuthor && workPage;
  let nicoTags: string[] | undefined;
  let nicoAuthor: BookmarkDraft['nicoAuthor'];

  // 表示中の静画だけを対象にし、タブから戻った後にも保存先の作品IDと照合する。
  // 署名・認証情報付きURLや、原画を取得するためのリンクは持ち出さない。
  const readSeiga = includeSeigaThumbnail && workPage && doc.location.origin === 'https://seiga.nicovideo.jp';
  const seigaThumbnails = new Set<string>();
  const addThumbnail = (value: unknown) => {
    if (typeof value !== 'string' || value.length > 512 || seigaThumbnails.size >= 16) return;
    const image = value.trim();
    const match = /^(?:https:)?\/\/lohas\.nicoseiga\.jp\/thumb\/(\d+)[a-z]$/.exec(image);
    if (match && page === '/seiga/im' + match[1])
      seigaThumbnails.add(image.startsWith('//') ? 'https:' + image : image);
  };
  if (readSeiga) {
    const names = ['og:image', 'og:image:secure_url', 'og:image:url', 'twitter:image', 'twitter:image:src'];
    const selectors = [
      ...names.map((name) => `meta[property="${name}" i],meta[name="${name}" i]`),
      'meta[itemprop~="image" i],meta[itemprop~="thumbnailUrl" i]',
      'link[rel~="image_src" i],link[itemprop~="thumbnailUrl" i]',
    ];
    for (const tag of doc.head.querySelectorAll(selectors.join(','))) {
      addThumbnail(tag.getAttribute(tag.localName === 'meta' ? 'content' : 'href'));
      if (seigaThumbnails.size >= 16) break;
    }
  }

  // 投稿者へのリンクには、形式を確認できたユーザー ID またはチャンネル ID だけを残す。
  const profileId = (value: unknown) => {
    if (typeof value !== 'string' || !value) return;
    try {
      const u = new URL(value, doc.baseURI);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return;
      if (/^(?:www\.|sp\.)?nicovideo\.jp$/.test(u.hostname))
        return /^\/user\/([1-9]\d{0,19})\/?$/.exec(u.pathname)?.[1];
      if (u.hostname === 'seiga.nicovideo.jp')
        return /^\/user\/illust\/([1-9]\d{0,19})\/?$/.exec(u.pathname)?.[1];
      if (hostname !== 'seiga.nicovideo.jp' && u.hostname === 'ch.nicovideo.jp')
        return /^\/(ch[1-9]\d{0,19})\/?$/.exec(u.pathname)?.[1];
    } catch {
      /* 投稿者の URL を読み取れなければ、名前だけを候補にする。 */
    }
  };

  const byline = (label: unknown, id?: string) => {
    const name = typeof label === 'string' ? label.trim().replace(/\s+/g, ' ') : '';
    if (
      !name ||
      name.length > 300 ||
      /^(?:ニコニコ(?:動画|静画)?|niconico|投稿者|フォロー|https?:\/\/.*)$/i.test(name)
    )
      return;
    return { name, ...(id && { id }) };
  };

  // 構造化データから記事や作品を探す。関連項目を際限なくたどらないように、深さと件数を制限する。
  const unlinked = new Set<string>();
  const inspect = (value: unknown, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 4) return;
    if (Array.isArray(value)) {
      for (const child of value.slice(0, 100)) inspect(child, depth + 1);
      return;
    }

    const node = value as Record<string, unknown>;
    inspect(node.mainEntity, depth + 1);
    inspect(node['@graph'], depth + 1);
    if (!node.datePublished && !node.uploadDate && !(readTags && node.keywords) && !readAuthor && !readSeiga)
      return;
    const types = [node['@type']].flat();
    if (
      node['@type'] &&
      !types.some(
        (type) =>
          typeof type === 'string' &&
          /(Article|Posting|WebPage|MediaObject|VideoObject|AudioObject|ImageObject|Photograph|VisualArtwork|Movie|Book|PodcastEpisode|Report|Recipe|CreativeWork|Question|HowTo)$/i.test(
            type,
          ),
      )
    )
      return;

    const main = node.mainEntityOfPage;
    const ref =
      main && typeof main === 'object'
        ? ((main as Record<string, unknown>)['@id'] ?? (main as Record<string, unknown>).url)
        : main;
    const key = pageKey(ref) || pageKey(node.url) || pageKey(node['@id']);
    if (
      (readTags || readAuthor || readSeiga) &&
      key === page &&
      types.some((t) => t === 'VideoObject' || t === 'ImageObject' || t === 'VisualArtwork')
    ) {
      if (readSeiga) {
        for (const field of [node.thumbnailUrl, node.image]) {
          if (Array.isArray(field)) field.slice(0, 8).forEach(addThumbnail);
          else addThumbnail(field);
        }
      }
      if (readAuthor) {
        const credit = node.author ?? node.creator;
        const author = Array.isArray(credit) ? (credit.length === 1 ? credit[0] : null) : credit;
        nicoAuthor = byline(author?.name ?? author, profileId(author?.url ?? author?.['@id'])) ?? nicoAuthor;
      }

      const values =
        readTags && (typeof node.keywords === 'string' ? node.keywords.split(',', 32) : node.keywords);
      if (Array.isArray(values)) {
        const tags = new Set<string>();
        for (const tag of values.slice(0, 32)) add(tag, tags);
        if (tags.size) nicoTags = [...tags];
      }
    }

    if (!key && currentHead) {
      add(node.datePublished, unlinked);
      add(node.uploadDate, unlinkedUploads);
    } else if (key && (key === page || (!social && key === canonical))) {
      add(node.datePublished);
      add(node.uploadDate, uploads);
    }
  };

  // ページ内に複数の JSON-LD があっても、読み取る文字数には全体で上限を設ける。
  const unlinkedUploads = new Set<string>();
  let budget = 2_000_000;
  for (const script of doc.querySelectorAll('script[type="application/ld+json" i]')) {
    const raw = script.textContent ?? '';
    if (raw.length > budget) continue;
    budget -= raw.length;
    try {
      inspect(JSON.parse(raw));
    } catch {
      /* 読み取れないデータは飛ばして、ほかの候補を調べる。 */
    }
  }

  // URL で投稿を特定できない日付は、候補が一つに絞れる場合だけ採用する。
  if (unlinked.size === 1) add([...unlinked][0]);
  if (unlinkedUploads.size === 1) add([...unlinkedUploads][0], uploads);

  // time 要素には更新日やイベント日時、返信日時も入る。別の投稿やコメントに属する要素は除く。
  const exclude =
    'aside,nav,blockquote,[hidden],[aria-hidden="true"],[itemprop="comment"],[itemtype$="/Comment"],#comments,.comment,.comments,.updated,' +
    '[itemprop~="dateModified" i],[data-comment-id],[data-e2e*="comment" i],[data-testid*="comment" i],[data-testid="quotePost"],' +
    '[data-ga4-label*="comment"],[data-ga4-label*="recommend"],[data-ga4-label="work_card"],[data-ga4-label="works_list"],' +
    '[data-anchor*="recommend" i],[data-anchor*="comment" i],.VideoCard,ytd-comment-view-model,ytd-compact-video-renderer';

  const own = (el: Element, workLink = false) => {
    if (el.closest(exclude)) return false;
    const anchor = el.closest<HTMLAnchorElement>('a[href]');
    if (!workLink && social && anchor && pageKey(anchor.href) !== page) return false;

    const owner = el.closest('[data-illust-id],[data-novel-id],[data-video-id],ytd-watch-flexy[video-id]');
    const id =
      owner?.getAttribute('data-illust-id') ??
      owner?.getAttribute('data-novel-id') ??
      owner?.getAttribute('data-video-id') ??
      owner?.getAttribute('video-id');
    return (
      !social ||
      !id ||
      page.endsWith('/' + id) ||
      page.endsWith('=' + id) ||
      (hostname === 'seiga.nicovideo.jp' && page === '/seiga/im' + id)
    );
  };

  // 同じ条件で複数の要素が見つかった場合、どの日時を使うべきか推測しない。
  const single = (selector: string, dest = dates) => {
    const nodes = [...doc.querySelectorAll(selector)].filter((el) => own(el));
    if (nodes.length !== 1) return;
    const node = nodes[0];
    add(
      node.getAttribute('datetime') ||
        node.getAttribute('content') ||
        node.getAttribute('ts') ||
        node.getAttribute('created-timestamp') ||
        node.getAttribute('title') ||
        node.textContent,
      dest,
    );
  };

  if (currentHead) {
    single('[itemprop~="datePublished" i], time[pubdate], time.published, time.dt-published');
    single('[itemprop~="uploadDate" i]', uploads);

    if (pixiv && /^\/(?:artworks\/\d+|novel\/show.php\?id=\d+)$/.test(page)) {
      single('main figcaption time,main [data-ga4-label="work_date"]');
      single('main time');
    }

    if (youtube)
      single(
        'ytd-watch-metadata #info-strings yt-formatted-string, #info-strings > yt-formatted-string, #date yt-formatted-string',
      );

    if (nico && /^\/(?:seiga\/im|watch\/(?:sm|so|nm)?)\d+$/.test(page)) {
      const preview =
        hostname === 'seiga.nicovideo.jp' && workPage && doc.querySelector('#login_im #illust_area');
      if (preview) single('#login_im #illust_area .lg_txt_date');
      if (readSeiga) {
        for (const image of doc.querySelectorAll(
          'img#illust_image,#illust_image img,#login_im #illust_area img',
        )) {
          if (!own(image, true) || image.closest('.lg_txt_illust,.illust_description')) continue;
          addThumbnail(image.getAttribute('src'));
          addThumbnail(image.getAttribute('data-src'));
          if (seigaThumbnails.size >= 16) break;
        }
      }
      single(
        '[data-anchor="video-publish-date"],[data-anchor="video-upload-date"],[data-anchor="video-posted-at"],.VideoDescription-publishedAt,.VideoDescriptionHeader-postedAt,.illust_time,#illust_date,.illust_info .date',
      );
      single('main time[datetime],#illust_detail time[datetime],#videoHeader time[datetime]');

      // 投稿者欄のリンクと、説明文や関連動画に出てくるリンクを区別する。
      if (readAuthor) {
        const nameSelector =
          '.VideoOwner-name,.VideoOwnerInfo-name,[data-anchor="video-owner-name"],' +
          '[data-anchor="watch-video-owner-name"],#illust_user .user_name,#ko_watchlist_info .user_name,[itemprop="author"] [itemprop="name"]';
        const scoped =
          '[rel~="author"],[itemprop~="author"],[itemprop~="creator"],[data-anchor*="owner" i],' +
          '[data-anchor-area*="owner" i],[data-anchor*="uploader" i],.VideoOwner,.VideoOwnerInfo,.VideoDescriptionHeader-owner,' +
          '#illust_user,.illust_user,#ko_watchlist_info,#user_info,.user_info,.user_name,.user-name,.user_detail,.user_box,' +
          nameSelector;
        const unrelated =
          '.description,.watch_description,.illust_description,.VideoDescription-body,[data-video-card],' +
          '[data-anchor*="related" i],[data-anchor-area*="recommend" i],[data-anchor-area*="comment" i],' +
          '[class*="recommend" i],[class*="related" i],[class*="comment" i],footer';

        const owners = new Map<string, string>();
        const fallback = new Map<string, string>();

        // 未ログインの静画では、作品欄に投稿者名だけがあり、作品一覧へのリンクは
        // パンくずにある。同じクラスの説明文や、別の人のリンクを投稿者に使わない。
        if (preview) {
          const labels = [...preview.querySelectorAll('.lg_txt_illust > strong')].filter(
            (node) => own(node) && /^投稿者[：:]$/.test(node.previousSibling?.textContent?.trim() ?? ''),
          );
          if (labels.length === 1) nicoAuthor ??= byline(labels[0].textContent);
        }

        for (const a of doc.querySelectorAll<HTMLAnchorElement>(
          'a[href*="/user/"],a[href*="ch.nicovideo.jp/"]',
        )) {
          const id = profileId(a.href);
          if (!id || !own(a, true) || a.closest(unrelated)) continue;

          if (preview && a.closest('ul.sg_pankuzu')) {
            const title = a.textContent?.trim().replace(/\s+/g, ' ');
            if (nicoAuthor && a.hostname === hostname && title === nicoAuthor.name + ' さんのイラスト')
              owners.set(id, nicoAuthor.name);
            continue;
          }
          if (preview && a.closest('.lg_txt_illust')) continue;

          const marked = a.closest(scoped) || a.querySelector(scoped);
          if (
            !marked &&
            (!a.closest('main,#videoHeader,#illust_detail,.illust_info') ||
              a.closest('p,li,[role="listitem"]'))
          )
            continue;

          const label = a.querySelector('[itemprop="name"],strong,.user_name,' + nameSelector) ?? a;
          const name = byline(label.textContent)?.name;
          if (name) (marked ? owners : fallback).set(id, name);
        }

        // 投稿者欄を優先する。候補が一人に絞れ、構造化データとも矛盾しなければ ID を補う。
        const candidates = owners.size ? owners : fallback;
        if (candidates.size === 1) {
          const [id, name] = [...candidates][0];
          if (!nicoAuthor || (nicoAuthor.id ? nicoAuthor.id === id : nicoAuthor.name === name))
            nicoAuthor = { name, id };
        }

        if (!nicoAuthor) {
          const labels = [...doc.querySelectorAll(nameSelector)].filter(
            (node) => own(node) && !node.closest(unrelated),
          );
          const name = labels.length === 1 ? labels[0].textContent : meta('meta[name="author" i]');
          nicoAuthor = byline(
            name,
            profileId(doc.head.querySelector<HTMLLinkElement>('link[rel="author"]')?.href),
          );
        }
      }

      if (readTags) {
        // この作品のタグ欄にあるリンクだけを使う。説明文、おすすめタグ、コメントは対象外。
        const list =
          '.TagList,.TagItem,.VideoTagList,.VideoTag,.tag-list,.tag-item,.tag_list,.tag_area,#tag,#tag_list,#tag_area,.illust_tag,.illust_tags,' +
          '#illust_tag,#tags,.tags,.tag,[rel~="tag"],[data-anchor*="tag" i],[aria-label="タグ"],[aria-label="作品タグ"]';
        const unrelated =
          '.description,.watch_description,.illust_description,.VideoDescription-body,' +
          '[data-video-card],[data-anchor*="description" i],[data-anchor*="related" i],[data-anchor*="suggest" i],' +
          '[class*="recommend" i],[class*="related" i],[class*="comment" i],[class*="TagSuggest" i],footer';

        const links = new Set<string>();
        for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href*="/tag/"]')) {
          if (links.size >= 32) break;
          if (!own(a, true) || a.closest(unrelated)) continue;
          try {
            const url = new URL(a.href);
            const match = /^\/tag\/([^/]+)\/?$/.exec(url.pathname);
            if (!match || url.origin !== doc.location.origin) continue;
            const tag = decodeURIComponent(match[1]).trim();

            // タグ欄のクラス名が毎回変わるページでは、表示名と URL のタグ名を照合する。
            if (
              !a.closest(list) &&
              !(a.closest('main,#illust_detail,#videoHeader') && a.textContent?.trim() === tag)
            )
              continue;
            add(tag, links);
          } catch {
            /* URL や文字のエンコードが壊れているタグは読み飛ばす。 */
          }
        }

        // 画面上のタグが見つからないときは、ページに埋め込まれたタグ情報も調べる。
        if (links.size) nicoTags = [...links];
        else {
          const metaTags = new Set<string>();
          for (const data of doc.head.querySelectorAll<HTMLMetaElement>(
            'meta[property="video:tag" i],meta[property="article:tag" i]',
          )) {
            add(data.content, metaTags);
            if (metaTags.size >= 32) break;
          }
          if (metaTags.size) nicoTags = [...metaTags];
        }
      }
    }

    if (/^(?:www\.)?tiktok\.com$/.test(hostname) && /^\/@[^/]+\/(?:video|photo)\/\d+$/.test(page)) {
      single(
        '[data-e2e="browser-nickname"] time,[data-e2e="video-create-time"],[data-e2e="browse-video-create-time"]',
      );
      single('[data-e2e="browser-nickname"] > span:last-child');
    }
  }

  // 投稿の固定リンクに添えられた日時も候補にする。
  if (social) {
    for (const time of doc.querySelectorAll('a[href] time[datetime]')) {
      if (own(time) && pageKey(time.closest('a')?.getAttribute('href')) === page)
        add(time.getAttribute('datetime'));
    }
  }

  const status = /\/status\/(\d+)/.exec(doc.location.pathname);
  if (status && /(^|\.)(x|twitter)\.com$/i.test(doc.location.hostname)) {
    add(doc.querySelector('a[href$="/status/' + status[1] + '"] time[datetime]')?.getAttribute('datetime'));
  }

  // 公開日とアップロード日が別々にある場合は、先に集めた公開日を優先する。
  for (const value of uploads) add(value);

  return {
    url: href,
    title: datesOnly ? '' : (meta('meta[property="og:title" i]') || doc.title.trim()).slice(0, 2048),
    text: datesOnly
      ? ''
      : (
          meta('meta[name="description" i]') ||
          meta('meta[property="og:description" i]') ||
          meta('meta[name="twitter:description" i]')
        ).slice(0, 100000),
    ...(nicoAuthor && { nicoAuthor }),
    ...(nicoTags ? { nicoTags } : {}),
    ...(seigaThumbnails.size ? { seigaThumbnails: [...seigaThumbnails] } : {}),
    ...(dates.size ? { publicationDates: [...dates].slice(0, 16) } : {}),
  };
}

// 同じ URL を複数の端末で保存しても、同じブックマーク ID になるようにする。
export async function bookmarkId(url: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return 'web-' + Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
}

export function sitePermission(url: string) {
  const site = new URL(url);
  return { origins: [site.protocol + '//' + site.hostname + '/*'] };
}

export async function createBookmark(input: BookmarkDraft, preserveUrl = false): Promise<Bookmark> {
  const data = normalizeBookmark(input);
  const tags = normalizeTags(input.tags ?? []);
  if (!input.title?.trim()) data.title = fileLink(data.url)?.name ?? data.title;
  if (!preserveUrl) {
    const media = clipPost(data.url);
    if (media) {
      if (!input.title?.trim()) data.title = new URL(media.url).hostname;
      data.url = media.url;
    }
  }

  const now = new Date().toISOString();
  return {
    kind: 'bookmark',
    id: await bookmarkId(data.url),
    ...data,
    tags,
    savedAt: now,
    updatedAt: now,
  };
}

// 追跡用のパラメーターを除くのは関連付けのための照合時だけ。保存した URL は書き換えない。
function relationKey(value: string): string {
  const media = clipPost(value);
  if (media) return media.url;

  const url = new URL(value);
  // クエリがないURLでは、パラメーターの分解と組み立てを省く。末尾の空の ? だけは取り除く。
  if (!url.search && !value.includes('?')) return url.href;
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid)$/i.test(name)) url.searchParams.delete(name);
  }
  url.search = url.searchParams.toString();
  return url.href;
}

export function relatedItems(items: readonly Favorite[]): Map<string, Favorite[]> {
  const pages = new Map<string, Bookmark[]>();
  const links = new Map<string, Favorite[]>();

  function add<T>(map: Map<string, T[]>, key: string, value: T) {
    const group = map.get(key);
    if (group) group.push(value);
    else map.set(key, [value]);
  }

  // 保存済みのページを先に URL ごとにまとめ、投稿に含まれるリンクから引けるようにする。
  for (const item of items) {
    if (item.kind === 'bookmark' && !item.deletedAt && !item.trashedAt && !isNoteUrl(item.url))
      add(pages, relationKey(item.url), item);
  }
  if (!pages.size) return links;

  // 同じ投稿で何度リンクされても一度だけ、投稿とページの両方からたどれるようにする。
  for (const post of items) {
    if (post.kind === 'bookmark' || post.deletedAt || post.trashedAt) continue;
    for (const key of new Set(post.links.map(relationKey))) {
      for (const page of pages.get(key) ?? []) {
        add(links, page.id, post);
        add(links, post.id, page);
      }
    }
  }
  return links;
}
