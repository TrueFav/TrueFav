import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { Window } from 'happy-dom';
import { appendQuote, quoteAction, quoteMenu, sharedQuote } from '../src/lib/quote';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { markdownChecklist, markdownDetails, renderMarkdown } from '../src/lib/markdown';
import { importReceipt } from '../src/lib/mobile-inbox';
import { request } from '../src/lib/indexed-db';
import { noteUrl } from '../src/lib/note-url';
import { prepareCapture } from '../src/lib/profile-capture-draft';
import {
  commitReview,
  listRecords,
  removePosts,
  saveBookmark,
  updateMemo,
  updateTrash,
} from '../src/lib/repository';
import { SavedLinkError } from '../src/lib/saved-link';
import { quoteButton } from '../src/ui/quote-action';
import { attached } from './image-fixture';

const url = 'https://example.org/walk';
const title = '散歩道';
const text = '野鳥の声\n木陰のベンチ';
const expected = '> 野鳥の声\n> 木陰のベンチ\n\n— 散歩道 <https://example.org/walk>';
const draft = { url, title, text };
const capture = { kind: 'bookmark', mode: 'quote', draft } as const;
const shared = () => ({
  receiptId: crypto.randomUUID(),
  receivedAt: '2026-11-09T10:11:12.000Z',
  text: text + '\n' + url,
  title,
  quote: true,
});

test('引用の出典と行を残す。選択文を内部リンク、チェック欄、タグ、非表示のコメントにしない', (t) => {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  assert.equal(appendQuote(undefined, draft), expected);
  assert.equal(appendQuote(expected + '\n\n追加', draft), expected + '\n\n追加');
  const sample = '- [ ] [[private]] #secret\n![cover](file.webp)\n%%本文%%\n<!-- メモ -->';
  const memo = appendQuote(undefined, { ...draft, text: sample });
  assert.deepEqual(markdownDetails(memo), { references: [], tags: new Set() });
  assert.deepEqual(markdownChecklist(memo), []);
  const html = renderMarkdown(memo, { document: window.document as unknown as Document });
  assert.equal(html.querySelector('blockquote')?.textContent, sample);
  assert.equal(html.querySelector('a')?.href, url);
  assert.equal(html.querySelector('img'), null);
  for (const bad of [
    '',
    'javascript:alert(1)',
    'https://user:pass@example.com',
    'https://notes.truefav.invalid/',
  ]) {
    assert.throws(() => appendQuote('', { ...draft, url: bad }));
  }
  assert.throws(() => appendQuote('', { ...draft, text: ' \n ' }));
  assert.throws(() => appendQuote('x'.repeat(99995), draft));
});

test('共有画面の最終行に明記された出典だけを使い、文中のURL・タイトルから推測しない', () => {
  assert.deepEqual(sharedQuote(text + '\r\n' + url, title), draft);
  for (const sample of [
    text,
    url,
    text + ' ' + url,
    text + '\nhttps://u:p@example.org',
    text + '\n' + url + ' ' + url,
  ]) {
    assert.deepEqual(sharedQuote(sample, url), { text: sample, title: url });
  }
});

test('5言語で右クリックと編集画面の引用操作が読める', (t) => {
  const before = currentLanguage();
  t.after(() => setLanguage(before));
  for (const label of [quoteMenu, () => quoteAction(true), () => quoteAction(false)]) {
    const values = Object.keys(languages).map((lang) => {
      setLanguage(lang);
      return label();
    });
    assert.equal(new Set(values).size, 5);
  }
});

