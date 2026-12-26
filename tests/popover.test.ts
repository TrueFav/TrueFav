import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { CapturePopover, SavedLinkNotice } from '../src/content/popover';
import { UserError } from '../src/lib/user-error';
import type { Annotations, Reviewable } from '../src/lib/types';
import type { AuthorChoice } from '../src/lib/author-history';
import { demoPosts } from '../src/ui/demo';
import { authorEditor } from '../src/ui/author-editor';
import { attached, red } from './image-fixture';

function editor(
  t: TestContext,
  save: (id: string, changes: Annotations) => Promise<void>,
  suggestions = ['候補'],
  confirm?: (draft: Reviewable, changes: Annotations) => Promise<void>,
  standalone = false,
  authors?: (query: string, excludeId: string, offset: number) => Promise<AuthorChoice[]>,
) {
  const win = new Window({ url: 'https://www.instagram.com/' });
  const doc = win.document as unknown as Document;
  const anchor = doc.createElement('button');
  doc.body.append(anchor);
  const panel = new CapturePopover({ tags: async () => suggestions, save, confirm, standalone, authors });
  t.after(() => {
    panel.close();
    return win.happyDOM.close();
  });
  const globals = {
    window: win,
    document: doc,
    innerWidth: 380,
    innerHeight: 520,
    ResizeObserver: win.ResizeObserver,
    Event: win.Event,
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  // Keep the production shadow closed, retaining a test-only reference.
  const proto = win.Element.prototype as unknown as Element;
  const attach = proto.attachShadow;
  let root: ShadowRoot;
  t.mock.method(proto, 'attachShadow', function (this: Element, init: ShadowRootInit) {
    return (root = attach.call(this, init));
  });
  return {
    error(error: unknown) {
      panel.showError(error, async () => assert.fail('unexpected retry'), anchor);
      return root;
    },
    open(post: Reviewable, prompt = true) {
      panel.showCapture(post, anchor, prompt);
      return root;
    },
    receipt(routed: 'review' | 'saved') {
      panel.showReceipt({ routed }, anchor);
      return root;
    },
    write(value: string, composing = false) {
      const field = root.querySelector<HTMLTextAreaElement>('[name="memo"]')!;
      field.value = value;
      field.dispatchEvent(new win.InputEvent('input', { isComposing: composing }) as unknown as Event);
    },
    win,
    doc,
    anchor,
  };
}

const posts = demoPosts();
const reel = posts.find((p) => p.url.includes('instagram.com/reel/'))!;
const tweet = posts.find((p) => p.kind === 'post')!;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

for (const standalone of [false, true]) {
  test(
    (standalone ? '独立画面' : '動画ページ') + 'で取得済みのサムネイルを選択済みにし、保存と解除を区別する',
    async (t) => {
      const pageImage = 'https://i.ytimg.com/vi/Yt_Mock-123/hqdefault.jpg';
      const page = {
        kind: 'bookmark' as const,
        id: 'v',
        title: '動画',
        text: '',
        tags: [],
        savedAt: '',
        updatedAt: '',
        url: 'https://www.youtube.com/watch?v=Yt_Mock-123',
        pageImage,
        review: { base: null },
      };
      const saved: (string | undefined)[] = [];
      const { open, win } = editor(
        t,
        async () => assert.fail('unexpected write'),
        [],
        async (card) => {
          if (card.kind === 'bookmark') saved.push(card.pageImage);
        },
        standalone,
      );
      if (!standalone) {
        assert.equal(open(page).querySelector('.tf-page-image'), null);
        win.happyDOM.setURL(page.url);
      }
      for (const keep of [true, false]) {
        const root = open(page);
        const img = root.querySelector<HTMLImageElement>('.tf-page-image img')!;
        assert.equal(img.src, pageImage);
        assert.equal(img.referrerPolicy, 'no-referrer');
        const choice = root.querySelector<HTMLInputElement>('.tf-page-image input')!;
        assert.ok(choice.checked && !choice.disabled);
        if (!keep) choice.click();
        root.querySelector<HTMLButtonElement>('.done')!.click();
        await tick();
      }
      assert.deepEqual(saved, [pageImage, '']);
      const invalid = open({ ...page, pageImage: pageImage.replace('Yt_Mock-123', 'TFmock-4567') });
      assert.equal(invalid.querySelector('.tf-page-image'), null);
    },
  );
}

const tweetWithImages = {
  ...tweet,
  media: [
    { type: 'image' as const, url: 'https://pbs.twimg.com/media/photo1.jpg' },
    { type: 'video' as const, url: tweet.url, previewUrl: 'https://pbs.twimg.com/media/video.jpg' },
    { type: 'image' as const, url: 'https://pbs.twimg.com/media/photo2.jpg' },
  ],
};

test('Xの確認と保存通知では画像リンクの枚数だけを示し、動画や手元の添付画像を含めない', (t) => {
  const { open, receipt } = editor(t, async () => assert.fail('unexpected write'));
  const post = { ...tweetWithImages, attachments: attached() };
  for (const source of ['like', 'bookmark'] as const) {
    const draft = open({ ...post, source, review: { base: null } }, false);
    assert.match(draft.querySelector('.heading')!.textContent!, /TrueFavに保存しますか？/);
    assert.equal(draft.querySelector('.linked-images')!.textContent, 'Xの画像2枚（リンク）');
    assert.ok(draft.querySelector('.cancel'));
    assert.equal(draft.querySelector('img, .tf-picker'), null);
    assert.doesNotMatch(draft.querySelector('.panel')!.innerHTML, /pbs\.twimg\.com/);

    for (const prompt of [false, true]) {
      const saved = open({ ...post, source }, prompt);
      assert.match(saved.querySelector('.heading')!.textContent!, /TrueFavのメインに保存しました/);
      assert.equal(saved.querySelector('.linked-images')!.textContent, 'Xの画像2枚（リンク）');
      assert.equal(!!saved.querySelector('textarea'), prompt);
      assert.equal(saved.querySelector('img, .source, .cancel'), null);
      assert.doesNotMatch(saved.querySelector('.panel')!.innerHTML, /pbs\.twimg\.com/);
    }
  }

  for (const root of [
    open({ ...tweet, media: [] }, false),
    open(reel),
    receipt('review'),
    receipt('saved'),
  ]) {
    assert.equal(root.querySelector('.linked-images'), null);
  }
});

test('Xの独立した確認画面では画像リンクの枚数を添付画像欄だけに示す', (t) => {
  const { open } = editor(t, async () => assert.fail('unexpected write'), [], undefined, true);
  const root = open({ ...tweetWithImages, review: { base: null } });
  assert.equal(root.querySelector('.linked-images'), null);
  assert.match(root.querySelector('.tf-images')!.textContent!, /Xの画像2枚（リンク）/);
  assert.equal(root.querySelector('.tf-images img'), null);
  assert.equal(root.querySelector('.tf-total')!.textContent, '添付画像 2枚');
  assert.match(root.querySelector('.tf-count')!.textContent!, /手動添付 0 \/ 4枚/);
});

test('Xの画像リンクと手動添付を合計し、削除できるのは手動添付だけ', (t) => {
  const { open } = editor(t, async () => assert.fail('unexpected write'), [], undefined, true);
  const root = open({ ...tweetWithImages, attachments: attached(), review: { base: null } });
  assert.equal(root.querySelector('.tf-total')!.textContent, '添付画像 4枚');
  assert.equal(root.querySelectorAll('.tf-remove').length, 2);
  assert.equal(root.querySelector<HTMLButtonElement>('.tf-drop')!.disabled, false);
  root.querySelector<HTMLButtonElement>('.tf-remove')!.click();
  assert.equal(root.querySelector('.tf-total')!.textContent, '添付画像 3枚');
  assert.match(root.querySelector('.tf-count')!.textContent!, /手動添付 1 \/ 4枚/);
  assert.equal(root.querySelectorAll('.tf-remove').length, 1);
});

test('保存済みURLは再読み込みや再試行を促さず、既存カードの情報を表示しない', (t) => {
  const { error } = editor(t, async () => assert.fail('unexpected save'));
  const message = 'このURLは保存済みです。';
  const notice = error(new SavedLinkNotice(message));
  assert.ok(notice.querySelector('.heading')?.textContent?.includes(message));
  assert.equal(notice.querySelector('.footer, .error, input, textarea'), null);
  const failure = error(new Error('private details'));
  assert.equal(failure.querySelector('.error')?.textContent, '投稿を保存できませんでした');
  assert.equal(failure.querySelector('button.done')?.textContent, '再試行');
});

test('動画と右クリックしたチャンネルを表示し、候補変更後は確認し直してから保存する', async (t) => {
  const video = posts.find((p) => p.kind === 'bookmark' && p.url.includes('youtube.com'))!;
  assert.ok(video.kind === 'bookmark');
  const saved = 'https://www.youtube.com/@first';
  const next = 'https://www.youtube.com/@next';
  const draft = {
    ...video,
    authorOverride: '木工',
    youtubeChannel: saved,
    review: { base: video.updatedAt, youtubeChannel: next },
  };
  const writes: Annotations[] = [];
  const { open } = editor(
    t,
    async () => assert.fail('unexpected autosave'),
    [],
    async (_, changes) => {
      writes.push(changes);
    },
    true,
  );
  const root = open(draft);
  const channel = root.querySelector<HTMLInputElement>('[name=youtubeChannel]')!;
  const check = root.querySelector<HTMLInputElement>('.tf-channel-confirm input')!;
  const save = root.querySelector<HTMLButtonElement>('.done')!;
  assert.equal(channel.value, next);
  assert.equal(root.querySelector<HTMLInputElement>('[name=author]')!.value, '木工');
  const preview = root.querySelector('.tf-channel .tf-author-status')!.textContent!;
  for (const text of [saved, next, 'demo1234567']) assert.ok(preview.includes(text));
  assert.equal(check.checked, false);
  save.click();
  assert.deepEqual(writes, []);
  check.click();
  channel.value = 'https://example.net/@wrong';
  channel.dispatchEvent(new Event('input'));
  save.click();
  assert.deepEqual(writes, []);
  channel.value = '@second';
  channel.dispatchEvent(new Event('input'));
  assert.equal(check.checked, false);
  check.click();
  save.click();
  await tick();
  assert.deepEqual(writes, [{ youtubeChannel: 'https://www.youtube.com/@second' }]);
});

test('YouTubeの履歴は確認用の候補として使い、キャンセル・解除や即時保存と区別する', async (t) => {
  const video = posts.find((p) => p.kind === 'bookmark' && p.url.includes('youtube.com'))!;
  assert.ok(video.kind === 'bookmark');
  const youtubeChannel = 'https://www.youtube.com/@window';
  const choice = { name: '窓辺', site: 'youtube.com', youtubeChannel };
  const writes: Annotations[] = [];
  const { open } = editor(
    t,
    async () => assert.fail('unexpected autosave'),
    [],
    async (_, changes) => {
      writes.push(changes);
    },
    false,
    async () => [choice],
  );
  assert.equal(open(video).querySelector('.tf-channel'), null);
  const draft = { ...video, review: { base: null } };
  const root = open(draft);
  root.querySelector<HTMLButtonElement>('.tf-history-toggle')!.click();
  await tick();
  root.querySelector<HTMLButtonElement>('.tf-history-pair')!.click();
  assert.equal(root.querySelector<HTMLInputElement>('[name=youtubeChannel]')!.value, youtubeChannel);
  root.querySelector<HTMLButtonElement>('.cancel')!.click();
  await tick();
  assert.deepEqual(writes, []);
  const edit = open({ ...draft, youtubeChannel });
  const field = edit.querySelector<HTMLInputElement>('[name=youtubeChannel]')!;
  field.value = '';
  field.dispatchEvent(new Event('input'));
  edit.querySelector<HTMLButtonElement>('.done')!.click();
  await tick();
  assert.deepEqual(writes, [{ youtubeChannel: '' }]);
});

test('履歴の表示名がハンドルでも「名前だけ」ではリンクを付けず、行全体なら確認して独立して登録する', async (t) => {
  const video = posts.find((p) => p.kind === 'bookmark' && p.url.includes('youtube.com'))!;
  const youtubeChannel = 'https://www.youtube.com/@window';
  const choice = { name: '@window', site: 'youtube.com', youtubeChannel };
  const writes: Annotations[] = [];
  const { open } = editor(
    t,
    async () => assert.fail('unexpected autosave'),
    [],
    async (_, changes) => {
      writes.push(changes);
    },
    false,
    async () => [choice],
  );
  for (const pick of ['name', 'pair']) {
    const root = open({ ...video, review: { base: null } });
    root.querySelector<HTMLButtonElement>('.tf-history-toggle')!.click();
    await tick();
    root.querySelector<HTMLButtonElement>('.tf-history-' + pick)!.click();
    const check = root.querySelector<HTMLInputElement>('.tf-channel-confirm input')!;
    assert.equal(check.required, pick === 'pair');
    if (check.required) check.click();
    root.querySelector<HTMLButtonElement>('.done')!.click();
    await tick();
  }
  assert.deepEqual(writes, [
    { authorOverride: '@window', youtubeChannel: '' },
    { authorOverride: '@window', youtubeChannel },
  ]);
});

test('URL追加で動画を替えても履歴の表示名や解除したリンクを登録しない', async (t) => {
  const { doc } = editor(t, async () => assert.fail('unexpected autosave'));
  const site = 'https://www.youtube.com';
  const first = site + '/shorts/sample00001';
  const next = site + '/shorts/sample00002';
  const youtubeChannel = site + '/channel/UCabcdefghijklmnopqrstuv';
  const author = doc.createElement('input');
  const profile = authorEditor(author, undefined, async () => [
    { name: '@display', site: 'youtube.com', youtubeChannel },
  ]);
  doc.body.append(author, profile.element);
  const channel = profile.channel!;
  const field = channel.element.querySelector<HTMLInputElement>('[name=youtubeChannel]')!;
  const check = channel.element.querySelector<HTMLInputElement>('[type=checkbox]')!;

  for (const pick of ['pair', 'name']) {
    channel.setVideo(first);
    profile.element.querySelector<HTMLButtonElement>('.tf-history-toggle')!.click();
    await tick();
    profile.element.querySelector<HTMLButtonElement>('.tf-history-' + pick)!.click();
    assert.equal(author.value, '@display');
    if (pick === 'pair') {
      assert.equal(field.value, youtubeChannel);
      assert.equal(channel.valid(), false);
      check.click();
      channel.setVideo(site + '/watch?v=sample00001');
      assert.equal(check.checked, true);
      assert.equal(channel.change(), youtubeChannel);
    } else channel.setVideo('');

    channel.setVideo(next);
    assert.equal(check.checked, false);
    assert.equal(field.value, '');
    assert.equal(channel.change(), '');
    assert.equal(channel.valid(), true);
  }

  // 履歴から選んだ表示名を手入力で置き換えたら、従来のハンドルからリンクを作れる。
  author.value = '@typed';
  author.dispatchEvent(new Event('input'));
  assert.equal(field.value, site + '/@typed');
  assert.equal(channel.change(), undefined);

  field.value = '';
  field.dispatchEvent(new Event('input'));
  channel.setVideo('');
  channel.setVideo(first);
  assert.equal(field.value, '');
  assert.equal(channel.change(), '');
});

test('履歴を開いて古い投稿者を選び、外部サイトに画像を読み込まず確認後だけ保存する', async (t) => {
  const lookups: [string, string, number][] = [];
  const writes: Annotations[] = [];
  const candidate = { name: '選んだ投稿者', avatar: 'https://images.example/test.webp', site: 'x.com' };
  const { open, doc } = editor(
    t,
    async () => assert.fail('unexpected autosave'),
    [],
    async (_, changes) => {
      writes.push(changes);
    },
    false,
    async (query, id, offset) => {
      lookups.push([query, id, offset]);
      if (!offset) return Array.from({ length: 20 }, (_, i) => ({ name: '投稿者' + i, site: 'x.com' }));
      return [candidate];
    },
  );
  const draft = { ...tweet, review: { base: null } };
  const root = open(draft);
  await tick();
  assert.deepEqual(lookups, []);
  assert.equal(doc.getElementById('truefav-capture-panel')!.shadowRoot, null);
  assert.equal(root.querySelector('.tf-author')!.closest('label'), null);

  root.querySelector<HTMLButtonElement>('.tf-history-toggle')!.click();
  await tick();
  assert.deepEqual(lookups, [['', tweet.id, 0]]);
  const more = root.querySelector<HTMLButtonElement>('.tf-history-more')!;
  assert.equal(more.hidden, false);
  more.click();
  await tick();
  assert.deepEqual(lookups[1], ['', tweet.id, 20]);
  assert.equal(more.hidden, true);
  assert.equal(root.querySelector('.tf-history img'), null);
  const choices = root.querySelectorAll<HTMLButtonElement>('.tf-history-pair');
  assert.equal(choices.length, 21);
  choices[20].click();
  assert.equal(root.querySelector<HTMLInputElement>('[name=author]')!.value, candidate.name);
  assert.equal(root.querySelector('.tf-author-preview img'), null);
  assert.deepEqual(writes, []);
  root.querySelector<HTMLButtonElement>('.done')!.click();
  await tick();
  assert.deepEqual(writes, [{ authorOverride: candidate.name, avatarOverride: candidate.avatar }]);
});

test('自動保存でも履歴から名前とアイコンを個別に選び、アイコンだけ解除できる', async (t) => {
  const writes: Annotations[] = [];
  const avatar = 'data:image/webp;base64,' + red;
  const { open } = editor(
    t,
    async (_, changes) => {
      writes.push(changes);
    },
    [],
    undefined,
    false,
    async () => [{ name: '別名', avatar, site: 'x.com' }],
  );
  for (const field of ['name', 'icon']) {
    const root = open(tweet);
    root.querySelector<HTMLButtonElement>('.tf-history-toggle')!.click();
    await tick();
    root.querySelector<HTMLButtonElement>('.tf-history-' + field)!.click();
    root.querySelector<HTMLButtonElement>('.done')!.click();
    await tick();
  }

  const root = open({ ...tweet, avatarOverride: avatar });
  root.querySelector<HTMLButtonElement>('.tf-avatar-reset')!.click();
  root.querySelector<HTMLButtonElement>('.done')!.click();
  await tick();
  assert.deepEqual(writes, [{ authorOverride: '別名' }, { avatarOverride: avatar }, { avatarOverride: '' }]);
});

test('保存確認中は履歴だけを閉じられ、画像の変換中に確定しても下書きを失わない', async (t) => {
  const writes: Annotations[] = [];
  const { open, win, write } = editor(
    t,
    async () => assert.fail('unexpected autosave'),
    [],
    async (_, changes) => {
      writes.push(changes);
    },
    true,
    async () => [],
  );
  const root = open({ ...tweet, review: { base: null } });
  write('編集中のメモ');
  root.querySelector<HTMLButtonElement>('.tf-history-toggle')!.click();
  await tick();
  const search = root.querySelector<HTMLInputElement>('.tf-history-search')!;
  search.dispatchEvent(
    new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }) as unknown as Event,
  );
  assert.equal(root.querySelector<HTMLElement>('.tf-history')!.hidden, true);
  assert.ok(search.isConnected);

  // 読み込みに失敗する画像を選び、処理中のクリックが無視されることを確認する。
  const drop = new win.Event('drop', { bubbles: true });
  const file = new win.File(['not an image'], 'sample.txt', { type: 'text/plain' });
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [file] } });
  root.querySelector('.tf-author-tools')!.dispatchEvent(drop as unknown as Event);
  const done = root.querySelector<HTMLButtonElement>('.done')!;
  done.click();
  assert.deepEqual(writes, []);
  await tick();
  assert.match(root.querySelector('.tf-author-status')!.textContent!, /画像ファイル/);
  done.click();
  await tick();
  assert.deepEqual(writes, [{ memo: '編集中のメモ' }]);
});

