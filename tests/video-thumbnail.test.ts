import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { buildSync } from 'esbuild';
import { Window } from 'happy-dom';
import { normalizePageImage, pageImageTarget } from '../src/lib/page-image';
import { isVideoPage, normalizeVideoThumbnail, type readVideoThumbnail } from '../src/lib/video-thumbnail';

const id = 'aBcd_1234-5';
const youtube = 'https://www.youtube.com/watch?v=' + id;
const cover = 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg';
const webp = 'https://i1.ytimg.com/vi_webp/' + id + '/hqdefault.webp';
const nico = 'https://www.nicovideo.jp/watch/sm12345678';
const thumbnail = 'https://nicovideo.cdn.nimg.jp/thumbnails/12345678/12345678.00001234.L';
const large = 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345678/12345678.00001234.original/r1280x720l';

test('同じ動画の構造化データから公開用URLを補い、署名や別の動画を使わない', (t) => {
  const doc = fixture(t, nico);
  const data = (type: string, values: string[]) =>
    '<script type="application/ld+json">' +
    JSON.stringify({ '@graph': [{ '@type': type, thumbnailUrl: values }] }) +
    '</script>';
  doc.head.innerHTML =
    '<script type="application/ld+json">bad</script>' +
    data('ImageObject', [thumbnail]) +
    data('VideoObject', [large + '?key=private', cover, thumbnail.replaceAll('12345678', '321')]);
  assert.equal(isolated(doc, nico), undefined);
  doc.head.innerHTML += data('VideoObject', [cover, thumbnail]);
  assert.equal(isolated(doc, nico), thumbnail);
});

