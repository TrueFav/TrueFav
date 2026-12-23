import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phixivCoverUrl } from '../src/integrations/phixiv/urls';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { normalizePixivWork, pixivPreviewUrls, pixivWorkFromPage } from '../src/lib/pixiv';
import { normalizePost } from '../src/lib/validation';
import { backupBlob, restoreBackup } from '../src/lib/backup';
import { fillSavedPixiv } from '../src/integrations/pixiv/revisit';
import { listPosts, markSynced, mergeRemote, saveBookmark } from '../src/lib/repository';
import { sharedCard } from '../src/lib/mcp-scope';

const path = 'img-master/img/2025/04/01/23/11/30/456_p0_master1200.jpg';
const direct = 'https://i.pximg.net/' + path;
const thumb = 'https://i.pximg.net/c/600x1200_90_webp/' + path;
const expected = 'https://www.phixiv.net/i/' + path;
const fallback = 'https://embed.pixiv.net/artwork.php?illust_id=456';

test('pixivは対応する作品の1枚目をphixivで全体表示し、失敗時は元の候補を順番に使う', () => {
  for (const url of [thumb, direct]) {
    assert.equal(phixivCoverUrl('456', url), expected);
    assert.deepEqual(pixivPreviewUrls('456', url), [url, fallback]);
  }
});

test('共有用ページのURLや署名、他作品、他ホスト、2枚目からphixivの画像URLを作らない', () => {
  for (const src of [
    undefined,
    fallback,
    thumb + '?private=1',
    direct + '#secret',
    direct.replace('456', '123'),
    thumb.replace('_p0', '_p1'),
    thumb.replace('2025/04/01', '2025/04/31'),
    direct.replace('.net/', '.net.example/'),
    expected,
  ]) {
    assert.equal(phixivCoverUrl('456', src), undefined);
    assert.equal(phixivCoverUrl('456', fallback, src), undefined);
    assert.equal(normalizePixivWork('https://www.pixiv.net/artworks/456', { coverSource: src }), undefined);
  }
  assert.equal(phixivCoverUrl('456/1', direct), undefined);
});

test('同じ作品の正方形メタ画像や旧カードの画像からも表紙を補い、通常の候補は変えない', () => {
  const square = thumb.replace('600x1200_90_webp', '250x250_80_a2').replace('_master1200', '_square1200');
  const url = 'https://www.pixiv.net/artworks/456';
  assert.deepEqual(pixivWorkFromPage(url, { previews: [square, fallback] }), {
    previewUrl: fallback,
    coverSource: square,
  });
  assert.equal(phixivCoverUrl('456', fallback, square), expected);
  assert.deepEqual(pixivPreviewUrls('456', fallback), [fallback]);
  for (const other of [
    square + '?sig=1',
    square.replace('456', '455'),
    square.replace('_p0', '_p2'),
    square.replace('/04/01', '/02/30'),
    square.replace('pximg.net', 'pximg.net.example'),
  ]) {
    assert.equal(phixivCoverUrl('456', fallback, other), undefined);
  }
});

test('複数のメタ画像に有効なパスがあれば、オフの候補を変えずにオンの表紙に使う', () => {
  const url = 'https://www.pixiv.net/artworks/456';
  const work = pixivWorkFromPage(url, { previews: [fallback, thumb] });
  assert.deepEqual(work, { previewUrl: fallback, coverSource: thumb });
  assert.deepEqual(pixivPreviewUrls('456', fallback), [fallback]);
  assert.equal(phixivCoverUrl('456', fallback, thumb), expected);
  assert.deepEqual(normalizePixivWork(url, { coverCleared: true }, thumb), { coverCleared: true });
  assert.deepEqual(normalizePixivWork(url, undefined, thumb), { coverSource: thumb });
});

async function resetMemory() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

test('新しい画像情報は再訪・同期・バックアップ復元で維持し、古いデータと共存しAI共有には含めない', async () => {
  const url = 'https://www.pixiv.net/artworks/456';
  await resetMemory();
  const old = await saveBookmark({ url, title: '景色', text: '', pixiv: { previewUrl: fallback } });
  await markSynced(old.id, old.updatedAt);
  await fillSavedPixiv(url, async () => ({ previewUrl: fallback, coverSource: thumb }));
  const [updated] = await listPosts();
  assert.ok(updated.kind === 'bookmark');
  assert.equal(updated.pixiv?.coverSource, thumb);
  const remote = normalizePost({ ...old, updatedAt: '2097-06-02T00:00:00.000Z', pageImage: direct });
  assert.equal(await mergeRemote(remote), true);
  const { file } = await backupBlob();
  await resetMemory();
  await restoreBackup(file);
  const [restored] = await listPosts();
  assert.ok(restored.kind === 'bookmark');
  assert.deepEqual(restored.pixiv, { previewUrl: fallback, coverSource: direct });
  assert.equal(restored.pageImage, undefined);
  assert.doesNotMatch(
    JSON.stringify(sharedCard(restored, { images: true, memos: true })),
    /pximg|embed\.pixiv|coverSource/,
  );
});