test('manual reviews keep editable fields without repeating the service policy', (t) => {
  const { open } = editor(t, async () => assert.fail('unexpected write'), [], undefined, true);
  const reddit = posts.find((p) => p.url.includes('reddit.com'))!;
  for (const [post, label] of [
    [reel, 'キャプション'],
    [reddit, '投稿本文'],
  ] as const) {
    const panel = open({ ...post, review: { base: null } });
    assert.doesNotMatch(panel.querySelector('.panel')!.textContent!, /利用規約|自動取得しません/);
    assert.ok(panel.querySelector('input[name=author]'));
    assert.equal(panel.querySelector('textarea[name=text]')!.closest('label')!.textContent, label);
  }
  assert.doesNotMatch(
    open({ ...tweet, review: { base: null } }).querySelector('.panel')!.textContent!,
    /利用規約/,
  );
});

test('the extension review window includes attachments in the confirmed patch only', async (t) => {
  const calls: Annotations[] = [];
  const { open } = editor(
    t,
    async () => assert.fail('unexpected write'),
    [],
    async (_, changes) => {
      calls.push(changes);
    },
    true,
  );
  const draft = { ...reel, attachments: attached(), review: { base: null } };
  const first = open(draft);
  first.querySelectorAll<HTMLButtonElement>('.tf-remove')[1].click();
  first.querySelector<HTMLButtonElement>('.cancel')!.click();
  assert.equal(calls.length, 0);
  const again = open(draft);
  assert.equal(again.querySelectorAll('.tf-thumb').length, 2);
  again.querySelectorAll<HTMLButtonElement>('.tf-remove')[1].click();
  again.querySelector<HTMLButtonElement>('.done')!.click();
  await tick();
  assert.deepEqual(calls, [{ attachments: { images: [{ data: red }], cover: 0 } }]);
});

