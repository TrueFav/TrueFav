import { csvRows } from '../../lib/csv-rows';
import { youtubeVideoId } from '../../lib/social';
import { youtubeUrls } from '../../lib/youtube';
import type { FeedItem } from '../social-feed';

const videoColumns = new Set([
  'videoid,playlistvideocreationtimestamp',
  'videoid,timeadded',
  '動画id,再生リストの動画の作成タイムスタンプ',
  '動画id,再生リスト動画の作成タイムスタンプ',
  '動画id,追加日時',
  '동영상id,재생목록동영상생성타임스탬프',
  '视频id,播放列表视频创建时间戳',
  '影片id,播放清單影片的建立時間戳記',
]);

function column(name: string) {
  return name.normalize('NFKC').replace(/\s/g, '').toLowerCase();
}

// Takeout の再生リストごとの動画 CSV だけを受け付ける。タイトルや URL 列は解釈しない。
export function takeoutVideos(csv: string): FeedItem[] {
  if (csv.length > 1_000_000 || /[\u0000\uFFFD]/.test(csv)) throw new SyntaxError();
  const rows = csvRows(csv, csv.startsWith('\uFEFF') ? 1 : 0);
  let header = rows.next().value;
  if (!header) throw new SyntaxError();

  // 旧形式では先頭に再生リストの概要が1件付く。概要の値は保存しない。
  if (['playlistid', '再生リストid', '재생목록id', '播放列表id', '播放清單id'].includes(column(header[0]))) {
    const metadata = rows.next().value;
    if (!metadata || metadata.length !== header.length) throw new SyntaxError();
    header = rows.next().value;
  }
  if (!header || header.length !== 2 || !videoColumns.has(header.map(column).join(',')))
    throw new SyntaxError();

  let count = 0;
  const items = new Map<string, FeedItem>();
  for (const row of rows) {
    if (++count > 2000 || row.length !== 2) throw new SyntaxError();
    const id = row[0].trim();
    const url = youtubeUrls(id)[0];
    const added = row[1].trim();
    if (
      id.length !== 11 ||
      youtubeVideoId(url) !== id ||
      !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d| UTC)?$/.test(added) ||
      !Number.isFinite(Date.parse(added))
    )
      throw new SyntaxError();
    items.set(id, { id, url });
  }
  if (!items.size) throw new SyntaxError();
  return [...items.values()];
}
