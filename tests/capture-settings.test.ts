import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import {
  actionSettingsKey,
  captureActions,
  captureOrigins,
  socialLabel,
  socialSource,
  supportedActions,
  type CaptureService,
} from '../src/lib/social';
import { getCaptureActions, getMeta, savePost, setCaptureActions, setMeta } from '../src/lib/repository';
import { createBookmark } from '../src/lib/bookmark';
import { startSocialCapture } from '../src/content/social';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';

test('connected services offer independent actions, Meta and Reddit stay manual, X comes first and preserves its existing default', () => {
  const services = Object.keys(captureOrigins) as CaptureService[];
  assert.equal(services[0], 'x');
  assert.equal(services.length, 12);
  for (const site of services) {
    const all = supportedActions(site);
    assert.deepEqual(
      all,
      site === 'youtube' || site === 'niconico' ? ['like', 'bookmark', 'later'] : ['like', 'bookmark'],
    );
    if (site === 'instagram' || site === 'threads' || site === 'reddit') {
      assert.deepEqual(captureActions(site), []);
      assert.deepEqual(captureActions(site, all), []);
      continue;
    }
    assert.deepEqual(captureActions(site), site === 'x' ? ['like'] : all);
    for (const key of all) assert.deepEqual(captureActions(site, [key, key, 'wrong']), [key]);
    assert.deepEqual(captureActions(site, []), []);
  }
  assert.deepEqual(captureActions('instagram', ['later']), []);
});

test('each instance remembers its own choices including an empty selection and X shares both hostnames', async () => {
  const a = 'https://a.example',
    b = 'https://b.example';
  const backup = await getMeta(actionSettingsKey(captureOrigins.x));
  try {
    await setCaptureActions('x', captureOrigins.x, ['bookmark']);
    assert.deepEqual(await getCaptureActions('x', 'https://twitter.com'), ['bookmark']);
    await setCaptureActions('misskey', a, ['like']);
    await setCaptureActions('misskey', b, []);
    assert.deepEqual(await getCaptureActions('misskey', a), ['like']);
    assert.deepEqual(await getCaptureActions('misskey', b), []);
    assert.deepEqual(await getCaptureActions('misskey', captureOrigins.misskey), ['like', 'bookmark']);
  } finally {
    await setMeta(actionSettingsKey(captureOrigins.x), backup);
  }
});