test('confirmation mode drops edits on cancel, escape, outside click and replacement without autosave', async (t) => {
  const fail = async () => assert.fail('unconfirmed write');
  const { open, write, win, anchor } = editor(t, fail, ['候補'], fail);
  const draft = { ...tweet, review: { base: null } };
  for (const via of ['cancel', 'close', 'escape', 'outside', 'replace']) {
    const root = open(draft, false);
    assert.equal(root.querySelector('.tf-picker'), null);
    assert.equal(root.querySelector('.done')!.textContent, '保存する');
    assert.ok(!root.textContent?.includes('投稿を保存しました'));
    write('破棄する');
    await tick();
    root.querySelector<HTMLButtonElement>('.suggestions button')!.click();
    const memo = root.querySelector<HTMLTextAreaElement>('[name=memo]')!;
    memo.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }) as unknown as Event);
    assert.ok(memo.isConnected);
    if (via === 'cancel') await new Promise((resolve) => setTimeout(resolve, 540));
    if (via === 'replace') open(draft);
    else if (via === 'escape')
      win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
    else if (via === 'outside')
      anchor.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true }) as unknown as Event);
    else root.querySelector<HTMLButtonElement>('.' + via)!.click();
    assert.ok(!memo.isConnected);
  }
});

test('保存時に拡張機能の内部エラーを表示せず、再試行できる状態で下書きを残す', async (t) => {
  const { open, write } = editor(
    t,
    async () => assert.fail('autosave'),
    [],
    async () => {
      throw new Error('runtime.sendMessage: Extension context invalidated');
    },
  );
  const root = open({ ...tweet, review: { base: null } });
  write('保存前の内容');
  const save = root.querySelector<HTMLButtonElement>('.done')!;
  save.click();
  await tick();
  assert.equal(root.querySelector('.status')!.textContent, '保存できませんでした。もう一度お試しください。');
  assert.equal(root.querySelector<HTMLTextAreaElement>('[name=memo]')!.value, '保存前の内容');
  assert.equal(save.disabled, false);
});

