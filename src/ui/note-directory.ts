import { uiText } from '../lib/i18n';
import { noteDirectory, type NoteRelation } from '../lib/note-directory';
import { isNoteUrl } from '../lib/note-url';
import { fold } from '../lib/query';
import type { Favorite } from '../lib/types';
import { editBookmark } from './bookmark-editor';
import { dialog } from './dialogs';
import { button, el } from './elements';
import { library, type LibraryView } from './library-state';
import { noteLabel } from '../lib/card-heading';
import { readLinked } from './markdown-note';
import { editNote } from './note-editor';
import './styles/note-directory.css';

function name(item: Favorite) {
  const title = noteLabel(item);
  return item.notePath && item.notePath !== title ? title + ' · ' + item.notePath : title;
}

export function showNoteDirectory(view: LibraryView) {
  const modal = dialog(
    uiText('メモのリンク', 'Note links'),
    uiText(
      'この一覧のメモ同士のつながりを確認します。カードに書いたメモからのリンクも含みます。',
      'Explore links between notes in this library, including links from notes on cards.',
    ),
  );
  modal.box.classList.add('note-directory');
  const search = el('input', 'text-input');
  search.type = 'search';
  search.placeholder = uiText('メモ名やリンク先で検索', 'Search by note name or link target');
  search.setAttribute('aria-label', search.placeholder);
  const nav = el('div', 'note-directory-nav-items');
  const message = el('p', 'note-directory-message');
  message.setAttribute('role', 'status');
  const list = el('ul', 'note-directory-results');
  const more = button(uiText('さらに表示', 'Show more'), 'button secondary small', () => append());
  const close = button(uiText('閉じる', 'Close'), 'button primary small', modal.close);
  modal.body.append(nav, search, message, list, more);
  modal.footer.append(close);
  const categories = {
    linked: uiText('参照関係', 'Linked notes'),
    missing: uiText('リンク切れ・同名', 'Unresolved links'),
    noOutgoing: uiText('参照先なし', 'No outgoing links'),
    noIncoming: uiText('参照元なし', 'No incoming links'),
  };
  const reasons = {
    ambiguous: uiText('同名のメモが複数あります', 'Several notes have this name'),
    unavailable: uiText('元のメモを開けません', 'Original note unavailable'),
    unknown: uiText('リンク先が見つかりません', 'No matching destination'),
  };
  let snapshot = library.posts;
  let groups = noteDirectory(snapshot);
  type Group = keyof typeof groups;
  let active: Group = groups.linked.length ? 'linked' : groups.missing.length ? 'missing' : 'noOutgoing';
  let matches: NoteRelation[] = [];
  let shown = 0;

  function open(item: Favorite, edit = false) {
    const latest = library.posts.find((post) => post.id === item.id && post.savedAt === item.savedAt);
    if (!latest || latest.trashedAt || latest.deletedAt) {
      refresh();
      return;
    }
    if (!edit) return readLinked(latest);
    modal.close();
    if (latest.kind === 'bookmark' && isNoteUrl(latest.url)) editNote(view, latest);
    else editBookmark(view, latest);
  }

  function append() {
    for (const { source, destination, reference, missing } of matches.slice(shown, shown + 40)) {
      const row = el('li');
      const pair = el('div', 'note-directory-pair');
      pair.append(button(name(source), 'note-directory-open', () => open(source)));
      if (destination || missing) pair.append(el('span', '', '→'));
      if (destination) pair.append(button(name(destination), 'note-directory-open', () => open(destination)));
      if (missing) pair.append(el('span', 'note-directory-issue', reference + ' · ' + reasons[missing]));
      const edit = button(uiText('編集', 'Edit'), 'button secondary small', () => open(source, true), 'edit');
      edit.setAttribute('aria-label', uiText('「{0}」を編集', 'Edit “{0}”', name(source)));
      row.append(pair, edit);
      list.append(row);
      shown++;
    }
    message.textContent = matches.length
      ? uiText('{0}件中{1}件を表示', 'Showing {1} of {0}', matches.length, shown)
      : uiText('該当するリンクやメモはありません。', 'No matching links or notes.');
    more.hidden = shown >= matches.length;
  }
  function refresh() {
    if (snapshot !== library.posts) {
      snapshot = library.posts;
      groups = noteDirectory(snapshot);
    }
    const term = fold(search.value.trim());
    matches = term
      ? groups[active].filter(({ source, destination, reference }) =>
          [name(source), destination && name(destination), reference].some(
            (value) => value && fold(value).includes(term),
          ),
        )
      : groups[active];
    for (const tab of nav.querySelectorAll('button')) {
      const key = tab.dataset.group as Group;
      tab.textContent = categories[key] + ' · ' + groups[key].length;
      tab.setAttribute('aria-pressed', String(key === active));
    }
    list.replaceChildren();
    shown = 0;
    append();
  }
  for (const key of Object.keys(categories) as Group[]) {
    const tab = button(categories[key], 'button secondary small', () => {
      active = key;
      refresh();
    });
    tab.dataset.group = key;
    nav.append(tab);
  }
  search.addEventListener('input', refresh);
  refresh();
}
