export const ARTICLE_LIMIT = 50_000;

export interface ArticleText {
  text: string;
  truncated: boolean;
}

// この関数だけが拡張からページに渡されるため、処理に必要な値は引数か関数内で用意する。
// 保存するのは利用者が選んだ記事だけ。ページ全体や埋め込みデータを代わりに使わない。
export function extractArticle(
  limit: number,
  source: Document | DocumentFragment | string = document,
  pageUrl?: string,
): (ArticleText & { url: string }) | null {
  const doc = typeof source === 'string' ? document : source;
  // 取得したHTMLはtemplateの中で解析する。端末側の画面URLを記事のURLとして扱わない。
  const live = 'location' in doc ? doc : undefined;
  const url = live?.location?.href ?? pageUrl;
  if (!url) return null;
  if (
    /(^|\.)(?:(?:facebook|instagram|reddit)\.com|redd\.it|instagr\.am|threads\.(?:com|net)|fb\.(?:com|me|watch))\.?$/i.test(
      new URL(url).hostname,
    )
  )
    return null;

  if (typeof source === 'string' || !live) {
    if (typeof source === 'string' && (url !== source || live?.readyState !== 'complete')) return null;

    // 同じ URL でも、ログイン画面やエラーページを新しい記事本文として保存しない。
    if (
      /^(?:ログイン|サインイン|ページが見つかりません|アクセス拒否|sign in|log in|access denied|not found|40[134]|50[0234])(?:\s|$|[|｜:：-])/i.test(
        (live?.title ?? doc.querySelector('title')?.textContent ?? '').trim(),
      )
    )
      return null;

    if (
      Array.from(
        doc.querySelectorAll('input[type="password"], [data-paywall], .paywall, article[aria-busy="true"]'),
      ).some((el) => !live || el.getClientRects().length)
    )
      return null;
  }

  // 記事の中に入り込むメニューや広告などは、本文を集める前に除外する。
  const ignore = [
    'nav',
    'aside',
    'header',
    'footer',
    'dialog',
    'form',
    'button',
    'input',
    'textarea',
    'select',
    'script',
    'style',
    'template',
    'noscript',
    'iframe',
    'canvas',
    'svg',
    'video',
    'audio',
    '[hidden]',
    '[inert]',
    '[aria-hidden="true"]',
    '[contenteditable]:not([contenteditable="false"])',
    '[role="navigation"]',
    '[role="banner"]',
    '[role="contentinfo"]',
    '[role="complementary"]',
    '[role="dialog"]',
    '[role="button"]',
    '[role="menu"]',
    '[role="search"]',
    '[role="form"]',
    '[itemprop~="comment"]',
    '[data-testid="tweet"]',
    '[data-ad-slot]',
  ].join(',');

  const noise =
    /(?:^|[\s_-])(?:comments?|replies|related|recommend(?:ed|ations?)?|suggested|ads?|advert(?:isement|ising)?|sponsored|promos?|share|sharing|social|sns|sidebar|breadcrumbs?|toc|menu|navigation|pagination|newsletter|subscription|paywall|cookie|footers?|author-bio|sr-only|visually-hidden)(?:$|[\s_-])/i;
  const blocked = (el: Element) => {
    const names = (el.id + ' ' + (el.getAttribute('class') ?? '')).replace(/([a-z])([A-Z])/g, '$1-$2');
    if (el.matches(ignore) || noise.test(names)) return true;

    const style = live?.defaultView?.getComputedStyle(el) ?? (el as HTMLElement).style;
    return (
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.contentVisibility === 'hidden' ||
      style?.opacity === '0'
    );
  };

  const eligible = (el: Element) => {
    for (let parent: Element | null = el; parent; parent = parent.parentElement)
      if (blocked(parent)) return false;
    return true;
  };

  // 記事全体よりも、本文の位置を明示した要素を優先する。著者欄や関連記事を巻き込まないため。
  const articleSelector = 'article, [role="article"]';
  const roots = [
    '.note-common-styles__textnote-body, .o-noteContentText__body, [itemprop~="articleBody" i]',
    '.entry-content, .post-content, .article-body, .article-content, .post-body, .entry-body, .markdown-body',
    articleSelector,
  ];

  let root: Element | undefined;
  for (const selector of roots) {
    const nodes = doc.querySelectorAll(selector);
    if (nodes.length > 30) return null;
    const candidates = Array.from(nodes).filter(eligible);
    if (!candidates.length) continue;

    // 独立した記事が複数並ぶページは一覧とみなし、1件の記事としては保存しない。
    if (candidates.some((el) => !candidates[0].contains(el))) return null;
    root = candidates[0];

    // 内側の article は返信の可能性がある。本文専用の要素が入れ子の場合だけ、最も内側を使う。
    const inner = candidates[candidates.length - 1];
    if (selector !== articleSelector && candidates.every((el) => el.contains(inner))) root = inner;
    break;
  }

  // 本文の枠が見つからない場合は、記事と明示されたページの段落などに範囲を絞る。
  const paragraphsOnly = !root;
  if (!root) {
    if (!doc.querySelector('meta[property="og:type" i][content="article" i]')) return null;
    const main = doc.querySelectorAll('main, [role="main"]');
    if (main.length !== 1 || !eligible(main[0])) return null;
    root = main[0];
  }

  // 大きなページで処理が長引かないよう、集める文字数のほかに、調べる要素の数と深さにも上限を設ける。
  const block = /^(?:P|DIV|SECTION|H[1-6]|PRE|BLOCKQUOTE|LI|BR|FIGCAPTION|TD|TH|DT|DD|TR|HR)$/;
  let remaining = limit * 4,
    visits = 12_000,
    size = 0,
    linked = 0,
    truncated = false;
  const pieces: string[] = [];
  let separate = false;

  function walk(node: Node, inLink: boolean, inText: boolean, depth: number) {
    if (truncated) return;
    if (--visits < 0 || depth > 100 || remaining <= 0) {
      truncated = true;
      return;
    }

    if (node.nodeType === 3 && inText) {
      const raw = (node as Text).data;
      const value = raw.slice(0, remaining).replace(/\s+/g, ' ');
      if (raw.length > remaining) truncated = true;
      remaining -= raw.length;
      if (!value.trim()) {
        if (value) separate = true;
        return;
      }

      const space = size && (separate || value.startsWith(' ')) ? ' ' : '';
      const part = space + value.trim();
      pieces.push(part.slice(0, limit - size));
      if (inLink) linked += Math.min(part.length, limit - size);
      size += part.length;
      if (size > limit) truncated = true;
      separate = value.endsWith(' ');
      return;
    }

    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el !== root && (el.matches(articleSelector) || blocked(el))) return;

    const tag = el.tagName;
    const split = block.test(tag);
    if (split) separate = true;
    const prose = inText || /^(?:P|H[2-6]|BLOCKQUOTE|PRE|LI)$/.test(tag);
    for (let child = el.firstChild; child && !truncated; child = child.nextSibling) {
      walk(child, inLink || tag === 'A', prose, depth + 1);
    }
    if (split) separate = true;
  }

  walk(root, false, !paragraphsOnly, 0);
  const text = pieces
    .join('')
    .trim()
    .replace(/[\uD800-\uDBFF]$/, '');

  // 大半がリンクのページは、記事よりもリンク集の可能性が高い。
  if (!text || linked > text.length * 0.55) return null;
  return { url, text, truncated };
}