test('save requires an explicit click, sends one complete draft, and allows retry after failure', async (t) => {
  const calls: Annotations[] = [];
  const draft = { ...tweet, review: { base: null } };
  const { open, write } = editor(
    t,
    async () => assert.fail('autosave'),
    [],
    async (item, changes) => {
      assert.equal(item, draft);
      calls.push(changes);
      if (calls.length === 1) throw new UserError('保存エラー');
    },
  );
  const root = open(draft);
  const author = root.querySelector<HTMLInputElement>('[name=author]')!;
  assert.equal(author.value, tweet.kind === 'post' ? tweet.author.name : '');
  author.value = '著者';
  root.querySelector<HTMLTextAreaElement>('[name=text]')!.value = '編集した本文';
  write('手入力メモ');
  root.querySelector<HTMLInputElement>('[name=tag]')!.value = '保存時のタグ';
  const done = root.querySelector<HTMLButtonElement>('.done')!;
  done.click();
  done.click();
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(root.querySelector('.status')!.textContent, '保存エラー');
  assert.deepEqual(calls[0], {
    authorOverride: '著者',
    text: '編集した本文',
    memo: '手入力メモ',
    tags: [...tweet.tags, '保存時のタグ'],
  });
  done.click();
  await tick();
  assert.deepEqual(calls[0], calls[1]);
  assert.ok(!done.isConnected);
});

