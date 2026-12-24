import { cardHeading } from '../lib/card-heading';
import { uiText } from '../lib/i18n';
import { button, el } from './elements';
import { dialog } from './dialogs';
import { library } from './library-state';
import './styles/mobile-actions.css';

export function mobileActions(
  search: HTMLInputElement,
  grid: HTMLElement,
  addUrl: () => void,
  editTags: (ids: string[]) => void,
) {
  const bar = el('nav', 'mobile-actions');
  bar.setAttribute('aria-label', uiText('よく使う操作', 'Quick actions'));
  const find = button(
    uiText('検索', 'Search'),
    '',
    () => {
      search.focus({ preventScroll: true });
      search.scrollIntoView({ block: 'center' });
    },
    'search',
  );
  find.setAttribute('aria-label', uiText('検索欄に移動', 'Focus search'));
  search.enterKeyHint = 'search';
  search.addEventListener('keydown', (event) => {
    if (
      event.key !== 'Enter' ||
      event.isComposing ||
      event.keyCode === 229 ||
      !matchMedia('(max-width: 600px)').matches
    )
      return;
    search.blur();
  });

  function chooseCard() {
    // 画面に見えているカードを、上から順に選択できるようにする。
    // 一覧の見出しや末尾しか見えていない場合も、近くのカードを候補にする。
    const bottom = bar.getBoundingClientRect().top;
    const visible = Array.from(grid.querySelectorAll<HTMLInputElement>('.card-checkbox input'))
      .map((input) => {
        const rect = input.closest('.post-card')!.getBoundingClientRect();
        return { id: input.value, top: rect.top, distance: Math.max(0, -rect.bottom, rect.top - bottom) };
      })
      .sort((a, b) => a.distance - b.distance || a.top - b.top)
      .slice(0, 8);
    if (!visible.length) return;
    const modal = dialog(uiText('タグを編集するカードを選択', 'Choose a card to edit tags'));
    modal.box.classList.add('mobile-tag-picker');
    const ids = new Set(visible.map((row) => row.id));
    const items = new Map(library.posts.filter((post) => ids.has(post.id)).map((post) => [post.id, post]));
    for (const { id } of visible) {
      const item = items.get(id);
      if (!item) continue;
      const title = item.kind === 'post' ? item.text || item.author.name : cardHeading(item).title;
      const pick = button(
        title.slice(0, 140),
        'mobile-card-choice',
        () => {
          modal.close();
          editTags([id]);
        },
        'tag',
      );
      const detail = item.tags
        .slice(0, 4)
        .map((tag) => '#' + tag)
        .join(' ');
      if (detail) pick.append(el('small', '', detail));
      modal.body.append(pick);
    }
    modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close));
  }
  const tags = button(uiText('タグを編集', 'Edit tags'), 'mobile-tags', chooseCard, 'tag');
  tags.setAttribute('aria-label', uiText('タグを編集するカードを選択', 'Choose a card to edit tags'));
  const add = button(uiText('URLを追加', 'Add URL'), 'mobile-add', addUrl, 'plus');
  add.setAttribute('aria-label', uiText('URLを保存', 'Save a URL'));
  bar.append(find, tags, add);
  return bar;
}
