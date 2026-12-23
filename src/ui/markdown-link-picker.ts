import { uiText } from '../lib/i18n';
import { noteLinkInsertion, noteLinkTarget } from '../lib/markdown-navigation';
import { isNoteUrl } from '../lib/note-url';
import type { Bookmark } from '../lib/types';
import { button, el } from './elements';
import { library } from './library-state';

// 一覧と同じ索引で解決できるメモだけを提示する。候補のパネルを閉じたら一覧を保持しない。
export function noteLinkPicker(
  input: HTMLTextAreaElement,
  fromId: string | undefined,
  resolve: (target: string) => { id: string } | undefined,
  insert: (text: string) => boolean,
) {
  const group = el('div', 'markdown-link-picker');
  const filter = el('input', 'text-input');
  filter.placeholder = uiText('タイトルや別名で検索', 'Find a note by title or alias');
  filter.setAttribute('aria-label', filter.placeholder);
  filter.autocomplete = 'off';
  filter.spellcheck = false;
  const list = el('div', 'markdown-navigation-list');
  const status = el('p');
  status.setAttribute('role', 'status');
  const missing = uiText(
    'リンクできるメモがありません。別のメモに固有のタイトルを付けて保存してください。',
    'No matching notes to link. Save another note with a unique title.',
  );

  function choose(note: Bookmark, target: string) {
    // 候補を開いたまま同期で変更された場合も、別のメモへのリンクを作らない。
    if (resolve(target)?.id !== note.id) {
      render();
      return;
    }
    const text = noteLinkInsertion(input.value, input.selectionStart, input.selectionEnd, target, note.title);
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
    const query = filter.value.trim().normalize().toLowerCase();
    list.replaceChildren();
    status.textContent = '';
    for (const note of library.posts) {
      if (note.kind !== 'bookmark' || note.id === fromId || !isNoteUrl(note.url)) continue;
      const labels = [note.title, note.notePath, ...(note.noteAliases ?? [])];
      if (query && !labels.some((text) => text?.normalize().toLowerCase().includes(query))) continue;
      const target = noteLinkTarget(note, resolve);
      if (!target) continue;
      if (list.childElementCount >= 50) {
        status.textContent = uiText(
          '候補が多いため検索で絞り込めます。',
          'Narrow the search to see more results.',
        );
        break;
      }
      const item = button(note.title, '', () => choose(note, target));
      if (target !== note.title) item.append(el('small', '', target));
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