test('after a like the memo is editable, supports Japanese composition and saves together with a tag', async (t) => {
  const calls: [string, Annotations][] = [];
  const { open, write, win, doc } = editor(t, async (id, change) => {
    calls.push([id, change]);
  });
  const root = open(reel);
  const memo = root.querySelector<HTMLTextAreaElement>('[name="memo"]')!;
  assert.equal(memo.value, reel.memo);
  assert.equal(doc.getElementById('truefav-capture-panel')!.shadowRoot, null);
  write('みず', true);
  memo.dispatchEvent(
    new win.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true }) as unknown as Event,
  );
  assert.equal(calls.length, 0);
  assert.ok(memo.isConnected);
  write('水辺の光\n参考にする');
  root.querySelector<HTMLInputElement>('[name="tag"]')!.value = '構図';
  memo.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }) as unknown as Event);
  assert.equal(memo.isConnected, false);
  assert.deepEqual(calls, [[reel.id, { memo: '水辺の光\n参考にする', tags: [...reel.tags, '構図'] }]]);
});

test('the save panel hides source chips and suggestions but keeps the source when tags change', async (t) => {
  const calls: Annotations[] = [];
  const { open } = editor(
    t,
    async (_, patch) => {
      calls.push(patch);
    },
    ['X.COM', 'www.twitter.com', '読書', 'Node.js'],
  );
  const root = open({ ...tweet, tags: ['x.com', '旅行'] });
  await tick();
  assert.equal(root.querySelector('.selected')!.textContent, '旅行 ×');
  assert.deepEqual(
    [...root.querySelectorAll('.suggestions button')].map((node) => node.textContent),
    ['＋ 読書', '＋ Node.js'],
  );
  root.querySelector<HTMLButtonElement>('.suggestions button')!.click();
  await tick();
  root.querySelector<HTMLButtonElement>('.chip.active')!.click();
  await tick();
  assert.deepEqual(calls, [{ tags: ['x.com', '旅行', '読書'] }, { tags: ['x.com', '読書'] }]);
  const only = open({ ...tweet, tags: ['x.com'] });
  await tick();
  assert.equal(only.querySelector('.selected')!.childElementCount, 0);
  assert.equal(only.querySelector('.suggestions')!.textContent?.includes('x.com'), false);
});

