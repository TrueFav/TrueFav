import { markdownScript } from './markdown';
import { markdownLinks } from './markdown-links';

// この2つは書き出したファイルだけで動く固定のリソース。外部モジュールや本体の保存領域は使わない。
// 言語やライブラリの内容はスクリプトと分離し、閲覧時にテキストとして読み取る。
export const readerStyle = String.raw`
* { box-sizing: border-box; }
[hidden] { display: none !important; }
:root {
  --ink: #392f2b; --muted: #79665b; --edge: #e7dacf; --paper: #fffefb;
  --accent: #a7452d; --peach: #fbeee7; --canvas: #faf7f2; --soft: #f6f3ea;
  color: var(--ink); background: var(--canvas); font: 16px/1.7 system-ui, sans-serif;
  overflow-wrap: anywhere; scrollbar-gutter: stable;
}
body { max-width: 908px; margin: auto; padding: 0 24px 64px; }
header, .brand, .stats, nav, .source, .tags, .images, #save-backup { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
header, .stats, .source { justify-content: space-between; }
header { padding: 24px 0; border-bottom: 1px solid var(--edge); }
.brand { font: bold 23px Georgia, serif; letter-spacing: -.6px; }
input, select, button { color: inherit; font: inherit; }
input, select, button, article { background: var(--paper); border: 1px solid var(--edge); border-radius: 10px; }
button, summary { cursor: pointer; }
button, select { font-size: .875rem; padding: 8px 14px; }
button:hover:not(:disabled), summary:hover { color: var(--accent); border-color: var(--accent); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
button:disabled { opacity: .55; cursor: default; }
h1 { margin: 30px 0 4px; font-size: clamp(1.4rem, 4vw, 1.9rem); letter-spacing: -.02em; }
p { margin: 0; white-space: pre-wrap; }
.subtle, .stats, .source, .original { color: var(--muted); font-size: .875rem; }
#filters { display: grid; gap: 10px; grid-template-columns: minmax(0,1fr) 25% auto; margin: 24px 0 16px; }
label { position: relative; }
label svg { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); color: var(--muted); }
input { width: 100%; padding: 10px 14px 10px 42px; }
select { min-width: 0; text-overflow: ellipsis; }
#clear { background: transparent; }
.stats { margin-bottom: 12px; font-variant-numeric: tabular-nums; }
output { color: var(--ink); font-weight: 600; }
#problem, noscript { display: block; padding: 16px 0; color: var(--accent); }
progress { display: block; width: 100%; margin: 24px 0; accent-color: var(--accent); }
article { margin-bottom: 16px; padding: 20px 24px; border-radius: 16px; box-shadow: 0 3px 10px #69421506; }
.source { font-size: .81rem; }
.source strong { font-weight: 600; color: var(--accent); }
h2 { font-size: 1.18rem; line-height: 1.5; margin: 8px 0; }
.tags, .images { gap: 8px; margin-top: 14px; }
.tags button { background: var(--peach); color: var(--accent); font-size: .81rem; border: 0; border-radius: 20px; padding: 4px 12px; max-width: 100%; }
.tags button:hover { text-decoration: underline; }
.images button { padding: 2px; }
.images img { display: block; width: 108px; height: 96px; object-fit: contain; border-radius: 8px; }
.note { margin-top: 12px; padding: 12px 16px; border-radius: 8px; background: var(--soft); }
.note > strong { display: block; color: var(--muted); font-size: .8rem; margin-bottom: 4px; }
.markdown-body > * { margin-block: .65em; }
.markdown-body > :first-child { margin-top: 0; }
.markdown-body > :last-child { margin-bottom: 0; }
.markdown-body :is(h1,h2,h3,h4,h5,h6) { font-size: 1.1em; line-height: 1.4; }
.markdown-body h1 { font-size: 1.35em; }
.markdown-body h2 { font-size: 1.2em; }
.markdown-body :is(ul,ol) { padding-inline-start: 1.6em; }
.markdown-body .markdown-task { list-style: none; }
.markdown-body input[type=checkbox] { width: 1em; height: 1em; margin: 0 .5em 0 -1.5em; padding: 0; accent-color: var(--accent); }
.markdown-body .markdown-highlight { color: #573e1e; background: #ffe9b8; }
.markdown-body blockquote { margin-inline: 0; border-left: 3px solid var(--muted); padding-left: 1em; }
.markdown-body code, .markdown-body pre { border-radius: 5px; background: var(--canvas); padding: .1em .3em; }
.markdown-body pre { max-width: 100%; overflow-x: auto; padding: .7em; }
.markdown-body .markdown-table { overflow-x: auto; }
.markdown-body table { border-collapse: collapse; }
.markdown-body :is(td,th) { border: 1px solid var(--edge); padding: .3em .6em; overflow-wrap: normal; text-align: start; }
.markdown-body .markdown-center { text-align: center; }
.markdown-body .markdown-right { text-align: right; }
.markdown-body img { max-width: 100%; max-height: 24rem; height: auto; vertical-align: middle; border-radius: 6px; }
.markdown-body .markdown-image { color: var(--muted); background: var(--canvas); padding: .12em .45em; border: 1px dashed var(--edge); border-radius: 5px; }
.markdown-body :is(a,button) { color: var(--accent); font: inherit; text-decoration: underline; background: none; padding: 0; border: 0; overflow-wrap: anywhere; max-width: 100%; }
details { margin-top: 15px; border-top: 1px solid var(--edge); padding-top: 12px; }
summary { font-size: .94rem; font-weight: 600; }
details p { margin: 10px 0; line-height: 1.9; }
.original { margin-top: 14px; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.original button { padding: 0; color: var(--accent); border: none; text-decoration: underline; text-underline-offset: .2em; }
.original span { max-width: 100%; }
#results:focus { outline: none; }
#results > p { text-align: center; padding: 55px 0; }
nav { justify-content: center; margin-top: 26px; font-size: .875rem; }
dialog { border: none; border-radius: 12px; padding: 0; background: var(--paper); }
dialog::backdrop { background: #211911d9; }
dialog img { display: block; max-width: 88vw; max-height: 86vh; object-fit: contain; }
dialog button { position: absolute; top: 8px; right: 8px; font-size: 24px; line-height: 1; border-radius: 50%; padding: 8px 12px; }
@media (max-width: 650px) {
  body { padding: 0 14px 36px; }
  header { padding: 16px 0; }
  #save-backup { font-size: .8rem; padding: 8px 10px; }
  h1 { margin-top: 18px; }
  #filters { grid-template-columns: minmax(0,1fr) auto; margin: 16px 0 12px; }
  label { grid-column: 1 / -1; }
  select { font-size: 1rem; padding: 8px; }
  article { padding: 15px; }
  .stats, .source { gap: 4px 8px; font-size: .78rem; }
}
@media (max-width: 380px) {
  .brand { font-size: 19px; gap: 6px; }
  .brand svg { width: 26px; height: 26px; }
  #save-backup { gap: 6px; padding: 8px; }
  #save-backup svg { display: none; }
}
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --ink: #f7efe7; --muted: #ccbcae; --edge: #55493f; --paper: #2d2825;
    --accent: #ffb399; --peach: #4b3028; --canvas: #211e1c; --soft: #3a342e; }
}
`;

