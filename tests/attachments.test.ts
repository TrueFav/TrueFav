import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { MAX_BYTES, MAX_IMAGES, normalizeAttachments } from '../src/lib/attachments';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { attachmentEditor, prepareImage } from '../src/ui/attachments';
import { attached, alpha, red, blue } from './image-fixture';
import { filterPosts } from '../src/lib/query';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import {
  commitReview,
  listPosts,
  listRecords,
  removePosts,
  saveBookmark,
  savePost,
  updateAnnotations,
} from '../src/lib/repository';
import type { CapturedPost } from '../src/lib/types';

test('画像の形式エラーはファイルを選んだ時点の表示言語に合わせる', async (t) => {
  const original = currentLanguage();
  t.after(() => setLanguage(original));
  const file = new File(['text'], 'text.txt', { type: 'text/plain' });
  setLanguage('en');
  await assert.rejects(prepareImage(file), /image file.*AVIF/);
  setLanguage('ja');
  await assert.rejects(prepareImage(file), /画像ファイル.*AVIF/);
});

test('attachments only accept bounded still WebPs, valid covers and explicit consent', () => {
  assert.deepEqual(normalizeAttachments(attached()), attached());
  assert.equal(normalizeAttachments({ images: [] }), undefined);
  assert.deepEqual(normalizeAttachments({ images: [{ data: alpha, url: 'https://example.org' }] }), {
    images: [{ data: alpha }],
  });
  for (const images of [
    [{ data: 'https://example.org' }],
    [{ data: btoa('<svg/>') }],
    [{ data: red, share: 'true' }],
    [{ data: 'data:image/webp;base64,' + red }],
    [{ data: red.slice(0, -4) }],
    [{ data: 'A'.repeat(MAX_BYTES * 2) }],
    new Array(MAX_IMAGES + 1).fill({ data: blue }),
  ])
    assert.throws(() => normalizeAttachments({ images }));
  for (const cover of [-1, 2, 0.5, null]) assert.throws(() => normalizeAttachments({ ...attached(), cover }));
  const huge = Buffer.from(red, 'base64');
  huge.writeUInt16LE(4096, 26);
  assert.throws(() => normalizeAttachments({ images: [{ data: huge.toString('base64') }] }));
});

test('WebPを書き出せないときも縮小と上限を守り、アクセス拒否時には編集内容を残す', async (t) => {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const host = doc.createElement('section');
  const save = doc.createElement('button');
  let calls = 0,
    reads = 0,
    closed = 0;
  let failure = 'NotSupportedError';
  const sizes: number[] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        canvas,
        drawImage() {},
        getImageData() {
          ++reads;
          sizes.push(canvas.width);
          const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
          let seed = 41;
          for (let i = 0; i < data.length; ++i) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            data[i] = i % 4 === 3 ? 255 : seed >>> 24;
          }
          return { data };
        },
      };
    },
    toBlob() {
      ++calls;
      throw new DOMException('private browser diagnostic', failure);
    },
  };
  const create = doc.createElement.bind(doc);
  const document = { createElement: (tag: string) => (tag === 'canvas' ? canvas : create(tag)) };
  const createImageBitmap = async () => ({
    width: 640,
    height: 640,
    close() {
      ++closed;
    },
  });
  for (const [name, value] of Object.entries({ document, createImageBitmap })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => win.happyDOM.close());
  const editor = attachmentEditor(host, attached(), save);
  host.append(editor.panel);
  const file = new File(['image'], 'sample.png', { type: 'image/png' });
  await editor.add([file]);
  const pending = structuredClone(editor.changes());
  assert.equal(pending.attachments?.images.length, 3);
  assert.ok(atob(pending.attachments!.images[2].data).length <= MAX_BYTES);
  assert.ok(reads > 1 && sizes[1] < sizes[0]);
  assert.equal(calls, 1, '縮小のたびにブラウザの非対応形式を試さない');
  assert.equal(canvas.width, 0);

  failure = 'SecurityError';
  const before = reads;
  await editor.add([file]);
  assert.equal(reads, before);
  assert.equal(closed, 2);
  assert.equal(save.disabled, false);
  assert.deepEqual(editor.changes(), pending);
  const message = host.querySelector('.tf-message')!.textContent!;
  assert.match(message, /画像を変換できません/);
  assert.doesNotMatch(message, /private browser diagnostic/);
});

