import { mediaPost, youtubeVideoId } from './social';

type Video = { network: 'youtube' | 'niconico'; id: string };

function videoPage(pageUrl: string): Video | undefined {
  if (!/^https:\/\//i.test(pageUrl) || /[\\\p{Cc}]/u.test(pageUrl)) return;
  const id = youtubeVideoId(pageUrl);
  if (id) return { network: 'youtube', id };
  const post = mediaPost(pageUrl);
  if (post?.network === 'niconico') {
    const digits = post.url.match(/\d+$/)?.[0];
    if (digits) return { network: 'niconico', id: digits };
  }
}

export function isVideoPage(pageUrl: string): boolean {
  return !!videoPage(pageUrl);
}

// 空文字は自動の表紙を外した利用者の選択。取り込み・同期では DOM を参照しない。
export function normalizeVideoThumbnail(pageUrl: string, input: unknown): string | undefined {
  if (typeof input !== 'string') return;
  const video = videoPage(pageUrl);
  if (!video) return;
  return input === '' ? '' : videoThumbnail(pageUrl, { video, input });
}

// chrome.scripting が関数本体だけを転送する。保存済みURLの検査と同じ許可条件を使い、
// タブ側では実際に開いているURLと head だけを使う。IDからURLを合成しない。
export const readVideoThumbnail: (pageUrl: string) => string | undefined = videoThumbnail;

function videoThumbnail(pageUrl: string, saved?: { video: Video; input: string }): string | undefined {
  function matches(video: Video, image: string) {
    // URLの正規化より先に全文を検査し、署名・認証情報・別の動画の画像を残さない。
    if (image.length > 512 || /[\p{Cc}\\]/u.test(image)) return false;
    if (video.network === 'youtube') {
      const path =
        /^https:\/\/(?:i[1-4]?\.ytimg\.com|img\.youtube\.com)\/(vi|vi_webp)\/([\w-]{11})\/(?:(?:mq|hq|sd|maxres|oar)?default(?:_live)?|[0-3])\.(jpg|webp)$/.exec(
          image,
        );
      return !!path && path[2] === video.id && (path[1] === 'vi') === (path[3] === 'jpg');
    }
    const path =
      /^https:\/\/nicovideo\.cdn\.nimg\.jp\/thumbnails\/([1-9]\d{0,19})\/\1(?:\.\d{1,12})?(?:\.[SML])?$/.exec(
        image,
      ) ??
      /^https:\/\/img\.cdn\.nimg\.jp\/s\/nicovideo\/thumbnails\/([1-9]\d{0,19})\/\1(?:\.\d{1,12})?\.original\/(?:r1280x720|a960x540|r640x360|r320x180|r160x90)l$/.exec(
        image,
      );
    return path?.[1] === video.id;
  }

  if (saved) return matches(saved.video, saved.input) ? saved.input : undefined;
  if (typeof document === 'undefined' || document.location.href !== pageUrl || !document.head) return;
  const url = new URL(pageUrl);
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return;

  // 単独実行時は social.ts を参照できない。ページ遷移後に残る前の動画のメタタグを除く。
  let video: Video | undefined;
  if (/^(?:(?:www|music|m)\.)?youtube\.com$/.test(url.hostname) || url.hostname === 'youtu.be') {
    const ids = url.searchParams.getAll('v');
    const id =
      url.hostname === 'youtu.be'
        ? /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1]
        : url.pathname === '/watch' && ids.length === 1
          ? ids[0]
          : /^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
    if (id && /^[\w-]{11}$/.test(id)) video = { network: 'youtube', id };
  } else if (/^(?:(?:www|sp)\.)?nicovideo\.jp$/.test(url.hostname) || url.hostname === 'nico.ms') {
    const path = url.hostname === 'nico.ms' ? '/watch' + url.pathname : url.pathname;
    const id = /^\/watch\/(?:sm|so|nm)?([1-9]\d{0,19})\/?$/.exec(path)?.[1];
    if (id) video = { network: 'niconico', id };
  }
  if (!video) return;

  // 署名付きOGPなどを除外しても、後続の同じ動画の候補は調べる。
  const names = ['og:image', 'og:image:secure_url', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  const selectors = [
    ...names.map((name) => `meta[property="${name}" i], meta[name="${name}" i]`),
    'meta[itemprop~="thumbnailUrl" i], link[itemprop~="thumbnailUrl" i]',
    'meta[itemprop~="image" i]',
    'link[rel~="image_src" i]',
  ];
  for (const selector of selectors) {
    for (const element of document.head.querySelectorAll(selector)) {
      const image = element.getAttribute(element.localName === 'meta' ? 'content' : 'href')?.trim();
      if (image && matches(video, image)) return image;
    }
  }

  // OGPの画像が署名付きでも、同じページの動画情報に公開用URLがある場合がある。
  // JSONとして読むだけで実行しない。関連記事の一覧やプレーヤーの内部状態は使わない。
  for (const script of Array.from(
    document.head.querySelectorAll('script[type="application/ld+json" i]'),
  ).slice(0, 8)) {
    const text = script.textContent;
    if (!text || text.length > 131072) continue;
    try {
      const data = JSON.parse(text);
      const rows = Array.isArray(data) ? data : Array.isArray(data?.['@graph']) ? data['@graph'] : [data];
      for (const row of rows.slice(0, 32)) {
        if (row?.['@type'] !== 'VideoObject') continue;
        const images = Array.isArray(row.thumbnailUrl) ? row.thumbnailUrl : [row.thumbnailUrl];
        for (const src of images.slice(0, 8)) {
          if (typeof src === 'string' && matches(video, src)) return src;
        }
      }
    } catch {
      // 壊れた構造化データがあっても、次の候補を確認する。
    }
  }
}
