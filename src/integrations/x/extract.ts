import type { CapturedPost, MediaItem, TextLink } from '../../lib/types';

export const TWEET = '[data-testid="tweet"],article,[role="article"]';
const QUOTE = '[data-testid="quoteTweet"], [data-testid="quotedTweet"], [data-testid="card.wrapper"]';

/** X では引用投稿が同じ記事要素の中に入る場合がある。引用に属する要素は除外する。 */
export function isPrimaryElement(element: Element, article: Element): boolean {
  if (element.closest(TWEET) !== article || article.closest(QUOTE)) return false;

  let parent: Element | null = element;
  while (parent && parent !== article) {
    if (parent.matches(QUOTE)) return false;
    if (
      parent.getAttribute('role') === 'link' &&
      (parent.querySelector('[data-testid="User-Name"]') ||
        (!parent.matches('a[href]') && parent.querySelector('time,[role="group"],a[href*="/status/"]')))
    )
      return false;
    parent = parent.parentElement;
  }
  return true;
}

export function primaryElements<T extends Element = Element>(article: Element, selector: string): T[] {
  return Array.from(article.querySelectorAll<T>(selector)).filter((element) =>
    isPrimaryElement(element, article),
  );
}

export function safeWebURL(value: string | null | undefined, base = 'https://x.com'): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, base);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function xPath(value: string | null) {
  const urlValue = safeWebURL(value);
  if (!urlValue) return;
  const url = new URL(urlValue);
  if (!/^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/.test(url.hostname) || url.port) return;
  return url.pathname;
}

// /i/status/… や /i/web/status/… の「i」を投稿者として保存しない。
// 投稿者欄のプロフィールが一人に絞れるときだけ補う。本文のメンションは使わない。
function profileHandle(article: Element) {
  const handles = new Map<string, string>();
  for (const link of primaryElements(article, '[data-testid="User-Name"] a[href]')) {
    const handle = xPath(link.getAttribute('href'))?.match(/^\/(\w{1,15})\/?$/)?.[1];
    if (handle && handle.toLowerCase() !== 'i') handles.set(handle.toLowerCase(), handle);
  }
  if (handles.size === 1) return [...handles.values()][0];
}

function statusParts(value: string | null, article: Element) {
  const match = xPath(value)?.match(/^\/(i\/web|\w{1,15})\/status\/(\d{1,25})(?:\/|$)/);
  if (!match) return;
  const handle = /^(i|i\/web)$/i.test(match[1]) ? profileHandle(article) : match[1];
  return handle ? { handle, id: match[2] } : undefined;
}

function destination(link: Element): string | undefined {
  const href = safeWebURL(link.getAttribute('href')?.trim());
  if (!href || new URL(href).hostname !== 't.co') return href;

  // 短縮 URL の展開先がページにある場合だけ使う。保存時にリンク先にはアクセスしない。
  for (const attr of ['data-expanded-url', 'title']) {
    const raw = link.getAttribute(attr)?.trim();
    if (raw && /^https?:\/\//i.test(raw) && !/(?:…|\.\.\.)$/.test(raw)) {
      const expanded = safeWebURL(raw);
      if (expanded) return expanded;
    }
  }
  return href;
}

function readText(root: Element, textLinks?: TextLink[]): string {
  let text = '';

  function visit(node: Node, inLink = false) {
    if (node.nodeType === 3) {
      text += node.textContent ?? '';
      return;
    }

    if (node.nodeType !== 1) return;
    const element = node as Element;

    // X がリンクの前後に配置する、画面上は見えない文字列を除く。
    if (inLink) {
      const style = element.ownerDocument.defaultView?.getComputedStyle(element);
      if (
        element.hasAttribute('hidden') ||
        style?.display === 'none' ||
        style?.visibility === 'hidden' ||
        style?.fontSize === '0px'
      )
        return;
    }

    if (element.tagName === 'BR') {
      text += '\n';
      return;
    }
    if (element.tagName === 'IMG') {
      text += element.getAttribute('alt') ?? '';
      return;
    }

    // 短縮表示されたリンクも元の URL で開けるよう、表示文字の範囲とリンク先を対にする。
    const url = textLinks && element.tagName === 'A' ? destination(element) : undefined;
    const start = text.length;
    for (const child of node.childNodes) visit(child, inLink || !!url);
    if (url) textLinks?.push({ start, end: text.length, url });
  }

  visit(root);

  // 先頭の空白を取り除いた分だけ、本文内のリンクの開始・終了位置をずらす。
  const trimmed = text.trimStart();
  const offset = text.length - trimmed.length;
  text = trimmed.trimEnd();
  for (const link of textLinks ?? []) {
    link.start = Math.max(0, link.start - offset);
    link.end = Math.min(text.length, link.end - offset);
  }
  return text;
}