test('post fields start with available data and never submit untouched values', async (t) => {
  const calls: Annotations[] = [];
  const { open, win } = editor(t, async (_, change) => {
    calls.push(change);
  });
  for (const item of posts) {
    if (item.kind === 'bookmark' && !item.social && !item.pixiv) continue;
    const root = open(item);
    const name = root.querySelector<HTMLInputElement>('[name="author"]')!.value;
    const text = root.querySelector<HTMLTextAreaElement>('[name="text"]')!.value;
    if (item.kind === 'post') assert.equal(name, item.author.name);
    else if (item.social?.author) assert.equal(name, item.social.author.name);
    else if (item.pixiv) assert.equal(name, item.pixiv.author);
    assert.equal(text, item.kind === 'bookmark' && item.pixiv ? '' : item.text);
  }
  assert.ok(reel.kind === 'bookmark');
  const root = open({ ...reel, instagram: undefined, text: '' });
  assert.equal(calls.length, 0);
  for (const [key, value] of [
    ['author', '青空'],
    ['text', '雲の切れ間'],
  ]) {
    const field = root.querySelector<HTMLInputElement>('[name="' + key + '"]')!;
    assert.equal(field.value, '');
    field.value = value;
    field.dispatchEvent(new win.InputEvent('input') as unknown as Event);
  }
  root.querySelector<HTMLButtonElement>('.done')!.click();
  assert.deepEqual(calls, [{ authorOverride: '青空', text: '雲の切れ間' }]);
});