export const readerScript = String.raw`
'use strict';
${markdownScript}
// 開発時に関数名を保つために挿入される呼び出しも外部コードに依存させない。
const resolveNotes = (() => { const __name = (fn) => fn; return (${markdownLinks}); })();
const byId = (id) => document.getElementById(id);
const labels = JSON.parse(byId('labels').textContent);
const search = byId('search'), tags = byId('tag'), results = byId('results');
const date = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium' });
const format = (value) => date.format(new Date(value));
const fold = (value) => value.normalize('NFKC').toLowerCase();
const element = (type, text, cls) => {
  const node = document.createElement(type);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

// 内部の識別子や外部プレビューをリンクにしない。URLは利用者がボタンを押したときだけ開く。
function external(value) {
  if (!value) return;
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.hostname.endsWith('.truefav.invalid')) return;
  return url.href;
}

function describe({post: p, article, pin}) {
  const author = p.author || p.social?.author;
  const name = p.authorOverride || author?.name || p.pixiv?.author || p.nicoAuthor?.name || p.instagram?.author;
  const byline = [name, author?.handle].filter(Boolean).join(' ');
  const note = p.url.startsWith('https://notes.truefav.invalid/');
  const kind = note ? labels.note : p.file ? labels.file : p.kind === 'post' ? labels.post : labels.web;
  const link = external(p.fileCloudUrl || p.url);
  const title = note ? p.title : p.title || byline || p.file?.name || kind;
  const terms = [title, byline, p.text, p.memo, link, p.file?.name, p.notePath, ...(p.noteAliases || []), ...p.tags, ...(p.pixiv?.tags || p.nicoTags || [])];
  return { p, kind, link, note, title, byline, article, pin, text: fold(terms.filter(Boolean).join('\n')) };
}

const preview = byId('preview');
byId('close').onclick = () => preview.close();
preview.onclick = (event) => { if (event.target === preview) preview.close(); };
preview.onclose = () => preview.querySelector('img').removeAttribute('src');
function zoom(thumb) {
  const button = element('button');
  thumb.replaceWith(button);
  button.append(thumb);
  button.onclick = () => {
    preview.querySelector('img').src = thumb.src;
    preview.showModal();
  };
  return button;
}

let resolveNote;
function renderMemo(p, embedded) {
  const body = renderMarkdown(p.memo, {
    resolveImage(target) {
      const image = p.attachments?.images.find((item) => item.source === target);
      if (!image) return;
      if (!embedded.has(image)) embedded.set(image, 'data:image/webp;base64,' + image.data);
      return embedded.get(image);
    },
    resolveLink(target, kind) {
      const { note, label, card } = resolveNote.details(p, target, kind);
      if (!note) return;
      function open() {
        clearTimeout(timer);
        search.value = tags.value = '';
        words = [];
        matches = cards;
        const index = cards.findIndex((card) => card.p === note);
        page = Math.floor(index / pageSize);
        render();
        const article = results.children[index % pageSize];
        article.tabIndex = -1;
        article.focus();
        article.scrollIntoView();
      }
      return { label: card && !label ? labels.note : label, open };
    },
    openExternal(url) {
      const link = external(url);
      if (link) window.open(link, '_blank', 'noopener,noreferrer');
    },
  });
  for (const image of body.querySelectorAll('img')) zoom(image);
  return body;
}

function renderCard(cardData, words) {
  const {p, kind, link, title, byline, article} = cardData;
  const card = element('article');
  const source = element('div', '', 'source');
  const time = element('time', labels.saved + '  ' + format(p.savedAt));
  time.dateTime = p.savedAt;
  source.append(element('strong', (cardData.pin ? '📌 ' : '') + kind + (byline && title !== byline ? '  ·  ' + byline : '')), time);
  card.append(source);
  if (title) card.append(element('h2', title));
  if (p.text) card.append(element('p', p.text));
  const embedded = new Map();
  if (cardData.note && p.memo) {
    card.append(renderMemo(p, embedded));
  } else if (p.memo) {
    const note = element('div', '', 'note');
    note.append(element('strong', labels.note), renderMemo(p, embedded));
    card.append(note);
  }
  if (p.attachments?.images.length) {
    const images = element('div', '', 'images');
    for (const [index, image] of p.attachments.images.entries()) {
      if (embedded.has(image)) continue;
      const thumb = element('img');
      thumb.alt = labels.image + ' ' + (index + 1);
      thumb.loading = 'lazy';
      thumb.src = 'data:image/webp;base64,' + image.data;
      images.append(zoom(thumb));
    }
    if (images.childElementCount) card.append(images);
  }
  if (p.tags.length) {
    const list = element('div', '', 'tags');
    for (const tag of p.tags) {
      const filter = element('button', tag);
      filter.onclick = () => {
        tags.value = tag;
        apply();
        tags.focus();
      };
      list.append(filter);
    }
    card.append(list);
  }
  if (article?.text) {
    const details = element('details');
    details.append(element('summary', article.truncated ? labels.excerpt : labels.article), element('p', article.text));
    if (words.length) {
      cardData.body ??= fold(article.text);
      details.open = words.some((w) => cardData.body.includes(w));
    }
    card.append(details);
  }
  if (link) {
    const original = element('div', '', 'original');
    const open = element('button', labels.original + ' ↗');
    open.onclick = () => window.open(link, '_blank', 'noopener,noreferrer');
    original.append(open, element('span', link));
    card.append(original);
  }
  return card;
}

const cards = [];
const pageSize = 20;
let page = 0, matches = [], words = [];
function render() {
  const start = page * pageSize;
  const pages = Math.ceil(matches.length / pageSize);
  byId('count').textContent = labels.cards + '   ' + matches.length + ' / ' + cards.length;
  results.replaceChildren(...matches.slice(start, start + pageSize).map((c) => renderCard(c, words)));
  if (!matches.length) results.append(element('p', cards.length ? labels.none : labels.empty));
  byId('pages').hidden = pages < 2;
  byId('position').textContent = (page + 1) + ' / ' + pages;
  byId('previous').disabled = page === 0;
  byId('next').disabled = page + 1 >= pages;
}
function apply() {
  clearTimeout(timer);
  page = 0;
  words = fold(search.value).split(/\s+/u).filter(Boolean);
  matches = cards.filter((card) => {
    if (tags.value && !card.p.tags.includes(tags.value)) return false;
    return words.every((w) => {
      if (card.text.includes(w)) return true;
      if (!card.article?.text) return false;
      card.body ??= fold(card.article.text);
      return card.body.includes(w);
    });
  });
  render();
}
function turn(offset) {
  page += offset;
  render();
  results.focus();
  results.scrollIntoView();
}
byId('previous').onclick = () => turn(-1);
byId('next').onclick = () => turn(1);
byId('clear').onclick = () => {
  search.value = tags.value = '';
  apply();
  search.focus();
};
tags.onchange = apply;
let timer;
search.oninput = () => {
  clearTimeout(timer);
  timer = setTimeout(apply, 120);
};

// 主に画像が多い場合に備え、ブロック単位で処理し、HTML内の元のテキストは読み終えたら解放する。
async function load() {
  const backup = [], available = new Set(), ranks = new Set();
  let header, end, previous = '', articles = 0;
  const pending = byId('pending');
  pending.max = byId('data').childElementCount;
  // NodeListを保持すると取り除いたブロックも残る。先頭から順に取り出す。
  const blocks = byId('data').children;
  while (blocks.length) {
    const block = blocks[0];
    const part = block.textContent;
    block.remove();
    const bytes = new TextEncoder().encode(part);
    if (globalThis.crypto?.subtle) {
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      if (btoa(String.fromCharCode(...new Uint8Array(hash))) !== block.dataset.hash) throw Error();
    }
    backup.push(new Blob([bytes]));
    pending.value++;
    if (!part.endsWith('\n')) throw Error();
    for (const line of part.slice(0, -1).split('\n')) {
      const row = JSON.parse(line);
      if (end) throw Error();
      if (!header) {
        if (row.app !== 'TrueFav' || row.format !== 'library' || row.version !== 1 || row.mcp) throw Error();
        header = row;
      } else if (row.end === true) {
        end = row;
      } else {
        if (row.post.id <= previous || row.post.deletedAt || row.post.trashedAt) throw Error();
        if ('pin' in row) {
          if (!Number.isSafeInteger(row.pin) || row.pin < 1 || ranks.has(row.pin)) throw Error();
          ranks.add(row.pin);
        }
        previous = row.post.id;
        for (const tag of row.post.tags) available.add(tag);
        if (row.article?.text) articles++;
        cards.push(describe(row));
      }
    }
  }
  if (!end || end.count !== cards.length || end.articles !== articles) throw Error();
  const created = byId('created');
  created.dateTime = header.exportedAt;
  created.textContent = labels.exported + '  ' + format(header.exportedAt);
  // カードのないピン留めタグは絞り込みに表示しない。元の復元データには残す。
  cards.sort((a,b) => (a.pin ?? Infinity) - (b.pin ?? Infinity) || b.p.savedAt.localeCompare(a.p.savedAt));
  resolveNote = resolveNotes(cards.map((card) => card.p));
  const pinned = new Map((header.shortcuts?.pinned || []).map((tag, index) => [tag, index]));
  const compare = new Intl.Collator(document.documentElement.lang).compare;
  for (const tag of [...available].sort((a,b) => (pinned.get(a) ?? Infinity) - (pinned.get(b) ?? Infinity) || compare(a,b)))
    tags.add(new Option(tag, tag));
  apply();
  const restore = byId('save-backup');
  restore.onclick = () => {
    const file = new Blob(backup, {type: 'application/octet-stream'});
    const anchor = element('a');
    anchor.href = URL.createObjectURL(file);
    anchor.download = 'truefav-' + header.exportedAt.slice(0,10) + '.jsonl';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
  };
  restore.disabled = false;
  byId('library').hidden = false;
}
// データの途中でファイルが切れた場合にも案内を出せるよう、スクリプトはデータより先に置く。
byId('pending').hidden = false;
document.addEventListener('DOMContentLoaded', () => {
  load().catch(() => { byId('problem').hidden = false; }).finally(() => byId('pending').remove());
});
`;