// タイムライン全体もグループになっていることがある。投稿内部の要素だけを除外する。
export function insidePostSection(node: Element, article: Element, selector: string) {
  const parent = node.closest(selector);
  return parent !== null && parent !== article && article.contains(parent);
}

// 投稿欄の識別子がない形式では、引用や本文のリンクを投稿者の根拠にしない。
function authorLinks(article: Element, handle: string) {
  return primaryElements<HTMLAnchorElement>(article, 'a[href]').filter((link) => {
    if (
      insidePostSection(
        link,
        article,
        '[role="group"],[role="toolbar"],[role="menu"],[data-testid="tweetText"],[dir="auto"][lang]',
      )
    )
      return false;
    const path = xPath(link.getAttribute('href'));
    return path?.replace(/\/$/, '').toLowerCase() === '/' + handle.toLowerCase();
  });
}

export function hasTweetMarkers(article: Element) {
  return (
    article.matches('[data-testid="tweet"]') || !!primaryElements(article, '[data-testid="User-Name"]').length
  );
}

function postWrapper(article: Element) {
  if (article.hasAttribute('data-href')) return article;
  const parent = article.parentElement?.closest(TWEET);
  if (parent?.matches('[role="article"][data-href]')) return parent;
}

// 詳細画面では現在ページのリンク、一覧では投稿枠の data-href と一致する
// リンクに日時が直接書かれる。本文や引用、閲覧数・写真のリンクは採用しない。
function linkedIdentity(article: Element, times: HTMLTimeElement[], wrapper?: Element) {
  const excluded =
    '[role="group"],[role="toolbar"],[role="menu"],[dir="auto"][lang],[data-testid="tweetText"],[aria-hidden="true"],[hidden]';
  const stamps = times.filter((time) => !insidePostSection(time, article, excluded));
  if (stamps.length > 1) return;
  const time = stamps.length ? stamps[0] : undefined;
  const canonical = (value: string | null) => {
    const path = xPath(value);
    if (path && /^\/\w{1,15}\/status\/\d{1,25}\/?$/.test(path)) return path.replace(/\/$/, '');
  };
  const claimed = wrapper && canonical(wrapper.getAttribute('data-href'));
  if (wrapper && !claimed) return;

  let path: string | undefined;
  if (time) {
    path = canonical(time.closest('a[href]')?.getAttribute('href') ?? null);
  } else {
    for (const link of primaryElements(article, 'a[href*="/status/"]')) {
      if (insidePostSection(link, article, excluded) || !link.textContent?.trim()) continue;
      const candidate = canonical(link.getAttribute('href'));
      if (!candidate) continue;
      if (!claimed && !link.matches('[aria-current="page"],[aria-current="true"],[data-status="active"]'))
        continue;
      if (path && path !== candidate) return;
      path = candidate;
    }
  }
  if (!path || (claimed && claimed.toLowerCase() !== path.toLowerCase())) return;
  const identity = statusParts(path, article);
  if (!identity || !authorLinks(article, identity.handle).length) return;
  return { ...identity, time };
}

