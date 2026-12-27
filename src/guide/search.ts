import { extractGuide, searchGuide } from '../lib/guide-search';
import { webSettingsHash } from '../lib/guide-settings';
import { setupStories } from './stories';
import { setupExampleVideos } from './example-videos';

// 検索の対象はこのページの本文だけ。検索語はURLにも端末の保存領域にも残さない。
const entries = extractGuide(document);
setupStories();
setupExampleVideos();
const search = document.querySelector<HTMLElement>('#find-help')!;
const input = search.querySelector<HTMLInputElement>('input')!;
const clear = search.querySelector<HTMLButtonElement>('.guide-field button')!;
const status = search.querySelector<HTMLElement>('[role=status]')!;
const list = search.querySelector<HTMLOListElement>('ol')!;
const more = search.querySelector<HTMLButtonElement>('.guide-more')!;
const reading = document.querySelector<HTMLElement>('.guide-reading')!;
const settings = reading.querySelector('a')!;
const web = document.documentElement.lang === 'ja' ? '../index.html' : '../../index.html';
let match: HTMLElement | undefined;

function clearMatch() {
  match?.classList.remove('guide-match');
  match = undefined;
  reading.hidden = true;
  settings.removeAttribute('href');
}

// 閉じた説明にある段落も、結果のリンクを直接開いた場合も読めるようにする。
function reveal() {
  const destination = document.getElementById(location.hash.slice(1));
  if (match && match !== destination) clearMatch();
  if (!destination?.closest('.chapters, #start, #use-cases')) return;
  const details = destination.closest('details');
  if (details) details.open = true;
}

type Hit = ReturnType<typeof searchGuide>[number];

function result({ entry, target, snippet }: Hit) {
  const row = document.createElement('li');
  const link = document.createElement('a');
  link.href = '#' + target;
  const title = document.createElement('strong');
  title.textContent = entry.title;
  const excerpt = document.createElement('span');
  excerpt.textContent = snippet;
  link.append(title, excerpt);
  row.append(link);

  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const destination = document.getElementById(target);
    if (!destination) return;
    clearMatch();
    match = destination;
    match.classList.add('guide-match');
    const hash = webSettingsHash(entry);
    if (hash) settings.href = web + hash;
    settings.hidden = !hash;
    reading.hidden = false;

    // ブラウザの履歴にリンク先を残し、表示される章が切り替わってから本文へ移る。
    requestAnimationFrame(() => {
      if (match !== destination || location.hash !== link.hash) return;
      reveal();
      if (!match.hasAttribute('tabindex')) match.tabIndex = -1;
      match.focus({ preventScroll: true });
      match.scrollIntoView({ block: 'start' });
    });
  });
  return row;
}

function render() {
  clearMatch();
  // ソフトキーボードが開いたときも、最初の候補まで見える位置に収める。
  if (input.value && clear.hidden && matchMedia('(pointer: coarse)').matches)
    search.scrollIntoView({ block: 'start' });
  const query = input.value.trim();
  const hits = searchGuide(entries, query, entries.length);
  clear.hidden = !input.value;
  status.textContent = !query
    ? ''
    : hits.length
      ? status.dataset.count!.replace('{n}', String(hits.length))
      : status.dataset.empty!;
  const first = 6;
  list.replaceChildren(...hits.slice(0, first).map(result));
  more.hidden = hits.length <= first;
  more.onclick = () => {
    const remaining = hits.slice(first).map(result);
    list.append(...remaining);
    more.hidden = true;
    remaining[0]?.querySelector('a')?.focus();
  };
}

clear.onclick = () => {
  input.value = '';
  render();
  input.focus();
};
function backToResults() {
  clearMatch();
  input.focus({ preventScroll: true });
  search.scrollIntoView({ block: 'start' });
}
reading.querySelector('button')!.onclick = backToResults;
document.addEventListener('keydown', (event) => {
  if (match && event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) backToResults();
});
input.addEventListener('input', render);
search.addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229 || !input.value) return;
  const links = [...list.querySelectorAll('a')];
  if (event.key === 'Escape') {
    event.preventDefault();
    clear.click();
  } else if (event.key === 'Enter' && event.target === input) {
    event.preventDefault();
    links[0]?.click();
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const index = links.findIndex((link) => link === event.target);
    (links[index + (event.key === 'ArrowDown' ? 1 : -1)] ?? input).focus();
  }
});
window.addEventListener('hashchange', reveal);
search.hidden = false;
reveal();