test('autosave serializes edits and flushes to the original post when a new panel opens', async (t) => {
  const calls: [string, Annotations][] = [];
  let finish!: () => void;
  const first = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const { open, write, win, anchor } = editor(t, async (id, patch) => {
    calls.push([id, patch]);
    if (calls.length === 1) await first;
  });
  open(tweet);
  write('初稿');
  await new Promise((resolve) => setTimeout(resolve, 560));
  assert.deepEqual(calls, [[tweet.id, { memo: '初稿' }]]);
  write('追記したメモ');
  open(reel);
  finish();
  await tick();
  assert.deepEqual(calls[1], [tweet.id, { memo: '追記したメモ' }]);
  write('');
  anchor.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true }) as unknown as Event);
  assert.deepEqual(calls[2], [reel.id, { memo: '' }]);
});

test('no memo is submitted on dismissal or when disabled, and failed edits can be retried', async (t) => {
  const calls: Annotations[] = [];
  const { open, write } = editor(t, async (_, patch) => {
    calls.push(patch);
    if (calls.length === 1) throw new Error('offline');
  });
  open(reel).querySelector<HTMLButtonElement>('.done')!.click();
  const hidden = open(tweet, false);
  assert.equal(hidden.querySelector('textarea'), null);
  hidden.querySelector<HTMLButtonElement>('.close')!.click();
  assert.equal(calls.length, 0);
  const root = open(reel);
  write('再試行する内容');
  root.querySelector<HTMLButtonElement>('.chip.active')!.click();
  await tick();
  const retry = root.querySelector<HTMLButtonElement>('.retry')!;
  assert.equal(retry.hidden, false);
  retry.click();
  await tick();
  assert.equal(calls[1].memo, '再試行する内容');
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(retry.hidden, true);
});