// 投稿日時のリンクを優先し、見つからなければ投稿者欄のリンクから投稿 ID を読む。
export function postIdentity(article: Element) {
  const times = primaryElements<HTMLTimeElement>(article, 'time').filter(
    (time) =>
      !insidePostSection(
        time,
        article,
        '[data-testid="tweetText"],[dir="auto"][lang],[role="menu"],[role="toolbar"],[aria-hidden="true"],[hidden]',
      ),
  );
  const wrapper = postWrapper(article);
  if (wrapper || !hasTweetMarkers(article)) return linkedIdentity(article, times, wrapper);

  // 旧表示の識別子が一部残っても、最初のリンクだけで決めず、投稿者欄と時刻の一致を確認する。
  let match: { handle: string; id: string; time: HTMLTimeElement | undefined } | undefined;
  const links = primaryElements(article, '[data-testid="User-Name"] a[href*="/status/"]');
  for (const time of times) {
    const anchor = time.closest('a[href]');
    if (anchor && !links.includes(anchor)) links.push(anchor);
  }
  for (const link of links) {
    if (
      insidePostSection(
        link,
        article,
        '[aria-hidden="true"],[hidden],[role="menu"],[data-testid="tweetText"]',
      )
    )
      continue;
    const identity = statusParts(link.getAttribute('href'), article);
    if (!identity) continue;
    if (match && (match.id !== identity.id || match.handle.toLowerCase() !== identity.handle.toLowerCase()))
      return;
    match = { ...identity, time: times.find((time) => link.contains(time)) ?? match?.time };
  }
  if (match) return match;
  if (!times.length) return linkedIdentity(article, times);

  // 時刻がリンクになっていないときは、同じ投稿者の写真・動画の固有リンクで照合する。
  // ページ全体のURLは、返信やおすすめの投稿にも同じ値となるので使わない。
  const handle = profileHandle(article);
  if (!handle || times.length !== 1 || times[0].closest('a[href]')) return;
  let id: string | undefined;
  for (const link of primaryElements(article, 'a[href*="/status/"]')) {
    if (link.closest('[data-testid="tweetText"]')) continue;
    const media = '[data-testid="tweetPhoto"],[data-testid="videoPlayer"],[data-testid="videoComponent"]';
    if (!link.closest(media) && !link.querySelector(media)) continue;
    const href = link.getAttribute('href');
    if (!/\/status\/\d+\/(?:photo|video)\/[1-9]\d*\/?$/.test(xPath(href) ?? '')) continue;
    const identity = statusParts(href, article);
    if (!identity || identity.handle.toLowerCase() !== handle.toLowerCase() || (id && id !== identity.id))
      return;
    id = identity.id;
  }
  if (id) return { handle, id, time: times[0] };
}

function readAuthor(article: Element, handle: string) {
  const nameGroup = primaryElements(article, '[data-testid="User-Name"]')[0];
  const fallback = nameGroup ? [] : authorLinks(article, handle);
  const profileLinks = nameGroup
    ? Array.from(nameGroup.querySelectorAll<HTMLAnchorElement>('a[href]'))
    : fallback.filter((link) => !link.querySelector('img') && link.textContent?.trim());
  const profileLink = profileLinks.find((link) => {
    const raw = safeWebURL(link.getAttribute('href'));
    return raw && new URL(raw).pathname.toLowerCase() === `/${handle.toLowerCase()}`;
  });
  const authorName = profileLink ? readText(profileLink) : handle;

  const avatar =
    primaryElements<HTMLImageElement>(
      article,
      '[data-testid="Tweet-User-Avatar"] img, [data-testid^="UserAvatar-Container"] img',
    )[0] ??
    fallback.flatMap((link) =>
      Array.from(
        link.querySelectorAll<HTMLImageElement>('img[src^="https://pbs.twimg.com/profile_images/"]'),
      ),
    )[0];
  const avatarUrl = safeWebURL(avatar?.getAttribute('src'));
  return { name: authorName || handle, handle, ...(avatarUrl ? { avatarUrl } : {}) };
}

