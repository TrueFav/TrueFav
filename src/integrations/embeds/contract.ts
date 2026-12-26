export type EmbedTarget = {
  network:
    | 'x'
    | 'youtube'
    | 'niconico'
    | 'threads'
    | 'reddit'
    | 'bluesky'
    | 'misskey'
    | 'mastodon'
    | 'tiktok'
    | 'instagram';
  url: string;
  mode: 'frame' | 'widget' | 'external';
  src?: string;
  video?: boolean;
};

export function validEmbedUrl(href: string): boolean {
  if (!/^https:\/\/[^/@?#\\:\s]+\/[^\u0000-\u0020\u007f\\]*$/i.test(href) || href.length > 4096) return false;
  try {
    const url = new URL(href);
    return Boolean(
      url.hostname &&
      !url.username &&
      !url.password &&
      !url.port &&
      !/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(href.split(/[?#]/, 1)[0]),
    );
  } catch {
    return false;
  }
}
