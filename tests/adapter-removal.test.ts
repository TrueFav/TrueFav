import test from 'node:test';
import assert from 'node:assert/strict';
import { captureAdapters, postAdapters } from '../src/integrations/capture';
import { hasCaptureAdapter } from '../src/integrations/available';
import {
  enabledNetwork,
  listSocialSites,
  removeInactiveRegistrations,
  setSocialSite,
} from '../src/lib/social-sites';
import { readPublicPost } from '../src/lib/social-api';
import { socialOrigins, socialSource } from '../src/lib/social';

test('更新で外した連携の古い監視だけを解除し、再登録やAPI通信を止める', async (t) => {
  const site = (id: string, host: string) => ({
    id: 'truefav-social-' + id,
    matches: ['https://' + host + '/*'],
  });
  const scripts = [
    site('bsky.app', 'bsky.app'),
    site('www.tiktok.com', 'www.tiktok.com'),
    site('www.instagram.com', 'www.instagram.com'),
    site('instance-mine.example', 'mine.example'),
    site('mastodon-other.example', 'other.example'),
    { id: 'unrelated', matches: ['https://else.example/*'] },
  ];
  const removed: string[] = [];
  const request = t.mock.fn(async () => true);
  const browser = {
    scripting: {
      async getRegisteredContentScripts() {
        return scripts;
      },
      async unregisterContentScripts({ ids }: { ids: string[] }) {
        removed.push(...ids);
      },
      async registerContentScripts() {
        assert.fail('外したサービスが再登録された');
      },
    },
    permissions: {
      request,
      async contains() {
        return true;
      },
    },
  };

  const original = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const previous = { ...captureAdapters };
  const x = postAdapters.x;
  t.after(() => {
    Object.assign(captureAdapters, previous);
    postAdapters.x = x;
    if (original) Object.defineProperty(globalThis, 'chrome', original);
    else Reflect.deleteProperty(globalThis, 'chrome');
  });
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: browser });
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('外部通信禁止');
  });

  const { bluesky } = socialOrigins;
  const post = bluesky + '/profile/sample.example/post/123';
  assert.equal(await enabledNetwork(bluesky), 'bluesky');
  delete captureAdapters.bluesky;
  delete captureAdapters.mastodon;
  delete postAdapters.x;
  assert.equal(hasCaptureAdapter('x'), false);
  assert.equal(await enabledNetwork(bluesky), undefined);
  assert.equal(await enabledNetwork('https://mine.example'), 'misskey');
  assert.equal(await enabledNetwork('https://other.example'), undefined);
  assert.deepEqual(
    (await listSocialSites()).map((site) => site.network),
    ['misskey', 'tiktok'],
  );
  await removeInactiveRegistrations();
  assert.deepEqual(removed, [scripts[0].id, scripts[2].id, scripts[4].id]);

  await assert.rejects(setSocialSite(bluesky, true));
  await assert.rejects(setSocialSite('https://other.example', true, 'mastodon'));
  assert.equal(request.mock.callCount(), 0);
  assert.equal(await readPublicPost(post, 'bluesky'), undefined);
  assert.equal(network.mock.callCount(), 0);

  // 保存済みの情報は従来の形式で読み続ける。
  const author = { name: '空', handle: 'sample.example' };
  assert.deepEqual(socialSource(post, ['like'], { network: 'bluesky', author }), {
    network: 'bluesky',
    actions: ['like'],
    author,
  });
});