function readPostText(article: Element) {
  let textElement: Element | undefined = primaryElements(article, '[data-testid="tweetText"]')[0];
  if (!textElement) {
    const blocks = primaryElements(article, '[dir="auto"][lang]').filter(
      (node) =>
        !insidePostSection(
          node,
          article,
          'a,button,[role="button"],[role="group"],[role="toolbar"],[role="menu"],[data-testid="User-Name"]',
        ) && !node.querySelector('time,button'),
    );
    if (blocks.length === 1) textElement = blocks[0];
  }
  const anchors: TextLink[] = [];
  const text = textElement ? readText(textElement, anchors) : '';
  const links = anchors.map((link) => link.url);
  const textLinks = anchors.filter((link) => link.start < link.end);

  // 記事の URL がリンクカードにしかない投稿もある。引用投稿内のカードは除外する。
  for (const card of article.querySelectorAll('[data-testid="card.wrapper"]')) {
    if (
      !card.parentElement ||
      !isPrimaryElement(card.parentElement, article) ||
      card.querySelector('[data-testid="User-Name"]')
    )
      continue;

    const anchor =
      card.closest<HTMLAnchorElement>('a[href]') ?? card.querySelector<HTMLAnchorElement>('a[href]');
    const url = anchor && article.contains(anchor) && destination(anchor);
    if (url) links.push(url);
  }

  return {
    text,
    links: [
      ...new Set(
        links.filter((url) => !/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:hashtag|search)\//.test(url)),
      ),
    ],
    textLinks: textLinks.length ? textLinks : undefined,
  };
}

function readMedia(article: Element, postUrl: string): MediaItem[] {
  const media: MediaItem[] = [];

  for (const video of primaryElements<HTMLVideoElement>(article, 'video')) {
    // 動画の一時 URL は後で開けないため、投稿へのリンクとプレビュー画像を保存する。
    const previewUrl = safeWebURL(video.getAttribute('poster'));
    media.push({ type: 'video', url: postUrl, ...(previewUrl ? { previewUrl } : {}) });
  }

  // 動画の再生前は video 要素がなく、プレビュー画像だけの場合がある。
  if (!media.length) {
    const videoPlayer = primaryElements(
      article,
      '[data-testid="videoPlayer"], [data-testid="videoComponent"]',
    )[0];
    if (videoPlayer) {
      const previewUrl = safeWebURL(videoPlayer.querySelector('img')?.getAttribute('src'));
      media.push({ type: 'video', url: postUrl, ...(previewUrl ? { previewUrl } : {}) });
    }
  }

  for (const image of primaryElements<HTMLImageElement>(article, '[data-testid="tweetPhoto"] img')) {
    if (image.closest('[data-testid="videoPlayer"], [data-testid="videoComponent"]')) continue;
    const url = safeWebURL(image.getAttribute('src'));
    if (url && !media.some((item) => item.url === url)) media.push({ type: 'image', url });
  }
  // 新しい表示では投稿自身の写真リンクと照合できる画像だけを補う。
  if (!hasTweetMarkers(article)) {
    const postPath = new URL(postUrl).pathname.toLowerCase();
    for (const image of primaryElements(
      article,
      'a[href*="/photo/"] img[src^="https://pbs.twimg.com/media/"]',
    )) {
      const path = xPath(image.closest('a')?.getAttribute('href') ?? null);
      const owner = path?.match(/^(\/\w+\/status\/\d+)\/photo\/[1-9]\d*\/?$/)?.[1];
      if (owner?.toLowerCase() !== postPath) continue;
      const url = safeWebURL(image.getAttribute('src'));
      if (url && !media.some((item) => item.url === url)) media.push({ type: 'image', url });
    }
  }
  return media;
}

export function extractPost(article: Element, source: 'like' | 'bookmark' = 'like'): CapturedPost | null {
  const identity = postIdentity(article);
  if (!identity) return null;

  const url = `https://x.com/${identity.handle}/status/${identity.id}`;
  const author = readAuthor(article, identity.handle);
  const { text, links, textLinks } = readPostText(article);
  const media = readMedia(article, url);
  const date = identity.time?.getAttribute('datetime');
  const postedAt = date && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : null;

  return {
    kind: 'post',
    id: identity.id,
    text,
    author,
    url,
    postedAt,
    media,
    links,
    ...(textLinks ? { textLinks } : {}),
    source,
  };
}
