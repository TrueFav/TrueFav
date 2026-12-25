import { instanceOrigin, mastodonStatus } from '../../lib/social';
import { api, field, type PublicPost } from '../public-api';

export async function verifyMastodon(origin: string): Promise<boolean> {
  if (instanceOrigin(origin, 'mastodon') !== origin) return false;

  try {
    const info = await api(origin + '/api/v2/instance', AbortSignal.timeout(6000));
    return (
      info?.domain === new URL(origin).hostname && !!field(info.version) && !!info.configuration?.statuses
    );
  } catch {
    return false;
  }
}

// 拡張のサービスワーカーでは DOMParser を使えないため、HTML から文字列を取り出す。
// リンク内の文字も残し、画面上で短縮された URL の省略部分も拾う。
export function statusText(html: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  let hidden = '';
  return html
    .replace(/<[^<>]*>|[^<]+|</g, (part) => {
      if (hidden) {
        if (part.toLowerCase() === '</' + hidden + '>') hidden = '';
        return '';
      }
      if (!part.startsWith('<') || part === '<') return part;
      hidden = /^<(script|style)\b/i.exec(part)?.[1].toLowerCase() ?? '';
      return /^<br\b|^<\/(?:p|li|blockquote)>/i.test(part) ? '\n' : '';
    })
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (raw, key: string) => {
      if (!key.startsWith('#')) return entities[key.toLowerCase()] ?? raw;
      const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : raw;
    })
    .trim();
}

export async function readMastodon(url: URL, signal: AbortSignal): Promise<PublicPost | undefined> {
  const status = mastodonStatus(url.pathname);
  if (!status) return;

  const data = await api(url.origin + '/api/v1/statuses/' + status.id, signal);
  if (
    data?.id !== status.id ||
    !['public', 'unlisted'].includes(data.visibility) ||
    data.reblog ||
    typeof data.content !== 'string' ||
    data.content.length > 300000
  )
    return;

  const acct = field(data.account?.acct, 253);
  if (!acct || acct.toLowerCase() !== status.account.toLowerCase()) return;
  const handle = acct.includes('@') ? acct : acct + '@' + url.hostname;

  return {
    author: { name: field(data.account.display_name) || acct, handle },
    text: [field(data.spoiler_text, 5000), statusText(data.content)]
      .filter(Boolean)
      .join('\n')
      .slice(0, 100000),
    postedAt: field(data.created_at, 64),
  };
}