test('Web・アプリの共通ボタンは本人が押したときだけ概要を移し、上限エラー時に入力を失わない', (t) => {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  for (const [key, value] of Object.entries({ document: window.document, Event: window.Event })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const fields = {
    url: document.createElement('input'),
    title: document.createElement('input'),
    desc: document.createElement('textarea'),
    memo: document.createElement('textarea'),
  };
  const messages: string[] = [];
  const move = quoteButton(
    fields,
    () => false,
    (msg) => messages.push(msg),
  );
  document.body.append(fields.url, fields.title, fields.desc, fields.memo, move);
  assert.ok(move.hidden);
  fields.title.value = title;
  fields.url.value = url;
  fields.desc.value = text;
  fields.desc.dispatchEvent(new Event('input'));
  assert.ok(!move.hidden);
  assert.equal(fields.memo.value, '');
  fields.memo.value = 'x'.repeat(99995);
  move.click();
  assert.equal(messages.length, 1);
  assert.equal(fields.desc.value, text);
  assert.equal(fields.memo.value.length, 99995);
  fields.memo.value = '手書き';
  move.click();
  assert.equal(fields.memo.value, '手書き\n\n' + expected);
  assert.equal(fields.desc.value, '');
  assert.ok(move.hidden);
});

describe('選択文を通常のメモとして保存', () => {
  const reset = async () => {
    assert.equal(indexedDB, memory);
    await request(memory.deleteDatabase('truefav'));
  };
  beforeEach(reset);
  after(reset);

  test('拡張は即時保存でも確認必須。再送で重ねず、保存済みのタイトル・説明・添付・タグを残す', async () => {
    const fresh = await prepareCapture(capture, false);
    assert.equal(fresh.review?.quote, true);
    assert.equal(fresh.memo, expected);
    assert.equal(fresh.text, '');
    assert.deepEqual(await listRecords(), []);
    const old = await saveBookmark(
      { url, title: '手動の名前', text: '説明', memo: '既存  \n', tags: ['旅行'], attachments: attached() },
      'new',
    );
    await assert.rejects(commitReview(fresh, {}));
    const review = await prepareCapture(capture, true);
    assert.equal(review.review?.base, old.updatedAt);
    await commitReview(review, {});
    const [row] = await listRecords();
    assert.equal(row.kind === 'bookmark' && row.title, '手動の名前');
    assert.equal(row.text, old.text);
    assert.deepEqual(row.tags, old.tags);
    assert.deepEqual(row.attachments, old.attachments);
    assert.equal(row.memo, old.memo + '\n\n' + expected);
    assert.equal(row.savedAt, old.savedAt);
    assert.ok(!('review' in row));
    await assert.rejects(prepareCapture(capture, true), SavedLinkError);
    const changed = await prepareCapture(
      { ...capture, draft: { ...draft, text: '続き', url: url + '?utm_source=demo' } },
      true,
    );
    assert.equal(changed.id, old.id);
    await updateMemo(row.id, 'ほかのタブ');
    await assert.rejects(commitReview(changed, {}));
    assert.equal((await listRecords())[0].memo, 'ほかのタブ');
  });

  test('Androidの引用は通信せず、説明・入力済みメモ・新しいタグを保つ。再送で重ねず、他の保存先へ流さない', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      throw Error('unexpected network');
    });
    const input = { ...shared(), memo: '自分の感想', tags: ['散歩'] };
    const first = await importReceipt(input);
    assert.equal(first.status, 'added');
    assert.equal((await importReceipt(input)).status, 'duplicate');
    const [old] = await listRecords();
    assert.equal(old.memo, expected + '\n\n自分の感想');
    assert.equal(old.text, '');
    assert.equal(old.url, url);
    assert.ok(!('quote' in old));
    const again = { ...shared(), title: '別の題名', text: '続き\n' + url, tags: ['木'] };
    assert.equal((await importReceipt(again)).status, 'added');
    assert.equal((await importReceipt(again)).status, 'duplicate');
    const [next] = await listRecords();
    assert.ok(next.kind === 'bookmark' && next.title === title);
    assert.deepEqual(next.tags, [...old.tags, '木']);
    assert.ok(next.memo?.startsWith(old.memo + '\n\n> 続き'));
    await assert.rejects(importReceipt({ ...again, destination: 'choose' }));
    await assert.rejects(importReceipt({ ...again, quote: 'true' }));
    assert.equal(fetch.mock.callCount(), 0);
    await updateTrash([next], 'move');
    await assert.rejects(prepareCapture(capture, true), SavedLinkError);
    assert.equal((await importReceipt(input)).status, 'conflict');
    await removePosts([next.id]);
    assert.equal((await importReceipt(input)).status, 'conflict');
    assert.ok((await listRecords())[0].deletedAt);
  });

  test('出典なしは受信IDの独立したメモ。通常のテキスト共有では引用しない', async () => {
    const input = { ...shared(), text: text + ' ' + url };
    assert.equal((await importReceipt(input)).status, 'added');
    assert.equal((await importReceipt(input)).status, 'duplicate');
    const [note] = await listRecords();
    assert.equal(note.url, noteUrl(input.receiptId));
    assert.equal(note.memo, '> 野鳥の声\n> 木陰のベンチ ' + url);
    const plain = await importReceipt({ ...shared(), quote: undefined });
    const row = (await listRecords()).find((card) => card.id === plain.id);
    assert.equal(row?.text, text);
    assert.equal(row?.memo, undefined);
  });
});
