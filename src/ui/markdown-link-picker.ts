import { uiText } from '../lib/i18n';
import { noteLinkInsertion, noteLinkTarget } from '../lib/markdown-navigation';
import { isNoteUrl } from '../lib/note-url';
import { cardHeading, cardSource } from '../lib/card-heading';
import { cardLink } from '../lib/markdown-links';
import { fold } from '../lib/query';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';
import { noteIndex } from './markdown-view';

export type NoteLinkSource = {
  cards: () => readonly Favorite[];
  from: () => Favorite | undefined;
};

export const linkPickerLabel = () => uiText('カードを関連付ける', 'Link a card');
// 候補は開いているライブラリだけ。名前で解決できない場合は保存時刻を含む識別子で結ぶ。
export function noteLinkPicker(
  input: HTMLTextAreaElement,
  source: NoteLinkSource,
  insert: (text: string) => boolean,
) {
  const resolve = (target: string) => noteIndex(source.cards())(source.from() ?? {}, target, 'wiki');
  const group = el('div', 'markdown-link-picker');
  const filter = el('input', 'text-input');
  filter.placeholder = uiText(
    'タイトル・サイト・タグ・投稿者でカードを検索',
    'Find cards by title, site, tag or author',
  );
  filter.setAttribute('aria-label', filter.placeholder);
  filter.autocomplete = 'off';
  filter.spellcheck = false;
  const list = el('div', 'markdown-navigation-list');
  const status = el('p');
  status.setAttribute('role', 'status');
  const missing = uiText('関連付けられるカードがありません。', 'No other cards found.');

  function choose(note: Favorite, target: string) {
    // 候補を開いたまま同期で変更された場合も、別のメモへのリンクを作らない。
    const latest = resolve(target);
    if (!latest || latest.id !== note.id || latest.savedAt !== note.savedAt) {
      render();
      return;
    }
    const text = noteLinkInsertion(
      input.value,
      input.selectionStart,
      input.selectionEnd,
      target,
      target.startsWith('truefav-card:') ? '' : cardHeading(note).headline,
    );
    if (!text) {
      status.textContent = uiText(
        '本文にカーソルを置くか、角括弧や縦線を含まない1行を選んでください。',
        'Place the cursor in the note text or select one line without square brackets or vertical bars.',
      );
    } else if (!insert(text)) {
      status.textContent = uiText('メモは10万文字までです。', 'Notes can contain up to 100,000 characters.');
    }
  }

  function render() {
    const query = fold(filter.value.trim());
    list.replaceChildren();
    status.textContent = '';
    const fromId = source.from()?.id;
    for (const note of source.cards()) {
      if (note.id === fromId || note.deletedAt || note.trashedAt) continue;
      const heading = cardHeading(note);
      const site = cardSource(note, heading);
      const labels = [
        heading.title,
        site,
        note.text,
        !heading.headline && heading.note?.memo,
        ...note.tags,
        ...(heading.note?.noteAliases ?? []),
        heading.note?.notePath,
        ...(isNoteUrl(note.url) ? [] : [note.url]),
      ];
      if (query && !labels.some((text) => text && fold(text).includes(query))) continue;
      const named = heading.note && noteLinkTarget(heading.note, resolve);
      const target = named || cardLink(note).slice(2, -2);
      if (!target || resolve(target)?.id !== note.id) continue;
      if (list.childElementCount >= 50) {
        status.textContent = uiText(
          '候補が多いため検索で絞り込めます。',
          'Narrow the search to see more results.',
        );
        break;
      }
      const item = button(heading.title, '', () => choose(note, target));
      if (named && named !== heading.title) item.append(el('small', '', named));
      else if (!named)
        item.append(
          el(
            'small',
            '',
            [site, heading.headline && (note.text || note.memo || '').slice(0, 65), note.savedAt.slice(0, 10)]
              .filter(Boolean)
              .join(' · '),
          ),
        );
      list.append(item);
    }
    if (!list.childElementCount) status.textContent = missing;
  }
  filter.addEventListener('input', render);
  filter.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    const first = list.querySelector('button');
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) first?.click();
    } else if (event.key === 'ArrowDown' && first) {
      event.preventDefault();
      first.focus();
    }
  });
  group.append(filter, list, status);
  render();
  return { group, focus: () => filter.focus() };
}