test('manual attachments survive captures and review, round-trip on both card types, and are removed with the card', async () => {
  const raw: CapturedPost = {
    kind: 'post',
    id: '881332489',
    author: { name: 'User', handle: 'user' },
    postedAt: null,
    url: 'https://x.com/user/status/881332489',
    text: '原文',
    source: 'like',
    links: [],
    media: [],
  };
  const draft = { url: 'https://www.instagram.com/reel/ImageFixture/', title: '', text: '' };
  const page = await saveBookmark(draft, 'capture', undefined, undefined, undefined, true);
  const post = await savePost(raw);
  try {
    await commitReview(page, { attachments: attached() });
    const reel = await saveBookmark(draft);
    assert.deepEqual(reel.attachments, attached());
    assert.deepEqual(filterPosts([reel], { kind: 'video' }), [reel]);
    assert.deepEqual(filterPosts([reel], { kind: 'image' }), [reel]);
    await updateAnnotations(post.id, { attachments: attached() });
    const repeat = await savePost(raw, true);
    assert.deepEqual(repeat.attachments, attached());
    delete repeat.attachments; // Not forwarded through a content script.
    await commitReview(repeat, { memo: '追記' });
    const x = (await listPosts()).find((p) => p.id === post.id)!;
    assert.deepEqual(x.attachments, attached());
    assert.deepEqual(filterPosts([x], { kind: 'image' }), [x]);
    assert.deepEqual(filterPosts([x], { kind: 'text' }), []);
    for (const [type, encode] of [
      ['json', exportJSON],
      ['csv', exportCSV],
    ] as const) {
      const result = parseImport(encode([reel, x]), type);
      assert.deepEqual(result.posts, [reel, x]);
    }
    assert.deepEqual((await saveBookmark({ ...draft, title: '変更' }, 'edit')).attachments, attached());
    const cleared = await saveBookmark({ ...draft, title: '変更', attachments: { images: [] } }, 'edit');
    assert.equal(cleared.attachments, undefined);
    assert.deepEqual(filterPosts([cleared], { kind: 'image' }), []);
    await assert.rejects(updateAnnotations(post.id, { attachments: { images: [{ data: 'abc' }] } }));
    await updateAnnotations(post.id, { attachments: { images: [] } });
    assert.equal((await listPosts()).find((p) => p.id === post.id)?.attachments, undefined);
    await updateAnnotations(post.id, { attachments: attached() });
  } finally {
    await removePosts([page.id, post.id]);
  }
  assert.equal((await listRecords()).find((p) => p.id === post.id)?.attachments, undefined);
});

test('editor handles paste, file drops, resizing, cover selection and sharing without mutating the original', async (t) => {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const frame = { width: 2560, height: 1280, close() {} };
  for (const [name, value] of Object.entries({ document: doc, createImageBitmap: async () => frame })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => win.happyDOM.close());
  const proto = win.HTMLCanvasElement.prototype as unknown as HTMLCanvasElement;
  const sizes: number[][] = [];
  const raw = Buffer.from(alpha, 'base64');
  const profile = Buffer.concat([raw.subarray(0, 30), Buffer.from('ICCP\x03\0\0\0rgb\0'), raw.subarray(30)]);
  profile[20] |= 0x20;
  profile.writeUInt32LE(profile.length - 8, 4);
  assert.throws(() => normalizeAttachments({ images: [{ data: profile.toString('base64') }] }));
  Object.defineProperties(proto, {
    getContext: { configurable: true, value: () => ({ drawImage() {} }) },
    toBlob: {
      configurable: true,
      value(this: HTMLCanvasElement, cb: BlobCallback, type: string) {
        sizes.push([this.width, this.height]);
        cb(
          new Blob(
            [sizes.length === 1 ? new Uint8Array(MAX_BYTES + 1) : sizes.length === 2 ? profile : raw],
            { type },
          ),
        );
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(proto, 'getContext');
    Reflect.deleteProperty(proto, 'toBlob');
  });
  const original = attached(),
    host = doc.createElement('section'),
    save = doc.createElement('button');
  const editor = attachmentEditor(host, original, save);
  doc.body.append(host);
  host.append(editor.panel);
  const file = new File([Buffer.from(red, 'base64')], 'test.webp', { type: 'image/webp' });

  async function send(type: 'drop' | 'paste', files: File[]) {
    const e = new win.Event(type, { cancelable: true });
    Object.defineProperty(e, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: { files } });
    host.dispatchEvent(e as unknown as Event);
    if (files.length && files[0].type.startsWith('image/')) assert.equal(e.defaultPrevented, true);
    else assert.equal(e.defaultPrevented, false);
    if (files.length === 1) assert.equal(save.disabled, true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(save.disabled, false);
  }

  await send('paste', []);
  assert.deepEqual(editor.changes(), {});
  await send('paste', [file]);
  assert.deepEqual(sizes[0], [1280, 640]);
  assert.ok(sizes[1][0] < 1280);
  await send('drop', [file]);
  assert.equal(editor.changes().attachments?.images.length, 4);
  await editor.add([file]);
  assert.match(host.querySelector('.tf-message')!.textContent!, /4枚/);
  host.querySelectorAll<HTMLButtonElement>('.tf-cover')[2].click();
  assert.equal(editor.changes().attachments?.cover, 2);
  const consent = host.querySelectorAll<HTMLInputElement>('.tf-share input')[2];
  assert.equal(consent.checked, false);
  consent.click();
  host.querySelector<HTMLButtonElement>('.tf-remove')!.click();
  assert.deepEqual(editor.changes().attachments, {
    images: [{ data: blue, share: true }, { data: alpha, share: true }, { data: alpha }],
    cover: 1,
  });
  host.querySelectorAll<HTMLButtonElement>('.tf-cover')[1].click();
  assert.equal(editor.changes().attachments?.cover, undefined);
  assert.deepEqual(original, attached());
  await assert.rejects(prepareImage(new File(['text'], 'text.txt', { type: 'text/plain' })), /画像/);

  // ブラウザ固有のエラー文には処理名が含まれる。編集欄に出すのは読み込み失敗の案内だけ。
  Object.defineProperty(proto, 'getContext', {
    configurable: true,
    value() {
      throw new DOMException('getContext: unsupported colorSpace');
    },
  });
  await editor.add([file]);
  assert.equal(host.querySelector('.tf-message')!.textContent, '画像を読み込めませんでした。');
  assert.equal(editor.changes().attachments?.images.length, 3);
  assert.equal(save.disabled, false);
});
