import { captureAdapters } from '../integrations/capture';
import { firstPublication } from '../lib/publication';
import { socialLink, type SocialNetwork } from '../lib/social';

const unrelated =
  'blockquote,aside,[aria-hidden="true"],[hidden],.updated,[itemprop="dateModified"],' +
  '[data-comment-id],[data-e2e*="comment" i],[data-testid*="comment" i],[aria-label="Comments" i],[aria-label="コメント"],' +
  '[data-testid="quotePost"],[data-testid="quoted-post"],.quoted-status,.status__quote,.status__content,.comment,.comments';

// 一覧ページの head にある日付は個別の投稿日時とは限らない。
// 操作したカードに公開日時がなければ、その投稿への固定リンクにある日付を優先する。
export function cardPublication(element: Element, url: string, network?: SocialNetwork) {
  const selector = network && captureAdapters[network]?.cardSelector;
  const card = selector && element.closest(selector);
  if (!card || !selector) return;

  const origin = card.ownerDocument.location.origin;
  const matches = (href: string) => socialLink(origin, href, network) === url;
  const stamp = firstPublication([card.getAttribute('data-published-at')]);
  if (stamp) return stamp;

  const linked = new Set<string>(),
    other = new Set<string>();
  const fields =
    'time,[itemprop="datePublished"],[data-e2e="video-create-time"],[data-e2e="browse-video-create-time"],a[aria-label][href],a[title][href]';

  for (const field of card.querySelectorAll(fields)) {
    if (field.closest(selector) !== card || field.closest(unrelated)) continue;
    const a = field.closest<HTMLAnchorElement>('a[href]');
    if (a && !matches(a.href)) continue;
    if (field === a && field.querySelector('time[datetime]')) continue;
    const list = field.closest('li,[role="listitem"]');
    if (!a && list && card.contains(list)) continue;

    const date = firstPublication([
      field.getAttribute('datetime'),
      field.getAttribute('ts'),
      field.getAttribute('content'),
      field.getAttribute('title'),
      field.getAttribute('aria-label'),
      field.tagName === 'A' ? '' : field.textContent,
    ]);
    if (date) (a ? linked : other).add(date);
  }

  // 同じ優先度の候補が複数の日付を示す場合、投稿日時は未確定のままにする。
  const dates = linked.size ? linked : other;
  if (dates.size === 1) return [...dates][0];
}
