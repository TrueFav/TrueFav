import test from 'node:test';
import assert from 'node:assert/strict';
import { authorHistory } from '../src/lib/author-history';
import { createBookmark } from '../src/lib/bookmark';
import { authorProfile, postAuthor } from '../src/lib/post-details';
import { filterPosts } from '../src/lib/query';
import { youtubeVideoId } from '../src/lib/social';
import { youtubeChannelDraft, youtubeChannelUrl } from '../src/lib/youtube';

const site = 'https://www.youtube.com';
const video = site + '/watch?v=sample00001';
const channel = site + '/@窓辺の本棚';
const id = 'UCabcdefghij01234567_-AB';

test('YouTubeのチャンネルURLはハンドルまたはIDだけを残し、外部リンクや別ページは除外する', () => {
  for (const input of [
    '@窓辺の本棚',
    '  ' + channel + '/?si=private#tab ',
    'https://m.youtube.com/@' + encodeURIComponent('窓辺の本棚'),
    'https://youtube.com/@窓辺の本棚',
  ])
    assert.equal(youtubeChannelUrl(input), channel);
  assert.equal(youtubeChannelUrl('@abc-d_2.0'), site + '/@abc-d_2.0');
  assert.equal(youtubeChannelUrl(site + '/channel/' + id + '/?feature=test'), site + '/channel/' + id);

  for (const input of [
    null,
    {},
    '',
    '名前',
    '@',
    '@../wrong',
    '@' + 'a'.repeat(31),
    'http://www.youtube.com/@name',
    'https://youtube.com.example/@name',
    'https://user@www.youtube.com/@name',
    'https://www.youtube.com:8443/@name',
    'https://youtu.be/@name',
    site + '/redirect?q=' + channel,
    video,
    site + '/user/sample',
    site + '/c/sample',
    site + '/channel/UCshort',
    site + '/channel/' + id + 'x',
    site + '/channel/' + id + '/community',
    site + '/@sample/videos',
    site + '/@%ZZ',
    site + '/@name%2fother',
    site + '/@name%0A',
    site + '/@na%5Cme',
    site + '/@name/../@other',
    site + '/@safe%23fake',
    site + '/@abc%40example.org',
    site + '/@abc\u202Etxt',
  ])
    assert.equal(youtubeChannelUrl(input), undefined, String(input));
});

test('Shortsの投稿者リンクからチャンネルのトップだけを候補にする', () => {
  const pageUrl = site + '/shorts/sample00001';
  const tab = { url: pageUrl, title: '本棚 - YouTube' };
  for (const creator of [channel, site + '/channel/' + id]) {
    const linkUrl = encodeURI(creator) + '/shorts';
    assert.equal(youtubeChannelUrl(linkUrl + '/?si=test#tab'), creator);
    assert.deepEqual(youtubeChannelDraft({ pageUrl, linkUrl, frameId: 0 }, tab), {
      url: video,
      title: '本棚',
      text: '',
      youtubeChannel: creator,
    });
    for (const suffix of ['/shorts/other', '/shorts/../other', '//shorts', '%2fshorts', '/shorts//'])
      assert.equal(youtubeChannelUrl(creator + suffix), undefined);
    assert.equal(youtubeChannelDraft({ pageUrl, linkUrl }, { url: site + '/shorts/sample00002' }), undefined);
  }
  assert.equal(youtubeChannelUrl('@sample/shorts'), undefined);
});

test('右クリックしたタブと動画を照合し、チャンネル以外のリンクやフレーム内の操作は無視する', () => {
  const tab = { url: video + '&list=private', title: '(1) 本棚 - YouTube' };
  const linkUrl = channel + '?si=private';
  const selection = { pageUrl: video, linkUrl, frameId: 0 };
  for (const pageUrl of [video + '&t=5', site + '/shorts/sample00001', site + '/live/sample00001'])
    assert.deepEqual(youtubeChannelDraft({ pageUrl, linkUrl }, tab), {
      url: video,
      title: '本棚',
      text: '',
      youtubeChannel: channel,
    });
  for (const change of [
    { pageUrl: undefined },
    { pageUrl: video + '&v=sample00002' },
    { pageUrl: channel },
    { pageUrl: video.replace('01', '02') },
    { frameId: 2 },
    { linkUrl: '@sample' },
    { linkUrl: undefined },
    { linkUrl: 'https://example.net/@other' },
    { linkUrl: video },
  ])
    assert.equal(youtubeChannelDraft({ ...selection, ...change }, tab), undefined);
  assert.equal(youtubeChannelDraft(selection, {}), undefined);
  assert.equal(youtubeChannelDraft(selection, { url: video + '&v=sample00002' }), undefined);
  assert.equal(youtubeVideoId(video + '&v=sample00002'), undefined);
});

test('表示名、チャンネルの検索と履歴を分け、従来の投稿者名リンクも解除できる', async () => {
  const item = await createBookmark({ url: video, title: '', text: '', youtubeChannel: channel });
  assert.equal(postAuthor(item), '');
  assert.equal(authorProfile(item), channel);
  const named = { ...item, authorOverride: '木工' };
  assert.deepEqual(filterPosts([named], { text: '木工 ＠窓辺' }), [named]);
  assert.deepEqual(authorHistory([item], ''), []);
  assert.deepEqual(authorHistory([item], '窓辺', undefined, 0, true), [
    { name: '', site: 'youtube.com', handle: '窓辺の本棚', youtubeChannel: channel },
  ]);
  const byId = { ...named, youtubeChannel: site + '/channel/' + id };
  const another = { ...byId, youtubeChannel: byId.youtubeChannel.replace('AB', 'ab') };
  assert.equal(authorHistory([named, byId, another], '木工', undefined, 0, true).length, 3);
  assert.deepEqual(filterPosts([named, byId], { text: id }), [byId]);
  const legacy = { ...item, authorOverride: '@original', youtubeChannel: undefined };
  assert.equal(authorProfile(legacy), site + '/@original');
  assert.equal(authorProfile({ ...legacy, youtubeChannel: channel }), channel);
  assert.equal(authorProfile({ ...legacy, youtubeChannel: '' }), undefined);
  assert.equal(authorProfile({ ...legacy, youtubeChannel: 'https://example.net/@wrong' }), undefined);
});
