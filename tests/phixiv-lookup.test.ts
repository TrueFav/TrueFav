import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phixivStatusImage, phixivStatusUrl } from '../src/lib/phixiv-lookup';

const id = '124748386';
const image = 'https://www.phixiv.net/i/img-master/img/2024/11/30/00/00/47/124748386_p0_master1200.jpg';
const status = (url: unknown) => ({ id, media_attachments: [{ url }] });

test('phixivの問い合わせ先は正の32ビット作品番号だけから作る', () => {
  assert.equal(phixivStatusUrl('1'), 'https://www.phixiv.net/api/v1/statuses/65536');
  assert.equal(phixivStatusUrl(id), 'https://www.phixiv.net/api/v1/statuses/8175510224896');
  assert.equal(phixivStatusUrl('4294967295'), 'https://www.phixiv.net/api/v1/statuses/281474976645120');
  for (const bad of [
    '',
    '0',
    '01',
    '-1',
    '+1',
    '1.2',
    '1e4',
    '１２',
    ' 1',
    '1\n',
    '1/',
    '1?x',
    '4294967296',
    '99999999999',
  ]) {
    assert.equal(phixivStatusUrl(bad), undefined);
    assert.equal(
      phixivStatusImage(bad, { id: bad, media_attachments: [{ url: image.replace(id, bad) }] }),
      undefined,
    );
  }
});

test('phixivの返答は元の作品番号と先頭の画像URLを両方照合する', () => {
  assert.equal(phixivStatusImage(id, status(image)), image);
  assert.equal(phixivStatusImage(id, { ...status(image), id: Number(id) }), image);
  for (const wrong of [undefined, null, [], [id], '0' + id, id + ' ', Number(id) + 1, '8175510224896']) {
    assert.equal(phixivStatusImage(id, { ...status(image), id: wrong }), undefined);
  }
  for (const data of [
    undefined,
    null,
    false,
    [],
    {},
    Object.create(status(image)),
    { id, media_attachments: { 0: { url: image } } },
    { id, media_attachments: [] },
    { id, media_attachments: [null, { url: image }] },
    { id, media_attachments: [{ preview_url: image }, { url: image }] },
    { id, media_attachments: [{ url: image.replace('_p0', '_p1') }, { url: image }] },
    status([image]),
  ])
    assert.equal(phixivStatusImage(id, data), undefined);
});

test('別の配信元・署名・別作品・2枚目・不正な日時・原寸や切り抜きのURLは使わない', () => {
  for (const url of [
    image.replace('https:', 'http:'),
    image.replace('.net/', '.net.example/'),
    image.replace('.net/', '.net:443/'),
    image.replace('www.', 'example@www.'),
    image.replace('www.phixiv.net/i/', 'i.pximg.net/'),
    image.replace('/i/', '/i/other/../'),
    image.replace('/i/', '/i/c/600x1200_90_webp/'),
    image.replace('img-master', 'img-original'),
    image.replace(id, '123'),
    image.replace('_p0', '_p1'),
    image.replace('_master1200', '_master600'),
    image.replace('.jpg', '.png'),
    image.replace('11/30', '11/31'),
    image.replace('00/00/47', '24/00/47'),
    image + '?signature=secret',
    image + '#private',
  ])
    assert.equal(phixivStatusImage(id, status(url)), undefined, url);
});
