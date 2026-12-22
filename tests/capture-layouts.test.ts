import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { startSocialCapture } from '../src/content/social';
import { captureAdapters, postAdapters } from '../src/integrations/capture';
import { captureOrigins, type CaptureService, type SocialAction } from '../src/lib/social';
import type { Bookmark, Post } from '../src/lib/types';

interface Layout {
  site: CaptureService;
  path: string;
  action: SocialAction;
  shell: string;
  attrs: string;
  selected?: [string, string];
  link?: string;
}

const tweet =
  '<article data-testid="tweet"><div data-testid="User-Name"><a href="/alice">Alice</a><a href="/alice/status/1900000000000000001"><time datetime="2026-10-30T12:00:00Z">10月</time></a></div><div data-testid="tweetText">記録する</div>{{action}}</article>';
const layouts: Layout[] = [
  {
    site: 'x',
    path: '/home',
    action: 'like',
    shell: tweet,
    attrs: 'data-testid="like"',
    selected: ['data-testid', 'unlike'],
  },
  {
    site: 'x',
    path: '/home',
    action: 'bookmark',
    shell: tweet,
    attrs: 'data-testid="bookmark"',
    selected: ['data-testid', 'removeBookmark'],
  },
  {
    site: 'pixiv',
    path: '/artworks/101',
    action: 'bookmark',
    shell: '<main>{{action}}</main>',
    attrs: 'data-ga4-label="bookmark_button"',
  },
  {
    site: 'youtube',
    path: '/watch?v=01234567890',
    action: 'like',
    shell:
      '<ytd-watch-metadata><like-button-view-model>{{action}}</like-button-view-model></ytd-watch-metadata>',
    attrs: 'aria-label="高評価"',
  },
  {
    site: 'bluesky',
    path: '/',
    action: 'like',
    shell:
      '<article><a href="/profile/sample.test/post/3kfrwlz4vny2a"><time>1m</time></a>{{action}}</article>',
    link: '/profile/sample.test/post/3kfrwlz4vny2a',
    attrs: 'data-testid="likeBtn" aria-label="Like"',
    selected: ['aria-label', 'Unlike'],
  },
  {
    site: 'misskey',
    path: '/',
    action: 'like',
    shell:
      '<article><header><a href="/notes/abcdefghij">1m</a></header><footer>{{action}}</footer></article>',
    link: '/notes/abcdefghij',
    attrs: 'aria-label="リアクション"',
  },
  {
    site: 'tiktok',
    path: '/@sample/video/7123456789012345678',
    action: 'like',
    shell: '<article>{{action}}</article>',
    attrs: 'aria-label="Like"',
    selected: ['aria-label', 'Unlike'],
  },
  {
    site: 'niconico',
    path: '/watch/sm12',
    action: 'later',
    shell: '<main>{{action}}</main>',
    attrs: 'title="あとで見る"',
  },
  {
    site: 'seiga',
    path: '/seiga/im12',
    action: 'bookmark',
    shell: '<main>{{action}}</main>',
    attrs: 'title="クリップ"',
  },
  {
    site: 'mastodon',
    path: '/home',
    action: 'like',
    shell:
      '<article data-id="1234567"><a href="/@sample/1234567" rel="bookmark"><time>1m</time></a>{{action}}</article>',
    link: '/@sample/1234567',
    attrs: 'aria-label="お気に入り"',
  },
];

// 実サイトへのアクセスは不要。監視を開始してから一覧が描画され、
// ボタンの外側とアイコンの内側に見慣れない要素が増えた画面を再現する。
function fixture(t: TestContext, row: Layout) {
  const origin = captureOrigins[row.site];
  const win = new Window({ url: origin + row.path });
  const doc = win.document as unknown as Document;
  const saved: string[] = [];
  const errors: unknown[] = [];
  let enabled = true;
  const hooks = {
    saved() {},
    failed(error: unknown) {
      errors.push(error);
    },
  };
  const stop =
    row.site === 'x'
      ? postAdapters.x!(doc, {
          ...hooks,
          settings: () => ({
            captureEnabled: enabled,
            tagPromptEnabled: false,
            actions: [row.action === 'like' ? 'like' : 'bookmark'],
          }),
          async save(post) {
            saved.push(post.id);
            return { ...post, tags: [], savedAt: '', updatedAt: '' } as Post;
          },
        })
      : startSocialCapture(doc, {
          ...hooks,
          enabled: (action) => enabled && action === row.action,
          async save(url, action) {
            saved.push(action + ' ' + url);
            return {} as Bookmark;
          },
        });
  t.after(async () => {
    stop();
    await win.happyDOM.close();
  });
  function render() {
    const icon = row.site === 'misskey' ? '<i class="ti-plus"></i>' : '';
    doc.body.innerHTML = row.shell.replace(
      '{{action}}',
      '<div class="new-wrapper"><span><button ' +
        row.attrs +
        ' aria-pressed="false"><span>' +
        icon +
        '<svg><path id="hit"></path></svg></span></button></span></div>',
    );
    const button = doc.querySelector('button')!;
    return {
      click(trusted = true) {
        const event = new doc.defaultView!.MouseEvent('click', { bubbles: true, button: 0 });
        if (trusted) Object.defineProperty(event, 'isTrusted', { value: true });
        doc.getElementById('hit')!.dispatchEvent(event);
      },
      select() {
        button.setAttribute('aria-pressed', 'true');
        if (row.selected) button.setAttribute(...row.selected);
        if (row.site === 'misskey') button.querySelector('i')!.className = 'ti-minus';
      },
    };
  }
  const expected =
    row.site === 'x' ? '1900000000000000001' : row.action + ' ' + origin + (row.link ?? row.path);
  return {
    saved,
    errors,
    render,
    navigate() {
      doc.defaultView!.history.pushState(null, '', '/other');
      render();
    },
    expected,
    enable: (value: boolean) => {
      enabled = value;
    },
  };
}

test('自動保存に対応する全サービスに、表示変更後の試験がある', () => {
  assert.deepEqual(
    new Set(layouts.map((row) => row.site)),
    new Set([...Object.keys(captureAdapters), ...Object.keys(postAdapters)]),
  );
});

test('画面変更後の各サービス', { concurrency: true }, async (t) => {
  await Promise.all(
    layouts.map((row) =>
      t.test(
        row.site + ' / ' + row.action + ' は動的に追加されたボタンの内側からでも選択確定時だけ1回保存する',
        async (t) => {
          const f = fixture(t, row);
          const button = f.render();
          button.click();
          assert.deepEqual(f.saved, []);
          button.select();
          await new Promise((resolve) => setTimeout(resolve, 900));
          assert.deepEqual(f.errors, []);
          assert.deepEqual(f.saved, [f.expected]);
          button.click();
          await new Promise((resolve) => setTimeout(resolve, 850));
          assert.deepEqual(f.saved, [f.expected]);
        },
      ),
    ),
  );
});

test('SNSのスクリプト操作、設定オフ、確定前に別画面へ移った投稿では保存しない', async (t) => {
  const cases = layouts.flatMap((row) =>
    ['script', 'off', 'removed'].map((mode) => {
      const f = fixture(t, row);
      const button = f.render();
      f.enable(mode !== 'off');
      button.click(mode !== 'script');
      if (mode === 'removed') f.navigate();
      button.select();
      return { label: row.site + ' ' + row.action + ' ' + mode, f };
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 900));
  for (const { label, f } of cases) {
    assert.deepEqual(f.errors, [], label);
    assert.deepEqual(f.saved, [], label);
  }
});
