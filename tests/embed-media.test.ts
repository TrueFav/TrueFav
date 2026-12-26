import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import type { EmbedTarget } from '../src/integrations/embeds/contract';
import { niconicoEmbed } from '../src/integrations/niconico/embed';
import { mountWidget as mountNico } from '../src/integrations/niconico/widget';
import { redditEmbed } from '../src/integrations/reddit/embed';
import { mountWidget as mountReddit } from '../src/integrations/reddit/widget';
import { threadsEmbed } from '../src/integrations/threads/embed';
import { mountWidget as mountThreads } from '../src/integrations/threads/widget';
import { youtubeEmbed } from '../src/integrations/youtube/embed';

const id = 'sample_0-12';
const youtube = 'https://www.youtube.com/watch?v=' + id;
const nico = 'https://www.nicovideo.jp/watch/sm123';
const threads = 'https://www.threads.com/@demo.name/post/Ab-CD_123';
const reddit = 'https://www.reddit.com/r/test_demo/comments/abc123/';

test('YouTubeは動画IDだけをWeb用の公式プレーヤーに渡す', () => {
  const src = 'https://www.youtube-nocookie.com/embed/' + id;
  for (const url of [
    youtube + '&list=private&start=42&autoplay=1#fragment',
    'https://youtu.be/' + id + '?si=private',
    'https://m.youtube.com/shorts/' + id,
    'https://music.youtube.com/watch?v=' + id,
    'https://youtube.com/live/' + id,
    'https://www.youtube.com/embed/' + id,
    src,
  ]) {
    assert.deepEqual(youtubeEmbed(url), {
      network: 'youtube',
      url: youtube,
      mode: 'frame',
      src,
      video: true,
    });
  }
  for (const url of [youtube + '&v=' + id, youtube + 'x', 'https://youtube.com/playlist?list=abc']) {
    assert.equal(youtubeEmbed(url), undefined);
  }
});

test('ニコニコは通常・短縮・スマホ用の動画リンクに対応し、静画と生放送は対象外', () => {
  const expected = { network: 'niconico', url: nico, mode: 'widget', video: true };
  for (const url of [nico, 'https://nico.ms/sm123?ref=private', 'https://sp.nicovideo.jp/watch/sm123/']) {
    assert.deepEqual(niconicoEmbed(url), expected);
  }
  for (const key of ['so123', 'nm123', '123']) {
    assert.equal(niconicoEmbed('https://nico.ms/' + key)?.url, 'https://www.nicovideo.jp/watch/' + key);
  }
  for (const url of ['https://nico.ms/im123', 'https://live.nicovideo.jp/watch/lv123', nico + '/extra']) {
    assert.equal(niconicoEmbed(url), undefined);
  }
});

test('Threadsは投稿の固定リンクに限定し、Redditは認識できない投稿形式を外部で開く', () => {
  const post = { network: 'threads', url: threads, mode: 'widget' };
  assert.deepEqual(threadsEmbed(threads + '/?x=private'), post);
  assert.deepEqual(threadsEmbed(threads.replace('.com/', '.net/')), post);
  assert.equal(threadsEmbed('https://www.threads.com/@demo.name/'), undefined);
  assert.deepEqual(redditEmbed(reddit.replace('www.', 'old.') + 'subject/?share=private'), {
    network: 'reddit',
    url: reddit,
    mode: 'widget',
  });
  assert.equal(redditEmbed('https://www.reddit.com/user/sample/comments/abc123/')?.mode, 'widget');
  assert.equal(redditEmbed('https://reddit.com/comments/abc123/')?.mode, 'external');
  assert.equal(redditEmbed('https://reddit.com/user/user-name/comments/abc123/')?.mode, 'external');
  assert.equal(redditEmbed(reddit + 'subject/comment1/'), undefined);
});

test('外部サイト・認証情報付きURL・別のサービスのURLを埋め込まない', () => {
  const cases = [
    [youtubeEmbed, youtube],
    [niconicoEmbed, nico],
    [threadsEmbed, threads],
    [redditEmbed, reddit],
  ] as const;
  for (const [resolve, url] of cases) {
    const { host } = new URL(url);
    for (const invalid of [
      url.replace('https:', 'http:'),
      url.replace(host, 'name@' + host),
      url.replace(host, host + '.example.org'),
      url.replace(host, host + ':8443'),
      url.replace(host + '/', host + '/other/%2e%2e/'),
      url + '\n',
      url + '\\extra',
      url + '#'.repeat(4096),
      ...cases.map(([, other]) => other).filter((other) => other !== url),
    ]) {
      assert.equal(resolve(invalid), undefined);
    }
  }
});

test('隔離用の公式コードは固定の配布元と検証した投稿URLだけを使う', async () => {
  const win = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  // DOMを接続せず、マークアップだけを調べる。配布スクリプトは取得・実行しない。
  const host = win.document.createElement('div') as unknown as HTMLElement;
  try {
    const examples = [
      [niconicoEmbed(nico), mountNico, 'https://embed.nicovideo.jp/watch/sm123/script?w=640&h=360'],
      [threadsEmbed(threads), mountThreads, 'https://www.threads.com/embed.js'],
      [redditEmbed(reddit), mountReddit, 'https://embed.reddit.com/widgets.js'],
    ] as const;
    for (const [post, mount, script] of examples) {
      assert.ok(post);
      const target: EmbedTarget = { ...post, src: 'https://example.org/private' };
      mount({ ...target, mode: 'external' }, host);
      mount({ ...target, url: 'https://example.org/private' }, host);
      assert.equal(host.childElementCount, 0);
      mount(target, host);
      assert.equal(host.querySelectorAll('script').length, 1);
      assert.equal(host.querySelector('script')?.src, script);
      assert.ok(!host.innerHTML.includes('private'));
      if (post.network === 'threads') {
        assert.equal(host.querySelector('blockquote')?.style.minHeight, '100vh');
        assert.equal(
          host.querySelector('blockquote.text-post-media')?.getAttribute('data-text-post-permalink'),
          threads + '/',
        );
      }
      if (post.network === 'reddit') {
        assert.equal(host.querySelector('blockquote')?.dataset.embedHeight, '500');
        assert.equal(host.querySelector('blockquote.reddit-embed-bq a')?.getAttribute('href'), reddit);
      }
      host.replaceChildren();
    }
  } finally {
    await win.happyDOM.close();
  }
});
