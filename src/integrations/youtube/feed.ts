import { youtubeUrls } from '../../lib/youtube';
import { checkCursor, entry, rows } from '../feed-data';
import type { FeedAdapter } from '../social-feed';

function videoId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{11}$/.test(value);
}

export const youtubeFeed: FeedAdapter = {
  site: 'youtube',
  kinds: ['likes', 'playlist'],
  defaultOrigin: 'https://www.googleapis.com',
  async page({ playlist }, cursor, read, limit) {
    const paging = { maxResults: limit, ...(cursor && { pageToken: cursor }) };
    const videos = '/youtube/v3/videos';
    const fields = 'items(id,status/privacyStatus,snippet/title)';
    const first = playlist
      ? await read('/youtube/v3/playlistItems', {
          ...paging,
          part: 'contentDetails',
          fields: 'nextPageToken,items(contentDetails/videoId)',
          playlistId: playlist,
        })
      : await read(videos, {
          ...paging,
          part: 'id,status,snippet',
          fields: 'nextPageToken,' + fields,
          myRating: 'like',
        });
    const data = entry(first.data);
    const page = rows(data.items, limit);
    const next = checkCursor(data.nextPageToken);

    // リストの公開範囲だけでは動画の公開範囲を判定できない。動画ごとの状態を一括確認する。
    let ids: string[];
    let details = page;
    if (playlist) {
      ids = page.map((row) => entry(row.contentDetails).videoId).filter(videoId);
      if (ids.length) {
        const result = await read(videos, { part: 'id,status,snippet', fields, id: ids.join(',') });
        details = rows(entry(result.data).items, limit);
      }
    } else {
      ids = page.map((row) => row.id).filter(videoId);
    }

    const visible = new Map<string, string>();
    for (const video of details) {
      if (!videoId(video.id) || entry(video.status).privacyStatus !== 'public') continue;
      const title = entry(video.snippet).title;
      visible.set(video.id, typeof title === 'string' ? title.trim().slice(0, 160) : '');
    }
    const items = [...new Set(ids)]
      .filter((id) => visible.has(id))
      .map((id) => ({
        id,
        url: youtubeUrls(id)[0],
        title: visible.get(id),
      }));
    return { items, cursor: next };
  },
};
