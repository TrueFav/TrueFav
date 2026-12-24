import { encodeBody } from './article-sync';
import { articleSnapshot, readArticleForSync } from './article-store';
import { profileArticleRow } from './profile-articles';
import { libraryDatabase } from './profile-context';
import type { Profile } from './profiles';
import { profileSnapshot, profileSyncBytes } from './profile-usage';
import { scanRecords } from './record-scan';
import { readPinState } from './pins';

const encoder = new TextEncoder();
const jsonSize = (item: unknown) => encoder.encode(JSON.stringify(item)).byteLength;
type Article = NonNullable<ReturnType<typeof profileArticleRow>>;

// 圧縮済みなら展開も再圧縮も不要。Base64はJSONの文字列としてエスケープされない。
async function articleBytes(row: Article) {
  if (row.digest === null) return jsonSize(row);
  const content = await readArticleForSync(row.id);
  if (!content || content.index.id !== row.id) throw new Error('Missing article');
  const { body, index } = content;
  const length =
    typeof body === 'string' ? (await encodeBody(body)).length : Math.ceil(body.byteLength / 3) * 4;
  return jsonSize({ ...row, truncated: index.truncated, gzip: '' }) + length;
}

// 送信用ファイル全体を複製せず、画像を含むカードは小分けに読む。計測以外の用途には使わない。
export async function measureProfileSync(profile: Profile, visible: () => boolean) {
  const versions = await articleSnapshot();
  let bytes = jsonSize(profileSnapshot(profile, [], [], await readPinState()));
  let posts = 0;
  const articles: Article[] = [];
  const store = (await libraryDatabase()).transaction('posts').objectStore('posts');
  await scanRecords(store, (post) => {
    if (!visible()) throw new Error('Profile closed');
    bytes += jsonSize(post);
    posts++;
    const article = profileArticleRow(post, versions);
    if (article) articles.push(article);
  });

  for (let i = 0; i < articles.length; i += 12) {
    if (!visible()) throw new Error('Profile closed');
    const lengths = await Promise.all(articles.slice(i, i + 12).map(articleBytes));
    for (const length of lengths) bytes += length;
  }
  // 空配列の [] は計上済み。各配列内の要素を区切るカンマだけを足す。
  bytes += Math.max(0, posts - 1) + Math.max(0, articles.length - 1);
  return profileSyncBytes(profile, bytes);
}
