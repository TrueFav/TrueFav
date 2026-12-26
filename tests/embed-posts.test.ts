import assert from 'node:assert/strict';
import test from 'node:test';
import { blueskyEmbed, resolveBlueskyEmbed } from '../src/integrations/bluesky/embed';
import { mastodonEmbed } from '../src/integrations/mastodon/embed';
import { misskeyEmbed } from '../src/integrations/misskey/embed';

const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const post = 'https://bsky.app/profile/alice.example/post/3example';
const frame = 'https://embed.bsky.app/embed/' + did + '/app.bsky.feed.post/3example';
const note = 'https://misskey.io/notes/example123';
const status = 'https://mastodon.social/@alice/123456';

test('3サービスの投稿を固定オリジンの公式フレームに変換し、追跡情報を含めない', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('一覧では通信しない'));
  const noise = '/?ref=example#reply';
  assert.deepEqual(misskeyEmbed(note + noise), {
    network: 'misskey',
    mode: 'frame',
    url: note,
    src: 'https://misskey.io/embed/notes/example123',
  });
  assert.deepEqual(mastodonEmbed(status + noise), {
    network: 'mastodon',
    mode: 'frame',
    url: status,
    src: status + '/embed',
  });
  const permalink = post.replace('alice.example', did);
  assert.deepEqual(blueskyEmbed(permalink.replaceAll(':plc:', '%3Aplc%3A') + noise), {
    network: 'bluesky',
    mode: 'frame',
    url: permalink,
    src: frame,
  });
  assert.deepEqual(await resolveBlueskyEmbed(permalink), blueskyEmbed(permalink));
  assert.deepEqual(blueskyEmbed(post + noise), { network: 'bluesky', mode: 'frame', url: post });
  assert.equal(fetch.mock.callCount(), 0);
});

test('別サーバー、認証情報付き、投稿以外のURLを埋め込みにもハンドル照会にも使わない', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('照会は不要'));
  for (const url of [
    'https://example.org/notes/abc',
    'https://example.org/@alice/123',
    'https://mastodon.social/@alice@other.example/123',
    'https://mastodon.social/@alice/123/embed',
    'https://misskey.io/embed/notes/example123',
    'https://bsky.app/profile/alice.example',
    'https://bsky.app/profile/alice.example/post/a%2Fb',
    'https://bsky.app/profile/did:plc:invalid/post/3example',
    'https://other.example/profile/alice.example/post/3example',
    ...[note, status, post].flatMap((link) => [
      link.replace('https:', 'http:'),
      link.replace('://', '://name:secret@'),
      link.replace('://', '://\n'),
      link.replace(/^(https:\/\/[^/]+)/, '$1:8443'),
    ]),
  ]) {
    assert.equal(mastodonEmbed(url), undefined);
    assert.equal(misskeyEmbed(url), undefined);
    assert.equal(blueskyEmbed(url), undefined);
    assert.equal(await resolveBlueskyEmbed(url), undefined);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('Blueskyの表示を選んだときだけ、公開APIにはハンドルだけを渡す', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ did }));
  assert.deepEqual(await resolveBlueskyEmbed(post + '?ref=private#reply'), {
    network: 'bluesky',
    mode: 'frame',
    url: post.replace('alice.example', did),
    src: frame,
  });
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(
    url,
    'https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=alice.example',
  );
  assert.equal(options?.credentials, 'omit');
  assert.equal(options?.redirect, 'error');
  assert.equal(options?.referrerPolicy, 'no-referrer');
  assert.equal(options?.body, undefined);
});

test('解決をキャンセルした場合や、公開APIが失敗・不正なDIDを返した場合は埋め込まない', async (t) => {
  const cancel = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ did: did + '/other' }));
  assert.equal(await resolveBlueskyEmbed(post, AbortSignal.abort()), undefined);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await resolveBlueskyEmbed(post), undefined);
  fetch.mock.mockImplementation(async () => {
    throw new Error('offline');
  });
  assert.equal(await resolveBlueskyEmbed(post), undefined);
  fetch.mock.mockImplementation(async () => {
    cancel.abort();
    return Response.json({ did });
  });
  assert.equal(await resolveBlueskyEmbed(post, cancel.signal), undefined);
});