test('X bookmarks keep the original save time and edits across repeated captures and backups', async () => {
  const post = {
    kind: 'post' as const,
    source: 'bookmark' as const,
    id: '5151151322',
    url: 'https://x.com/test/status/5151151322',
    author: { name: 'テスト', handle: 'test' },
    postedAt: null,
    text: '本文',
    media: [],
    links: [],
  };
  const first = await savePost({ ...post, source: 'like', tags: ['資料'] });
  const next = await savePost(post);
  assert.equal(next.savedAt, first.savedAt);
  assert.deepEqual(next.tags, first.tags);
  for (const [fmt, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    assert.deepEqual(parseImport(encode([next]), fmt).posts, [next]);
  }
});

function youtubePage(enabled = (_key: string) => true) {
  const url = captureOrigins.youtube + '/watch?v=demo1234567';
  const win = new Window({ url });
  const doc = win.document as unknown as Document;
  let click!: (event: unknown) => void;
  const stub = {
    defaultView: win,
    addEventListener(name: string, fn: typeof click) {
      if (name === 'click') click = fn;
    },
    removeEventListener() {},
  } as unknown as Document;
  const actions: string[] = [];
  const stop = startSocialCapture(stub, {
    enabled,
    async save(link, key) {
      assert.equal(link, url);
      actions.push(key);
      return createBookmark({ url: link, title: '', text: '' });
    },
    saved() {},
    failed(error) {
      throw error;
    },
  });
  return {
    url,
    doc,
    actions,
    click: (target: Element) => click({ isTrusted: true, button: 0, target }),
    navigate: () => win.happyDOM.setURL(captureOrigins.youtube + '/watch?v=other123456'),
    async close() {
      stop();
      await win.happyDOM.close();
    },
  };
}

test('YouTube can record only Watch Later even if playlist capture is disabled', async () => {
  const { doc, url, click, actions, close } = youtubePage((key) => key === 'later');
  try {
    doc.body.innerHTML =
      '<ytd-watch-metadata><button aria-label="高評価" aria-pressed="false"></button><button aria-label="保存"></button></ytd-watch-metadata>' +
      '<ytd-add-to-playlist-renderer><button role="checkbox" aria-checked="false">音楽</button>' +
      '<ytd-playlist-add-to-option-renderer><tp-yt-paper-checkbox role="checkbox" aria-checked="false">後で見る</tp-yt-paper-checkbox></ytd-playlist-add-to-option-renderer></ytd-add-to-playlist-renderer>';
    for (const target of doc.querySelectorAll('button,tp-yt-paper-checkbox')) {
      click(target);
      if (target.hasAttribute('aria-checked')) target.setAttribute('aria-checked', 'true');
      if (target.hasAttribute('aria-pressed')) target.setAttribute('aria-pressed', 'true');
    }
    await new Promise((resolve) => setTimeout(resolve, 830));
    assert.deepEqual(actions, ['later']);
    assert.equal(socialLabel(socialSource(url, actions)!), 'YouTube · 後で見る');
    assert.equal(
      socialLabel(socialSource(captureOrigins.niconico + '/watch/sm991', ['later', 'bookmark'])!),
      'ニコニコ動画 · マイリスト・あとで見る',
    );
  } finally {
    await close();
  }
});

// 新しい保存先のメニューは、チェックボックスの代わりに項目名の末尾で状態を伝える。
function playlistMenu(enabled?: (key: string) => boolean) {
  const page = youtubePage(enabled);
  page.doc.body.innerHTML = `
    <ytd-watch-metadata>
      <button id="more" aria-label="その他の操作"></button>
      <button id="save" aria-label="再生リストに保存" aria-pressed="false"></button>
    </ytd-watch-metadata>
    <yt-sheet-view-model><div role="menuitem" id="save-in-menu">保存</div></yt-sheet-view-model>
    <div role="group" aria-label="動画の保存先...">
      <h2>保存先...</h2>
      <div role="menu">
        <div id="later" role="menuitem" aria-label="Watch later, 非公開, 選択されていません"><span>後で見る</span></div>
        <yt-list-item-view-model><div id="list" role="menuitem" aria-label="工作, 限定公開, 選択されていません"><span>工作</span></div></yt-list-item-view-model>
        <div id="existing" role="menuitem" aria-label="既存, 公開, 選択されています"></div>
      </div>
      <button>新しい再生リストを作成</button>
    </div>`;
  const find = (selector: string) => page.doc.querySelector(selector)!;
  return { ...page, find, press: (selector: string) => page.click(find(selector)) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 850));

test('YouTubeの高評価・保存・保存先の装飾アイコンを押した場合も状態変化を確認して保存する', async () => {
  const { press, find, actions, close } = playlistMenu();
  try {
    find('ytd-watch-metadata').insertAdjacentHTML(
      'afterbegin',
      '<like-button-view-model><button id="like" aria-label="他 567 人もこの動画を高く評価しました" aria-pressed="false"></button></like-button-view-model>',
    );
    for (const id of ['like', 'save', 'list']) {
      find('#' + id).insertAdjacentHTML('afterbegin', '<span aria-hidden="true"><svg><path/></svg></span>');
    }

    press('#like path');
    find('#like').setAttribute('aria-pressed', 'true');
    await Promise.resolve();
    press('#save path');
    press('#list path');
    assert.deepEqual(actions, []);
    find('#list').setAttribute('aria-label', '工作, 限定公開, 選択されています');
    await settle();
    assert.deepEqual(actions, ['like', 'bookmark']);
  } finally {
    await close();
  }
});

test('YouTube reads the menu item state and distinguishes Watch later in a Japanese menu', async () => {
  const { press, find, actions, close } = playlistMenu();
  try {
    press('#save');
    press('#later span');
    find('#later').setAttribute('aria-label', 'Watch later, 非公開, 選択されています');
    press('#list span');
    await Promise.resolve();
    find('#list').setAttribute('aria-label', '工作, 限定公開, 選択されています');
    await settle();
    assert.deepEqual(actions, ['later', 'bookmark']);
  } finally {
    await close();
  }
});

test('YouTube follows a replacement in the save menu opened via more actions', async () => {
  const { press, find, actions, close } = playlistMenu();
  try {
    press('#more');
    press('#save-in-menu');
    press('#list span');
    find('#list').outerHTML = '<div role="menuitem" aria-label="工作, 限定公開, 選択されています"></div>';
    await settle();
    assert.deepEqual(actions, ['bookmark']);
  } finally {
    await close();
  }
});

test('YouTube ignores opening, removal, an unrelated toast and a rolled-back selection', async () => {
  const { doc, press, find, actions, close } = playlistMenu();
  try {
    press('#save');
    find('#save').setAttribute('aria-pressed', 'true');
    press('#existing');
    find('#existing').setAttribute('aria-label', '既存, 公開, 選択されていません');
    press('#list');
    find('#list').setAttribute('aria-label', '工作, 限定公開, 選択されています');
    await Promise.resolve();
    find('#list').setAttribute('aria-label', '工作, 限定公開, 選択されていません');
    doc.body.insertAdjacentHTML('beforeend', '<div role="status">「別のリスト」に保存しました</div>');
    await settle();
    assert.deepEqual(actions, []);
  } finally {
    await close();
  }
});

test('YouTube accepts a fresh success message after the menu closes, even with only Watch Later enabled', async () => {
  const { doc, press, find, actions, close } = playlistMenu((key) => key === 'later');
  try {
    press('#save');
    press('#later');
    find('[role="group"]').remove();
    doc.body.insertAdjacentHTML(
      'beforeend',
      '<ytd-notification-action-renderer>「後で見る」に保存しました</ytd-notification-action-renderer>',
    );
    await settle();
    assert.deepEqual(actions, ['later']);
  } finally {
    await close();
  }
});

test('YouTube requires a matching video and ignores selection after navigating away', async () => {
  const { press, find, actions, navigate, close } = playlistMenu();
  try {
    press('#later');
    find('#later').setAttribute('aria-label', 'Watch later, 非公開, 選択されています');
    press('#save');
    press('#list');
    find('#list').setAttribute('aria-label', '工作, 限定公開, 選択されています');
    await Promise.resolve();
    navigate();
    await settle();
    assert.deepEqual(actions, []);
  } finally {
    await close();
  }
});

test('YouTube checks a direct Watch Later action belongs to this player, not a related video', async () => {
  const { doc, press, actions, close } = playlistMenu();
  try {
    doc.body.insertAdjacentHTML(
      'beforeend',
      `
      <ytd-compact-video-renderer><button id="related" aria-label="その他の操作"></button></ytd-compact-video-renderer>
      <div role="menu"><div id="direct" role="menuitem">後で見るに保存</div></div>`,
    );
    press('#related');
    press('#direct');
    doc.body.insertAdjacentHTML('beforeend', '<div role="status">後で見るに保存しました</div>');
    await settle();
    assert.deepEqual(actions, []);

    press('#more');
    press('#direct');
    doc.body.insertAdjacentHTML('beforeend', '<div role="status">Saved to Watch later 2</div>');
    await settle();
    assert.deepEqual(actions, []);
    doc.body.insertAdjacentHTML(
      'beforeend',
      '<div role="status">Saved to Watch later<button>Undo</button></div>',
    );
    await settle();
    assert.deepEqual(actions, ['later']);
  } finally {
    await close();
  }
});

test('YouTube observes aria-selected, honors a disabled action and ignores a similar list name', async () => {
  const { press, find, actions, close } = playlistMenu((key) => key === 'bookmark');
  try {
    press('#save');
    press('#later');
    find('#later').setAttribute('aria-label', 'Watch later, 非公開, 選択されています');
    find('#list').outerHTML =
      '<div id="similar" role="option" aria-label="Watch later 2" aria-selected="false"></div>';
    press('#similar');
    await Promise.resolve();
    find('#similar').setAttribute('aria-selected', 'true');
    await settle();
    assert.deepEqual(actions, ['bookmark']);
  } finally {
    await close();
  }
});