// 実際の chrome.scripting と同じく、ビルド後の関数本体だけを渡す。
const bundle = buildSync({
  stdin: {
    contents: "export { readVideoThumbnail } from './src/lib/video-thumbnail'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'fixture',
  target: 'chrome116',
});
const compiled = new Function(bundle.outputFiles[0].text + '\nreturn fixture.readVideoThumbnail;')();
const isolated = new Function('document', 'url', 'return (' + compiled.toString() + ')(url)') as (
  doc: unknown,
  pageUrl: string,
) => ReturnType<typeof readVideoThumbnail>;

function fixture(t: TestContext, url: string) {
  const win = new Window({ url });
  t.after(() => win.happyDOM.close());
  return win.document;
}

test('YouTubeの動画・ショート・ライブ・埋め込み・短縮URLで同一動画の表紙と解除だけを受け取る', () => {
  for (const page of [
    youtube + '&list=test&t=3',
    'https://m.youtube.com/shorts/' + id,
    'https://www.youtube.com/live/' + id,
    'https://music.youtube.com/watch?v=' + id,
    'https://youtube.com/embed/' + id,
    'https://youtu.be/' + id,
  ]) {
    assert.equal(isVideoPage(page), true, page);
    assert.equal(pageImageTarget(page), undefined, page);
    for (const value of [cover, webp, 'https://img.youtube.com/vi/' + id + '/0.jpg', '']) {
      assert.equal(normalizeVideoThumbnail(page, value), value);
      assert.equal(normalizePageImage(page, value), value);
    }
  }
  for (const value of [
    null,
    {},
    false,
    thumbnail,
    'https://other.example/cover.jpg',
    cover.replace(id, id.toLowerCase()),
    cover.replace('i.ytimg.com', 'i.ytimg.com.example'),
    cover.replace('i.ytimg.com', 'evil.ytimg.com'),
    cover.replace('vi/', 'vi_webp/'),
    cover.replace('maxresdefault', 'other'),
    cover.replace('/vi/', '/secret/../vi/'),
    cover.replace('https:', 'http:'),
    cover.replace('i.ytimg', 'a@i.ytimg'),
    cover + '?token=secret',
    webp + '#secret',
    cover + '\n',
  ])
    assert.equal(normalizePageImage(youtube, value), undefined, String(value));
});

test('ニコニコ動画では配信元とパス内の両IDを照合し、署名付きの画像を除外する', () => {
  for (const page of [
    nico,
    'https://nico.ms/so12345678',
    'https://sp.nicovideo.jp/watch/nm12345678',
    'https://nicovideo.jp/watch/12345678',
  ]) {
    assert.equal(isVideoPage(page), true, page);
    assert.equal(pageImageTarget(page), undefined, page);
    for (const value of [thumbnail, large, thumbnail.split('.0000')[0], '']) {
      assert.equal(normalizeVideoThumbnail(page, value), value);
      assert.equal(normalizePageImage(page, value), value);
    }
  }
  for (const value of [
    cover,
    large + '?key=secret',
    thumbnail + '?sig=x',
    thumbnail + '#key',
    thumbnail.replace('/12345678/', '/12345679/'),
    thumbnail.replace('12345678.', '12345679.'),
    large.replaceAll('12345678', '12345679'),
    large.replace('original', 'unknown'),
    thumbnail.replace('nicovideo.cdn', 'user.cdn'),
    thumbnail.replace('nimg.jp', 'nimg.jp.example'),
    thumbnail.replace('thumbnails/', 'thumbnails/a/../'),
    thumbnail.replace('00001234', 'secret'),
  ])
    assert.equal(normalizePageImage(nico, value), undefined, value);
});

test('複数の動画ID、チャンネル、静画、他サービスを動画と見なさない', () => {
  for (const page of [
    youtube + '&v=' + id,
    youtube.slice(0, -1),
    'https://youtube.com/@channel',
    'https://youtube.com/playlist?list=' + id,
    'https://nico.ms/im12345678',
    'https://seiga.nicovideo.jp/seiga/im12345678',
    'https://nicovideo.jp/watch/im12345678',
    'https://www.youtube.com.example/watch?v=' + id,
    'not a URL',
  ]) {
    assert.equal(isVideoPage(page), false, page);
    assert.equal(normalizeVideoThumbnail(page, ''), undefined);
    assert.equal(normalizeVideoThumbnail(page, cover), undefined);
  }
});

test('タブ移動とheadに残った前の動画の情報を区別し、現在の動画のOGPを優先する', (t) => {
  const doc = fixture(t, youtube);
  doc.body.innerHTML = '<meta property="og:image" content="' + cover + '">';
  doc.head.innerHTML = '<meta property="og:image" content="' + cover.replace(id, '12345678901') + '">';
  assert.equal(isolated(doc, youtube), undefined);
  doc.head.innerHTML += '<meta name="twitter:image:src" content="' + webp + '">';
  assert.equal(isolated(doc, youtube), webp);
  doc.head.innerHTML += '<meta property="og:image:secure_url" content="' + cover + '">';
  assert.equal(isolated(doc, youtube), cover);
  assert.equal(isolated(doc, youtube + '&t=15'), undefined);
});

test('単独実行時にもショートとニコニコの短縮URLでIDを検査し、別サービスや一覧では取得しない', (t) => {
  for (const [page, expected] of [
    ['https://www.youtube.com/shorts/' + id, cover],
    ['https://nico.ms/so12345678', thumbnail],
    ['https://www.youtube.com/watch?v=' + id + '&v=' + id, undefined],
    ['https://www.youtube.com/playlist?list=' + id, undefined],
    ['https://www.youtube.com.example/watch?v=' + id, undefined],
    ['https://seiga.nicovideo.jp/seiga/im12345678', undefined],
  ] as const) {
    const doc = fixture(t, page);
    doc.head.innerHTML =
      '<meta property="og:image" content="' + cover + '"><meta itemprop="image" content="' + thumbnail + '">';
    assert.equal(isolated(doc, page), expected, page);
  }
});

test('ニコニコの署名付きOGPは使わず、head内の同じ動画の未署名画像を探す', (t) => {
  const doc = fixture(t, nico);
  const signed = '<meta property="og:image" content="' + large + '?key=secret">';
  doc.head.innerHTML = signed + '<link rel="preload" href="' + thumbnail + '">';
  assert.equal(isolated(doc, nico), undefined);
  for (const fallback of [
    '<meta name="twitter:image" content="' + thumbnail + '">',
    '<meta itemprop="image" content="' + thumbnail + '">',
    '<meta itemprop="thumbnailUrl" content="' + thumbnail + '">',
    '<link itemprop="thumbnailUrl" href="' + thumbnail + '">',
    '<link rel="image_src" href="' + thumbnail + '">',
  ]) {
    doc.head.innerHTML = signed + fallback;
    assert.equal(isolated(doc, nico), thumbnail, fallback);
  }
});
